#!/usr/bin/env python3
"""
tools/bake/gen_walk4_frames_codex.py
并发调用本机 Codex 原生二进制 (gpt-image-2.6)，以 sheet_{id}.png 为参考母版，
批量生成 cast_v2.json 中 24 位成员的 v2 3×2 四向行走母版
(1536×1024 横版 PNG, walk4_{id}.png)。

仅依赖 Python 3.14 标准库与 Pillow。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_CAST_PATH = REPO_ROOT / "tools" / "bake" / "cast_v2.json"


def resolve_default_codex_bin() -> Path:
    """按 CODEX_BIN -> PATH -> ~/.bun 全局安装目录 顺序探测 Codex 原生二进制。"""
    env_bin = os.environ.get("CODEX_BIN", "").strip()
    if env_bin:
        return Path(env_bin)
    found = shutil.which("codex")
    if found:
        return Path(found)
    bun_base = (
        Path.home()
        / ".bun"
        / "install"
        / "global"
        / "node_modules"
        / "@openai"
        / "codex-darwin-arm64"
        / "vendor"
        / "aarch64-apple-darwin"
    )
    for candidate in (bun_base / "bin" / "codex", bun_base / "codex"):
        if candidate.exists():
            return candidate
    return bun_base / "codex"


def resolve_default_proxy() -> str:
    """默认不硬编码代理，优先沿用环境变量中的 HTTPS_PROXY / HTTP_PROXY。"""
    return (
        os.environ.get("HTTPS_PROXY")
        or os.environ.get("HTTP_PROXY")
        or os.environ.get("https_proxy")
        or os.environ.get("http_proxy")
        or ""
    ).strip()

IDEAL_WIDTH = 1536
IDEAL_HEIGHT = 1024
MIN_WIDTH = 1024
MIN_BYTES = 120 * 1024  # 120 KB

APPEARANCE_RE = re.compile(r"((?:Woman|Man),.*?)\s+Top-left stand:")


def parse_ids_spec(spec: str | None, valid_ids: set[int]) -> list[int]:
    """解析类似 '1-23' 或 '0,2,5-8' 的 ID 过滤参数。"""
    if spec is None or not spec.strip():
        return sorted(valid_ids)
    selected: set[int] = set()
    for token in spec.split(","):
        part = token.strip()
        if not part:
            continue
        if "-" in part:
            pieces = part.split("-", 1)
            if len(pieces) != 2 or not pieces[0].strip().isdigit() or not pieces[1].strip().isdigit():
                raise ValueError(f"无效的 ID 区间: {part!r}")
            start = int(pieces[0].strip())
            end = int(pieces[1].strip())
            if start > end:
                raise ValueError(f"ID 区间起止倒置: {part!r}")
            selected.update(range(start, end + 1))
        else:
            if not part.isdigit():
                raise ValueError(f"无效的 ID 值: {part!r}")
            selected.add(int(part))
    unknown = sorted(selected - valid_ids)
    if unknown:
        raise ValueError(f"包含 cast 中不存在的 ID: {unknown}")
    if not selected:
        raise ValueError("--ids 未匹配到任何角色")
    return sorted(selected)


def extract_appearance_en(sheet_prompt: str, cid: int) -> str:
    """从 cast_v2.json 的 sheet_prompt 提取角色纯英文外观描述（Woman,/Man, 至 Top-left stand: 之前）。"""
    match = APPEARANCE_RE.search(sheet_prompt)
    if not match:
        raise ValueError(f"角色 id={cid} 的 sheet_prompt 无法提取外观描述（未匹配 Woman,/Man, ... Top-left stand:）")
    extracted = match.group(1).strip().rstrip(".")
    if not extracted or "Top-left" in extracted:
        raise ValueError(f"角色 id={cid} 提取的英文外观描述异常: {extracted!r}")
    return extracted


def load_characters(cast_path: Path, ids_spec: str | None) -> list[dict[str, Any]]:
    """读取 cast_v2.json，提取每位角色的英文外观描述并按 --ids 筛选。"""
    if not cast_path.is_file():
        raise FileNotFoundError(f"找不到 cast 文件: {cast_path}")
    data = json.loads(cast_path.read_text(encoding="utf-8"))
    chars = data.get("characters")
    if not isinstance(chars, list) or not chars:
        raise ValueError(f"{cast_path} 中缺少有效的 characters 列表")

    by_id: dict[int, dict[str, Any]] = {}
    for entry in chars:
        cid = int(entry["id"])
        sheet_prompt = str(entry.get("sheet_prompt") or "")
        if not sheet_prompt:
            raise ValueError(f"角色 id={cid} 缺少 sheet_prompt")
        enriched = dict(entry)
        enriched["appearance_en"] = extract_appearance_en(sheet_prompt, cid)
        by_id[cid] = enriched

    target_ids = parse_ids_spec(ids_spec, set(by_id.keys()))
    return [by_id[cid] for cid in target_ids]


def validate_ref_sheet_png(path: Path) -> tuple[bool, dict[str, Any], str]:
    """校验参考母版 sheet_{id}.png 是否存在、可读且为有效 PNG。"""
    meta: dict[str, Any] = {"path": str(path), "width": 0, "height": 0, "kb": 0}
    try:
        st = os.stat(path)
    except FileNotFoundError:
        return False, meta, "参考图不存在"
    except PermissionError as exc:
        return False, meta, f"无权限访问参考图: {exc}"
    except OSError as exc:
        return False, meta, f"无法读取参考图信息: {exc}"

    if not stat.S_ISREG(st.st_mode):
        return False, meta, "参考图路径不是普通文件"
    meta["kb"] = round(st.st_size / 1024)
    if st.st_size <= 0:
        return False, meta, "参考图为空文件"

    try:
        with Image.open(path) as img:
            if img.format != "PNG":
                return False, meta, f"参考图格式不是 PNG (实际: {img.format})"
            w, h = img.size
            meta["width"] = w
            meta["height"] = h
            img.verify()
    except Exception as exc:
        return False, meta, f"参考图解码校验失败: {exc}"

    return True, meta, "ok"


def validate_walk4_png(path: Path) -> tuple[bool, dict[str, Any], str]:
    """
    校验 walk4_{id}.png 是否存在、可完整解码、格式为 PNG、
    横版且宽 >= 1024、w > h（理想 1536×1024）且文件大于 120KB。
    """
    meta: dict[str, Any] = {
        "path": str(path),
        "bytes": 0,
        "kb": 0,
        "width": 0,
        "height": 0,
        "format": None,
        "exact_ideal": False,
    }
    try:
        st = os.stat(path)
    except FileNotFoundError:
        return False, meta, "文件不存在"
    except PermissionError as exc:
        return False, meta, f"无权限访问: {exc}"
    except OSError as exc:
        return False, meta, f"无法读取文件信息: {exc}"

    if not stat.S_ISREG(st.st_mode):
        return False, meta, "目标路径不是普通文件"

    size_bytes = st.st_size
    meta["bytes"] = size_bytes
    meta["kb"] = round(size_bytes / 1024)
    if size_bytes <= MIN_BYTES:
        return False, meta, f"文件过小 ({meta['kb']} KB <= 120 KB)"

    try:
        with Image.open(path) as img:
            fmt = img.format
            w, h = img.size
            meta["format"] = fmt
            meta["width"] = w
            meta["height"] = h
            meta["exact_ideal"] = (w == IDEAL_WIDTH and h == IDEAL_HEIGHT)
            if fmt != "PNG":
                return False, meta, f"图片格式不是 PNG (实际: {fmt})"
            if w < MIN_WIDTH:
                return False, meta, f"宽度不足 ({w}x{h}, 要求宽 >= {MIN_WIDTH})"
            if w <= h:
                return False, meta, f"非横版比例 ({w}x{h}, 要求宽 > 高)"
            img.load()
    except Exception as exc:
        return False, meta, f"图片解码失败: {exc}"

    return True, meta, "ok"


def build_codex_prompt(ref_sheet_path: Path, dest_path: Path, char_appearance_en: str) -> str:
    """拼装 v2 3×2 四向行走母版标准指令。"""
    return (
        "Use your built-in image generation/editing tool (gpt-image-2.6) referencing the exact character "
        f"from {ref_sheet_path} to generate ONE 1536x1024 landscape PNG 3x2 multi-directional walking "
        f"animation sprite sheet in a single clean pass and save it directly to {dest_path}. "
        "Strictly NO text, labels, arrows, grid lines, borders, floor, or ground drop shadows. "
        "Prompt: Clean 3x2 grid walking animation sprite sheet (3 columns, 2 rows, 6 full-body figures "
        "evenly spaced with wide pure #FFFFFF white margins, no grid lines, no borders, no text, no arrows, "
        "no ground drop shadows) of the EXACT SAME Chinese 3D blind-box toy from the reference image "
        f"(Pop Mart matte vinyl-clay, 1:2.6 ratio, zero hair gloss, soft diffused studio lighting; {char_appearance_en}). "
        "Orthographic camera with subtle 10-deg elevated eye level. ALL 6 figures have IDENTICAL character "
        "height, head scale, proportions, and outfit. Column 1 (LEFT — FRONT view walking toward viewer): "
        "Top-left (walk-down A): front walking stride, LEFT leg stepping forward with left shoe planted lower, "
        "RIGHT leg back with heel lifted, RIGHT arm swinging forward, LEFT arm back. Bottom-left (walk-down B): "
        "exact mirror-opposite front stride, RIGHT leg stepping forward with right shoe planted lower, LEFT leg "
        "back with heel lifted, LEFT arm swinging forward, RIGHT arm back. Column 2 (CENTER — RIGHT SIDE PROFILE "
        "view strictly facing RIGHT, showing unmistakable Stride vs Passing two-frame leg contrast): "
        "Top-center (walk-right A — WIDE STRIDE pose): side profile facing right, legs spread wide in a clear "
        "walking scissor stride (front leg striding far forward to the right, back leg extended far back to the "
        "left with heel lifted), both arms swinging wide front and back. Bottom-center (walk-right B — PASSING "
        "pose): side profile facing right, legs brought CLOSE TOGETHER vertically under the torso (one straight "
        "supporting leg planted flat under body, the other knee slightly bent passing right next to it with foot "
        "tucked slightly off ground), arms relaxed close near torso sides — unmistakably different narrow leg "
        "silhouette from the wide stride above! Column 3 (RIGHT — PURE BACK view facing directly away from "
        "viewer, showing back of hair, accessories, and outfit): Top-right (walk-up A): back walking stride, "
        "LEFT foot lifted behind clearly showing shoe sole while RIGHT foot stays flat on floor, LEFT arm "
        "swinging back. Bottom-right (walk-up B): exact mirror-opposite back walking stride, RIGHT foot lifted "
        "behind clearly showing shoe sole while LEFT foot stays flat on floor, RIGHT arm swinging back. "
        "After saving, print the dimensions and file size."
    )


def build_subprocess_env(proxy: str) -> dict[str, str]:
    """构建带指定代理的子进程环境变量（不打印任何敏感值）。"""
    env = os.environ.copy()
    if proxy:
        for key in (
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
        ):
            env[key] = proxy
    return env


def safe_unlink(path: Path) -> None:
    """安全删除残次文件。"""
    try:
        if path.is_file():
            path.unlink()
    except OSError:
        pass


def write_attempt_log(
    log_path: Path,
    cmd: list[str],
    returncode: int | str,
    stdout: str,
    stderr: str,
    note: str,
) -> None:
    """写入单次调用的调试日志。"""
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        content = (
            f"note: {note}\n"
            f"returncode: {returncode}\n"
            f"cmd_bin: {cmd[0]}\n"
            f"cmd_args: {json.dumps(cmd[1:-1], ensure_ascii=False)}\n"
            f"--- STDOUT ---\n{stdout}\n"
            f"--- STDERR ---\n{stderr}\n"
        )
        log_path.write_text(content, encoding="utf-8")
    except OSError:
        pass


class ProgressPrinter:
    """线程安全实时进度输出器。"""

    def __init__(self, total: int) -> None:
        self.total = total
        self.done = 0
        self._lock = threading.Lock()

    def emit(self, tag: str, message: str, count_done: bool = False) -> None:
        with self._lock:
            if count_done:
                self.done += 1
                prefix = f"[{tag} {self.done}/{self.total}]"
            else:
                prefix = f"[{tag}]"
            print(f"{prefix} {message}", flush=True)


def run_one_character(
    char: dict[str, Any],
    ref_dir: Path,
    out_dir: Path,
    logs_dir: Path,
    codex_bin: Path,
    env: dict[str, str],
    retries: int,
    timeout: int,
    force: bool,
    printer: ProgressPrinter,
) -> tuple[str, dict[str, Any]]:
    """执行单个角色的 v2 3×2 四向行走母版生成、校验与重试。"""
    cid = int(char["id"])
    name = str(char.get("name", f"id_{cid}"))
    ref_sheet_path = ref_dir / f"sheet_{cid}.png"
    dest_path = out_dir / f"walk4_{cid}.png"

    if not force:
        ok, meta, reason = validate_walk4_png(dest_path)
        if reason.startswith("无权限访问"):
            printer.emit("FAIL", f"id={cid} {name} -> {dest_path.name} ({reason})", count_done=True)
            return "failed", {
                "id": cid,
                "name": name,
                "file": str(dest_path),
                "reason": reason,
                "attempts": 0,
                "elapsed_sec": 0.0,
            }
        if ok:
            note = "" if meta["exact_ideal"] else " [non-1536x1024]"
            printer.emit(
                "SKIP",
                f"id={cid} {name} -> {dest_path.name} ({meta['width']}x{meta['height']}, {meta['kb']} KB){note}",
                count_done=True,
            )
            return "skipped", {
                "id": cid,
                "name": name,
                "file": str(dest_path),
                "width": meta["width"],
                "height": meta["height"],
                "kb": meta["kb"],
                "exact_ideal": meta["exact_ideal"],
            }

    ref_ok, _, ref_reason = validate_ref_sheet_png(ref_sheet_path)
    if not ref_ok:
        printer.emit("FAIL", f"id={cid} {name} -> {dest_path.name} ({ref_reason}: {ref_sheet_path})", count_done=True)
        return "failed", {
            "id": cid,
            "name": name,
            "file": str(dest_path),
            "ref_file": str(ref_sheet_path),
            "reason": ref_reason,
            "attempts": 0,
            "elapsed_sec": 0.0,
        }

    prompt = build_codex_prompt(ref_sheet_path, dest_path, str(char["appearance_en"]))
    cmd = [
        str(codex_bin),
        "exec",
        "--skip-git-repo-check",
        "--ephemeral",
        "--dangerously-bypass-approvals-and-sandbox",
        "-C",
        str(out_dir),
        prompt,
    ]

    max_attempts = 1 + retries
    last_reason = "未知错误"
    total_start = time.monotonic()

    for attempt in range(1, max_attempts + 1):
        if attempt > 1 or force:
            safe_unlink(dest_path)

        log_path = logs_dir / f"walk4_{cid}_try{attempt}.log"
        t0 = time.monotonic()
        printer.emit("START", f"id={cid} {name} -> {dest_path.name} (attempt {attempt}/{max_attempts})")

        try:
            proc = subprocess.run(
                cmd,
                env=env,
                cwd=str(out_dir),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout,
            )
            elapsed = time.monotonic() - t0
            rc = proc.returncode
            stdout = proc.stdout or ""
            stderr = proc.stderr or ""
            write_attempt_log(log_path, cmd, rc, stdout, stderr, f"elapsed={elapsed:.1f}s")
        except subprocess.TimeoutExpired as exc:
            elapsed = time.monotonic() - t0
            stdout = exc.stdout if isinstance(exc.stdout, str) else (exc.stdout or b"").decode("utf-8", "replace")
            stderr = exc.stderr if isinstance(exc.stderr, str) else (exc.stderr or b"").decode("utf-8", "replace")
            last_reason = f"调用超时 ({timeout}s)"
            write_attempt_log(log_path, cmd, "TIMEOUT", stdout, stderr, f"elapsed={elapsed:.1f}s {last_reason}")
            safe_unlink(dest_path)
            if attempt < max_attempts:
                printer.emit("WARN", f"id={cid} {name} attempt {attempt} {last_reason}，准备重试 (log: {log_path.name})")
            continue
        except Exception as exc:
            elapsed = time.monotonic() - t0
            last_reason = f"子进程异常: {exc}"
            write_attempt_log(log_path, cmd, "ERROR", "", str(exc), f"elapsed={elapsed:.1f}s")
            safe_unlink(dest_path)
            if attempt < max_attempts:
                printer.emit("WARN", f"id={cid} {name} attempt {attempt} {last_reason}，准备重试")
            continue

        ok, meta, reason = validate_walk4_png(dest_path)
        if rc == 0 and ok:
            total_elapsed = time.monotonic() - total_start
            size_tag = "" if meta["exact_ideal"] else " [non-1536x1024]"
            printer.emit(
                "OK",
                f"id={cid} {name} -> {dest_path.name} ({meta['width']}x{meta['height']}, {meta['kb']} KB, {total_elapsed:.1f}s){size_tag}",
                count_done=True,
            )
            return "succeeded", {
                "id": cid,
                "name": name,
                "file": str(dest_path),
                "ref_file": str(ref_sheet_path),
                "width": meta["width"],
                "height": meta["height"],
                "kb": meta["kb"],
                "exact_ideal": meta["exact_ideal"],
                "attempts": attempt,
                "elapsed_sec": round(total_elapsed, 1),
            }

        if rc != 0:
            last_reason = f"codex 退出码={rc}" + (f", 产物校验={reason}" if not ok else "")
        else:
            last_reason = f"产物未达标: {reason}"

        safe_unlink(dest_path)
        if attempt < max_attempts:
            printer.emit(
                "WARN",
                f"id={cid} {name} attempt {attempt} 失败 ({last_reason})，已清理并重试 (log: {log_path.name})",
            )

    total_elapsed = time.monotonic() - total_start
    printer.emit(
        "FAIL",
        f"id={cid} {name} -> {dest_path.name} ({last_reason}, {total_elapsed:.1f}s)",
        count_done=True,
    )
    return "failed", {
        "id": cid,
        "name": name,
        "file": str(dest_path),
        "ref_file": str(ref_sheet_path),
        "reason": last_reason,
        "attempts": max_attempts,
        "elapsed_sec": round(total_elapsed, 1),
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="并发调用本机 Codex (gpt-image-2.6) 生成 v2 3×2 四向行走母版 PNG (walk4_{id}.png)"
    )
    parser.add_argument(
        "--cast",
        type=Path,
        default=DEFAULT_CAST_PATH,
        help="角色蓝图 JSON 路径（默认 tools/bake/cast_v2.json）",
    )
    parser.add_argument(
        "--ref-dir",
        type=Path,
        required=True,
        help="存放参考母版 sheet_{id}.png 的目录",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        required=True,
        help="输出 walk4_{id}.png 的目标目录",
    )
    parser.add_argument(
        "--ids",
        type=str,
        default=None,
        help="仅处理指定角色 ID，例如 '1-23' 或 '0,1,2'（默认全部）",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=5,
        help="并发线程数（默认 5）",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=1,
        help="单张失败重试次数（默认 1，即最多尝试 2 次）",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=300,
        help="单次 Codex 调用超时秒数（默认 300）",
    )
    parser.add_argument(
        "--proxy",
        type=str,
        default=resolve_default_proxy(),
        help="子进程 HTTP/HTTPS/ALL 代理地址（默认读取 HTTPS_PROXY/HTTP_PROXY，未设置则留空）",
    )
    parser.add_argument(
        "--codex-bin",
        type=Path,
        default=resolve_default_codex_bin(),
        help="Codex 原生二进制路径（默认按 CODEX_BIN -> PATH -> ~/.bun 全局安装目录 探测）",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="强制重新生成，覆盖已存在的合法 walk4_{id}.png",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="仅打印任务列表、外观提取与参考图校验结果，不实际调用 Codex",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.workers < 1:
        print("错误: --workers 必须 >= 1", file=sys.stderr)
        return 2
    if args.retries < 0:
        print("错误: --retries 必须 >= 0", file=sys.stderr)
        return 2
    if args.timeout <= 0:
        print("错误: --timeout 必须 > 0", file=sys.stderr)
        return 2

    cast_path = args.cast.expanduser().resolve()
    ref_dir = args.ref_dir.expanduser().resolve()
    out_dir = args.out_dir.expanduser().resolve()
    codex_bin = args.codex_bin.expanduser()

    try:
        characters = load_characters(cast_path, args.ids)
    except Exception as exc:
        print(f"错误: 加载 cast 失败: {exc}", file=sys.stderr)
        return 2

    codex_exists = codex_bin.is_file() and os.access(codex_bin, os.X_OK)
    if not args.dry_run and not codex_exists:
        print(f"错误: Codex 二进制不存在或不可执行: {codex_bin}", file=sys.stderr)
        return 2

    if args.dry_run:
        skipped: list[dict[str, Any]] = []
        pending: list[dict[str, Any]] = []
        invalid_existing: list[dict[str, Any]] = []
        ref_errors: list[dict[str, Any]] = []
        perm_errors: list[dict[str, Any]] = []
        print(
            f"[DRY-RUN] cast={cast_path} ref_dir={ref_dir} out_dir={out_dir} "
            f"total={len(characters)} workers={args.workers} retries={args.retries} "
            f"timeout={args.timeout}s force={args.force} proxy={args.proxy!r} codex_ok={codex_exists}",
            flush=True,
        )
        for char in characters:
            cid = int(char["id"])
            name = str(char.get("name", f"id_{cid}"))
            ref_path = ref_dir / f"sheet_{cid}.png"
            dest = out_dir / f"walk4_{cid}.png"
            appearance_len = len(char["appearance_en"])

            if not args.force:
                ok, meta, reason = validate_walk4_png(dest)
                if ok:
                    note = "" if meta["exact_ideal"] else " [non-1536x1024]"
                    print(
                        f"  [SKIP] id={cid:2d} {name} -> {dest.name} "
                        f"({meta['width']}x{meta['height']}, {meta['kb']} KB){note}",
                        flush=True,
                    )
                    skipped.append({
                        "id": cid,
                        "name": name,
                        "file": str(dest),
                        "width": meta["width"],
                        "height": meta["height"],
                        "kb": meta["kb"],
                    })
                    continue
                if reason.startswith("无权限访问"):
                    perm_errors.append({"id": cid, "name": name, "file": str(dest), "reason": reason})
                    print(f"  [PERM] id={cid:2d} {name} -> {dest.name} ({reason})", flush=True)
                    continue
                if reason != "文件不存在":
                    invalid_existing.append({"id": cid, "name": name, "file": str(dest), "reason": reason})

            ref_ok, ref_meta, ref_reason = validate_ref_sheet_png(ref_path)
            if not ref_ok:
                ref_errors.append({"id": cid, "name": name, "ref_file": str(ref_path), "reason": ref_reason})
                print(f"  [REF-ERR] id={cid:2d} {name} -> {ref_path.name} ({ref_reason})", flush=True)
                continue

            tag = "REGEN" if any(x["id"] == cid for x in invalid_existing) else "TODO"
            prompt_preview = build_codex_prompt(ref_path, dest, char["appearance_en"])
            print(
                f"  [{tag}] id={cid:2d} {name} -> {dest.name} "
                f"(ref={ref_meta['width']}x{ref_meta['height']}, appear={appearance_len}c, prompt={len(prompt_preview)}c)",
                flush=True,
            )
            pending.append({
                "id": cid,
                "name": name,
                "file": str(dest),
                "ref_file": str(ref_path),
                "appearance_chars": appearance_len,
                "prompt_chars": len(prompt_preview),
            })

        summary = {
            "mode": "dry-run",
            "codex_bin": str(codex_bin),
            "codex_executable": codex_exists,
            "proxy": args.proxy,
            "ref_dir": str(ref_dir),
            "out_dir": str(out_dir),
            "counts": {
                "total": len(characters),
                "skipped": len(skipped),
                "pending": len(pending),
                "invalid_existing": len(invalid_existing),
                "ref_errors": len(ref_errors),
                "permission_errors": len(perm_errors),
            },
            "skipped": skipped,
            "pending": pending,
            "ref_errors": ref_errors,
            "permission_errors": perm_errors,
            "failed": [],
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)
        return 2 if (perm_errors or ref_errors) else 0

    try:
        out_dir.mkdir(parents=True, exist_ok=True)
        logs_dir = out_dir / "_logs"
        logs_dir.mkdir(parents=True, exist_ok=True)
    except PermissionError as exc:
        print(f"错误: 无权限创建或写入输出目录 {out_dir}: {exc}", file=sys.stderr)
        return 2

    env = build_subprocess_env(args.proxy)
    printer = ProgressPrinter(len(characters))
    print(
        f"[INIT] cast={cast_path.name} ref_dir={ref_dir} out_dir={out_dir} "
        f"total={len(characters)} workers={args.workers} retries={args.retries} "
        f"timeout={args.timeout}s force={args.force} proxy={args.proxy or '(env)'}",
        flush=True,
    )

    succeeded: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []
    t_all = time.monotonic()

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        future_map = {
            pool.submit(
                run_one_character,
                char,
                ref_dir,
                out_dir,
                logs_dir,
                codex_bin,
                env,
                args.retries,
                args.timeout,
                args.force,
                printer,
            ): char
            for char in characters
        }
        for future in as_completed(future_map):
            status, payload = future.result()
            if status == "succeeded":
                succeeded.append(payload)
            elif status == "skipped":
                skipped.append(payload)
            else:
                failed.append(payload)

    succeeded.sort(key=lambda x: x["id"])
    skipped.sort(key=lambda x: x["id"])
    failed.sort(key=lambda x: x["id"])
    total_elapsed = round(time.monotonic() - t_all, 1)

    summary = {
        "ref_dir": str(ref_dir),
        "out_dir": str(out_dir),
        "elapsed_sec": total_elapsed,
        "counts": {
            "total": len(characters),
            "succeeded": len(succeeded),
            "skipped": len(skipped),
            "failed": len(failed),
        },
        "succeeded": succeeded,
        "skipped": skipped,
        "failed": failed,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
