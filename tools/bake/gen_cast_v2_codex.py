#!/usr/bin/env python3
"""
tools/bake/gen_cast_v2_codex.py
并发调用本机 Codex 原生二进制 (gpt-image-2.6) 批量生成 cast_v2.json 中的
24 张 1536×1024 3×2 角色表 PNG，支持断点续传、Pillow 校验与重试。

仅依赖 Python 3.14 标准库与 Pillow。
"""

from __future__ import annotations

import argparse
import json
import os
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
MIN_BYTES = 100 * 1024  # 100 KB


def parse_ids_spec(spec: str | None, valid_ids: set[int]) -> list[int]:
    """解析类似 '3-23' 或 '0,2,5-8' 的 ID 过滤参数。"""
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


def load_characters(cast_path: Path, ids_spec: str | None) -> list[dict[str, Any]]:
    """读取 cast_v2.json 并按 --ids 筛选角色列表。"""
    if not cast_path.is_file():
        raise FileNotFoundError(f"找不到 cast 文件: {cast_path}")
    data = json.loads(cast_path.read_text(encoding="utf-8"))
    chars = data.get("characters")
    if not isinstance(chars, list) or not chars:
        raise ValueError(f"{cast_path} 中缺少有效的 characters 列表")

    by_id: dict[int, dict[str, Any]] = {}
    for entry in chars:
        cid = int(entry["id"])
        if not entry.get("sheet_prompt"):
            raise ValueError(f"角色 id={cid} 缺少 sheet_prompt")
        by_id[cid] = entry

    target_ids = parse_ids_spec(ids_spec, set(by_id.keys()))
    return [by_id[cid] for cid in target_ids]


def validate_sheet_png(path: Path) -> tuple[bool, dict[str, Any], str]:
    """
    校验角色表 PNG 是否存在、可完整解码、格式为 PNG、宽 >= 1024 且 > 100KB。
    返回: (ok, meta, reason)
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
        return False, meta, f"文件过小 ({meta['kb']} KB <= 100 KB)"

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
            # 触发完整解码，防止半写入或截断损坏
            img.load()
    except Exception as exc:
        return False, meta, f"图片解码失败: {exc}"

    return True, meta, "ok"


def build_codex_prompt(dest_path: Path, sheet_prompt: str) -> str:
    """构造与已验证流程一致的 Codex gpt-image-2.6 生成指令。"""
    return (
        "Use your built-in image generation tool (gpt-image-2.6) to generate ONE "
        f"1536x1024 landscape PNG image and save it directly to {dest_path}. "
        "Strictly NO text, labels, grid lines, or watermarks inside the image. "
        f"Prompt: {sheet_prompt} "
        "After saving, print the file size."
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


def write_attempt_log(log_path: Path, cmd: list[str], returncode: int | str, stdout: str, stderr: str, note: str) -> None:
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
    out_dir: Path,
    logs_dir: Path,
    codex_bin: Path,
    env: dict[str, str],
    retries: int,
    timeout: int,
    force: bool,
    printer: ProgressPrinter,
) -> tuple[str, dict[str, Any]]:
    """执行单个角色的角色表生成、校验与重试。"""
    cid = int(char["id"])
    name = str(char.get("name", f"id_{cid}"))
    dest_path = out_dir / f"sheet_{cid}.png"
    prompt = build_codex_prompt(dest_path, str(char["sheet_prompt"]))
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

    if not force:
        ok, meta, reason = validate_sheet_png(dest_path)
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
            note = "" if meta["exact_ideal"] else " (non-1536x1024)"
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

    max_attempts = 1 + retries
    last_reason = "未知错误"
    total_start = time.monotonic()

    for attempt in range(1, max_attempts + 1):
        # 若准备重试或强制覆盖，先清掉目标文件以防误判上轮残次/旧图
        if attempt > 1 or force:
            safe_unlink(dest_path)

        log_path = logs_dir / f"sheet_{cid}_try{attempt}.log"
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

        # 校验产物（即使退出码非 0 也先看日志原因；若退出码为 0 则严格校图）
        ok, meta, reason = validate_sheet_png(dest_path)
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
        "reason": last_reason,
        "attempts": max_attempts,
        "elapsed_sec": round(total_elapsed, 1),
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="并发调用本机 Codex (gpt-image-2.6) 批量生成 cast_v2.json 3×2 角色表 PNG"
    )
    parser.add_argument(
        "--cast",
        type=Path,
        default=DEFAULT_CAST_PATH,
        help="角色蓝图 JSON 路径（默认 tools/bake/cast_v2.json）",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        required=True,
        help="目标输出目录（如 scratch/cast_v2_raw）",
    )
    parser.add_argument(
        "--ids",
        type=str,
        default=None,
        help="仅处理指定角色 ID，例如 '3-23' 或 '3,4,5'（默认全部）",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=4,
        help="并发线程数（默认 4）",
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
        default=240,
        help="单次 Codex 调用超时秒数（默认 240）",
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
        help="强制重新生成，覆盖已存在的合法 PNG",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="仅打印任务列表与校验配置，不实际调用 Codex",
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
        perm_errors: list[dict[str, Any]] = []
        print(
            f"[DRY-RUN] cast={cast_path} out_dir={out_dir} total={len(characters)} "
            f"workers={args.workers} retries={args.retries} timeout={args.timeout}s "
            f"force={args.force} proxy={args.proxy!r} codex_ok={codex_exists}",
            flush=True,
        )
        for char in characters:
            cid = int(char["id"])
            name = str(char.get("name", f"id_{cid}"))
            dest = out_dir / f"sheet_{cid}.png"
            if not args.force:
                ok, meta, reason = validate_sheet_png(dest)
                if ok:
                    note = "" if meta["exact_ideal"] else " [non-1536x1024]"
                    print(
                        f"  [SKIP] id={cid:2d} {name} -> {dest.name} "
                        f"({meta['width']}x{meta['height']}, {meta['kb']} KB){note}",
                        flush=True,
                    )
                    skipped.append({"id": cid, "name": name, "file": str(dest), "width": meta["width"], "height": meta["height"], "kb": meta["kb"]})
                    continue
                if reason.startswith("无权限访问"):
                    perm_errors.append({"id": cid, "name": name, "file": str(dest), "reason": reason})
                    print(f"  [PERM] id={cid:2d} {name} -> {dest.name} ({reason})", flush=True)
                    continue
                if reason != "文件不存在":
                    invalid_existing.append({"id": cid, "name": name, "file": str(dest), "reason": reason})
                    print(f"  [REGEN] id={cid:2d} {name} -> {dest.name} (现有文件不合法: {reason})", flush=True)
                    pending.append({"id": cid, "name": name, "file": str(dest), "prompt_chars": len(char["sheet_prompt"])})
                    continue
            print(
                f"  [TODO] id={cid:2d} {name} -> {dest.name} (prompt={len(char['sheet_prompt'])} chars)",
                flush=True,
            )
            pending.append({"id": cid, "name": name, "file": str(dest), "prompt_chars": len(char["sheet_prompt"])})

        summary = {
            "mode": "dry-run",
            "codex_bin": str(codex_bin),
            "codex_executable": codex_exists,
            "proxy": args.proxy,
            "out_dir": str(out_dir),
            "counts": {
                "total": len(characters),
                "skipped": len(skipped),
                "pending": len(pending),
                "invalid_existing": len(invalid_existing),
                "permission_errors": len(perm_errors),
            },
            "skipped": skipped,
            "pending": pending,
            "permission_errors": perm_errors,
            "failed": [],
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)
        return 2 if perm_errors else 0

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
        f"[INIT] cast={cast_path.name} out_dir={out_dir} total={len(characters)} "
        f"workers={args.workers} retries={args.retries} timeout={args.timeout}s "
        f"force={args.force} proxy={args.proxy or '(env)'}",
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
