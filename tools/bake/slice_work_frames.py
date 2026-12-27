#!/usr/bin/env python3
"""
tools/bake/slice_work_frames.py
Herdr 现代研发室 2×2 端坐敲键盘工作双帧切图、头部像素级刚性配准与工位实景 GIF 验收管线。

仅依赖 Python 3.14 标准库与 Pillow，零 numpy/cv2/rembg 外部依赖。

功能:
  1. 2×2 投影曲线谷底自动切分 + 双保险透明抠图（复用 slice_character_sheet.py 已验证算法）
     固定排布顺序:
       Row 0 (上排左→右): sit-a,  sit-b
       Row 1 (下排左→右): back-a, back-b
  2. 对齐已有 stand.png 头宽与头顶锚点:
     - 默认读取 mods/studio-office/art/light/people-3d-v2/{id}-stand.png
     - sit-a/sit-b 共用同一缩放比，back-a/back-b 共用同一缩放比
     - 头顶锚定在 stand_top_y + 6（≈ 54px），头部水平中心对齐 cx = 108
  3. 头部像素级刚性配准 (Rigid Head-Lock Registration):
     - 仅取头部 0%~40% 区域，在 dx/dy ∈ [-14, 14] 内先 2px 粗搜再 1px 精搜最小化 RGBA SAD
     - 将 B 帧按最佳 (dx, dy) 刚性平移贴入 228×368 画布，输出 reg_shift / head_mad / hand_motion_score
  4. 输出 8 张 228×368 RGBA PNG（light 4 张 + dark 4 张）
  5. 可选 --gif-out 生成 280ms 无限循环实景工位动态验收 GIF（左侧棋盘格双帧对比 + 右侧 island-0 真实分层合成）
  6. 支持单角色模式（--work-sheet / --id）与批量模式（--raw-dir 扫描 work_{id}.png）
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import slice_character_sheet as scs  # noqa: E402

DEFAULT_OUT_ART = REPO_ROOT / "mods" / "studio-office" / "art"
DEFAULT_SUBDIR = "people-3d-v2"
DEFAULT_HEAD_DROP = 6
DEFAULT_GIF_DURATION_MS = 280
DEFAULT_REG_RANGE = 14

# 无 ref stand 时的兜底值（来自实测 people-3d-v2/0-stand.png）
FALLBACK_STAND_TOP_Y = 48
FALLBACK_HEAD_W = 95.0

GRID_2X2_POSES: tuple[tuple[str, str], tuple[str, str]] = (
    ("sit-a", "sit-b"),
    ("back-a", "back-b"),
)
WORK_POSES: tuple[str, ...] = ("sit-a", "sit-b", "back-a", "back-b")

# scene-data.js 中 island-0 与 far/near 工位的精确世界坐标及层级顺序
ISLAND0_SCENE: dict[str, Any] = {
    "T": 40,
    "cx": 48,
    "cy": 0,
    "ix": 0,
    "iy": 32,
    "room0": -16,
    "room1": -104,
    "IW": 2.8,
    "ID": 1.2,
    "island": {"c": 0.65, "i": 3.95},
    "far": {"c": 1.37, "i": 3.80, "sc": 0.72},
    "near": {"c": 1.37, "i": 5.43, "sc": 0.72},
    "sprites": {
        "island-0": (-8, -56, 144, 44),
        "chair-far": (-18, -46, 18, 12),
        "chair-seat": (-16, -22, 16, 14),
        "chair-back-near": (-17, -42, 17, 6),
        "screen-on": (-18, -32, 18, 8),
    },
    "people": (-27, -76, 30, 16),
}


# ---------------------------------------------------------------------------
# 1. 2×2 谷底智能切分
# ---------------------------------------------------------------------------

def compute_2x2_splits(
    img: Image.Image,
    is_transparent: bool,
    global_bg_rgb: tuple[int, int, int],
    window_ratio: float = 0.12,
    proj_tol: int = 22,
) -> tuple[list[int], list[int]]:
    """
    计算 2×2 网格水平与垂直谷底切分坐标。
    返回 (x_splits=[0, x1, W], y_splits=[0, y1, H])。
    """
    rgba = img.convert("RGBA")
    w, h = rgba.size
    buf = rgba.tobytes()
    stride = w * 4
    tol_sq = proj_tol * proj_tol
    br, bg, bb = global_bg_rgb

    step = 2 if max(w, h) >= 900 else 1
    col_fg = [0] * w
    row_fg = [0] * h
    col_cnt = 0
    row_cnt = (w + step - 1) // step

    for y in range(0, h, step):
        roff = y * stride
        col_cnt += 1
        r_hits = 0
        for x in range(0, w, step):
            i = roff + x * 4
            if is_transparent:
                is_fg = buf[i + 3] > 20
            else:
                is_fg = (
                    buf[i + 3] > 20
                    and scs._color_dist_sq(buf[i], buf[i + 1], buf[i + 2], br, bg, bb) > tol_sq
                )
            if is_fg:
                r_hits += 1
                col_fg[x] += 1
        row_fg[y] = r_hits

    if step > 1:
        for x in range(1, w, step):
            px = x - 1
            nx = x + 1 if x + 1 < w else px
            col_fg[x] = (col_fg[px] + col_fg[nx]) // 2
        for y in range(1, h, step):
            py = y - 1
            ny = y + 1 if y + 1 < h else py
            row_fg[y] = (row_fg[py] + row_fg[ny]) // 2

    col_prof = scs._smooth_1d([c / max(1, col_cnt) for c in col_fg], radius=3)
    row_prof = scs._smooth_1d([r / max(1, row_cnt) for r in row_fg], radius=3)

    x1 = scs._find_valley_split(col_prof, round(w / 2.0), round(w * window_ratio))
    y1 = scs._find_valley_split(row_prof, round(h / 2.0), round(h * window_ratio))

    if x1 < max(8, w // 8) or w - x1 < max(8, w // 8):
        x1 = round(w / 2.0)
    if y1 < max(8, h // 8) or h - y1 < max(8, h // 8):
        y1 = round(h / 2.0)

    return [0, x1, w], [0, y1, h]


# ---------------------------------------------------------------------------
# 2. 参考 stand.png 测量
# ---------------------------------------------------------------------------

def measure_ref_stand(ref_path: Path | None) -> tuple[float, int, bool]:
    """
    读取正式 stand 精灵，返回 (target_head_w, stand_top_y, found_ref)。
    """
    if ref_path is not None and ref_path.exists():
        with Image.open(ref_path) as im:
            rgba = im.convert("RGBA")
            alpha = rgba.getchannel("A")
            bbox = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
            if bbox is not None:
                crop = rgba.crop(bbox)
                hw = scs._estimate_head_width(crop, 0.0, 0.30)
                if hw > 12.0:
                    return hw, bbox[1], True
    return FALLBACK_HEAD_W, FALLBACK_STAND_TOP_Y, False


# ---------------------------------------------------------------------------
# 3. 头部像素级刚性配准 + 指标量化
# ---------------------------------------------------------------------------

def _region_sad_and_mad(
    buf_a: bytes,
    buf_b: bytes,
    w: int,
    h: int,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    dx: int,
    dy: int,
    step: int = 1,
    alpha_weight: float = 1.5,
) -> tuple[float, float, int]:
    """
    计算 B 平移 (dx, dy) 后在区域 [x0, x1) × [y0, y1) 与 A 的加权 RGBA SAD 及并集平均像素差 MAD。
    返回 (sad, mad, union_px)。
    """
    stride = w * 4
    sad = 0.0
    union_px = 0
    for y in range(y0, y1, step):
        by = y - dy
        roff_a = y * stride
        b_y_valid = 0 <= by < h
        roff_b = by * stride
        for x in range(x0, x1, step):
            ia = roff_a + x * 4
            aa = buf_a[ia + 3]
            bx = x - dx
            if b_y_valid and 0 <= bx < w:
                ib = roff_b + bx * 4
                ab = buf_b[ib + 3]
                if aa == 0 and ab == 0:
                    continue
                if aa > 8 or ab > 8:
                    union_px += 1
                sad += (
                    abs(aa - ab) * alpha_weight
                    + abs(buf_a[ia] - buf_b[ib])
                    + abs(buf_a[ia + 1] - buf_b[ib + 1])
                    + abs(buf_a[ia + 2] - buf_b[ib + 2])
                )
            else:
                if aa == 0:
                    continue
                if aa > 8:
                    union_px += 1
                sad += aa * alpha_weight + buf_a[ia] + buf_a[ia + 1] + buf_a[ia + 2]

    denom = max(1, union_px) * (3.0 + alpha_weight)
    return sad, sad / denom, union_px


def _compute_hand_motion_score(
    buf_a: bytes,
    buf_b: bytes,
    w: int,
    h: int,
    bbox_a: tuple[int, int, int, int],
) -> float:
    """
    计算躯干中下部 42% ~ 78% 区域在 A/B 两帧间的平均像素差异（0~255），量化手部运动强度。
    """
    ax0, ay0, ax1, ay1 = bbox_a
    ah = max(1, ay1 - ay0)
    y0 = max(0, ay0 + round(ah * 0.42))
    y1 = min(h, ay0 + round(ah * 0.78))
    x0 = max(0, ax0 - 16)
    x1 = min(w, ax1 + 16)
    if y1 <= y0 or x1 <= x0:
        return 0.0
    _, mad, _ = _region_sad_and_mad(
        buf_a, buf_b, w, h, x0, y0, x1, y1, dx=0, dy=0, step=1, alpha_weight=1.0
    )
    return round(mad, 3)


def _paste_with_clip(dst: Image.Image, src: Image.Image, px: int, py: int) -> None:
    """支持负坐标偏移的安全粘贴，避免贴出画布边界时丢图。"""
    dw, dh = dst.size
    sw, sh = src.size
    ix0 = max(0, px)
    iy0 = max(0, py)
    ix1 = min(dw, px + sw)
    iy1 = min(dh, py + sh)
    if ix1 <= ix0 or iy1 <= iy0:
        return
    crop = src.crop((ix0 - px, iy0 - py, ix1 - px, iy1 - py))
    dst.paste(crop, (ix0, iy0))


def _place_resized_frame(resized: Image.Image, anchor_top_y: int, shift_x: int = 0, shift_y: int = 0) -> tuple[Image.Image, int, int]:
    """按头部中心对齐 TARGET_CX、头顶对齐 anchor_top_y 并附加平移贴入 228×368 画布。"""
    head_cx = scs._weighted_x_center(resized, 0.02, 0.34)
    base_px = round(scs.TARGET_CX - head_cx)
    base_py = round(anchor_top_y)
    canvas = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    _paste_with_clip(canvas, resized, base_px + shift_x, base_py + shift_y)
    return canvas, base_px, base_py


def register_head_pair(
    resized_a: Image.Image,
    resized_b: Image.Image,
    anchor_top_y: int,
    reg_range: int = DEFAULT_REG_RANGE,
) -> tuple[Image.Image, Image.Image, dict[str, Any]]:
    """
    将 B 帧头部（0% ~ 40%）与 A 帧做刚性平移像素级配准。
    在 dx/dy ∈ [-reg_range, reg_range] 范围内先 2px 粗搜再 1px 精搜，最小化加权 RGBA SAD。
    """
    canvas_a, _, _ = _place_resized_frame(resized_a, anchor_top_y, 0, 0)
    canvas_b_init, base_bx, base_by = _place_resized_frame(resized_b, anchor_top_y, 0, 0)

    alpha_a = canvas_a.getchannel("A")
    bbox_a = alpha_a.point(lambda v: 255 if v > 8 else 0).getbbox()
    if bbox_a is None:
        raise ValueError("基准帧 A 为空，无法进行头部配准")

    ax0, ay0, ax1, ay1 = bbox_a
    ah = max(1, ay1 - ay0)
    hx0 = max(0, ax0 - 4)
    hx1 = min(scs.SPRITE_W, ax1 + 4)
    hy0 = max(0, ay0 - 2)
    hy1 = min(scs.SPRITE_H, ay0 + max(24, round(ah * 0.40)))

    buf_a = canvas_a.tobytes()
    buf_b0 = canvas_b_init.tobytes()

    _, mad_before, _ = _region_sad_and_mad(
        buf_a, buf_b0, scs.SPRITE_W, scs.SPRITE_H, hx0, hy0, hx1, hy1, 0, 0, step=1
    )

    # 阶段 1: 2px 粗搜
    best_coarse_sad = float("inf")
    best_c = (0, 0)
    for dy in range(-reg_range, reg_range + 1, 2):
        for dx in range(-reg_range, reg_range + 1, 2):
            sad, _, _ = _region_sad_and_mad(
                buf_a, buf_b0, scs.SPRITE_W, scs.SPRITE_H, hx0, hy0, hx1, hy1, dx, dy, step=2
            )
            if sad < best_coarse_sad - 1e-6 or (
                abs(sad - best_coarse_sad) <= 1e-6 and abs(dx) + abs(dy) < abs(best_c[0]) + abs(best_c[1])
            ):
                best_coarse_sad = sad
                best_c = (dx, dy)

    # 阶段 2: 1px 精搜
    best_sad = float("inf")
    best_mad = mad_before
    best_shift = best_c
    lo_x = max(-reg_range, best_c[0] - 2)
    hi_x = min(reg_range, best_c[0] + 2)
    lo_y = max(-reg_range, best_c[1] - 2)
    hi_y = min(reg_range, best_c[1] + 2)
    for dy in range(lo_y, hi_y + 1):
        for dx in range(lo_x, hi_x + 1):
            sad, mad, _ = _region_sad_and_mad(
                buf_a, buf_b0, scs.SPRITE_W, scs.SPRITE_H, hx0, hy0, hx1, hy1, dx, dy, step=1
            )
            if sad < best_sad - 1e-6 or (
                abs(sad - best_sad) <= 1e-6 and abs(dx) + abs(dy) < abs(best_shift[0]) + abs(best_shift[1])
            ):
                best_sad = sad
                best_mad = mad
                best_shift = (dx, dy)

    # 基于原始缩放图重新贴图（避免预先在边缘裁切导致信息丢失）
    canvas_b = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    _paste_with_clip(canvas_b, resized_b, base_bx + best_shift[0], base_by + best_shift[1])

    buf_b = canvas_b.tobytes()
    hand_motion = _compute_hand_motion_score(buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, bbox_a)

    # 若重新贴图有边缘变化，回算精确 head_mad
    _, final_head_mad, _ = _region_sad_and_mad(
        buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, hx0, hy0, hx1, hy1, 0, 0, step=1
    )

    warnings: list[str] = []
    if final_head_mad > 18.0:
        warnings.append(f"head_unstable:{final_head_mad:.2f}")
    if hand_motion < 1.5:
        warnings.append(f"low_hand_motion:{hand_motion:.2f}")
    if abs(best_shift[0]) >= reg_range or abs(best_shift[1]) >= reg_range:
        warnings.append(f"reg_shift_hit_limit:{list(best_shift)}")

    info = {
        "reg_shift": [best_shift[0], best_shift[1]],
        "head_mad_before": round(mad_before, 3),
        "head_mad": round(final_head_mad, 3),
        "hand_motion_score": hand_motion,
        "head_box": [hx0, hy0, hx1, hy1],
        "warnings": warnings,
    }
    return canvas_a, canvas_b, info


# ---------------------------------------------------------------------------
# 4. 工位实景分层素材渲染（优先真 SVG 光栅化，沙盒/无工具时 4× AA 矢量回退）
# ---------------------------------------------------------------------------

def _world_pt(c: float, i: float, z: float = 0.0) -> tuple[float, float]:
    s = ISLAND0_SCENE
    return (
        c * s["cx"] + i * s["ix"] - s["room0"],
        c * s["cy"] + i * s["iy"] - z * s["T"] - s["room1"],
    )


def _rasterize_svg_file(svg_path: Path, out_w: int, out_h: int, work_dir: Path) -> tuple[Image.Image | None, str | None]:
    """尝试使用 rsvg-convert / magick / Google Chrome 将 SVG 光栅化为透明 RGBA PNG。"""
    if not svg_path.exists():
        return None, None
    out_png = work_dir / f"{svg_path.stem}.png"

    rsvg = shutil.which("rsvg-convert")
    if rsvg:
        try:
            proc = subprocess.run(
                [rsvg, "-w", str(out_w), "-h", str(out_h), str(svg_path), "-o", str(out_png)],
                capture_output=True,
                timeout=8,
                check=False,
            )
            if proc.returncode == 0 and out_png.exists():
                with Image.open(out_png) as im:
                    return im.convert("RGBA"), "rsvg"
        except (OSError, subprocess.SubprocessError):
            pass

    magick = shutil.which("magick")
    if magick:
        try:
            proc = subprocess.run(
                [
                    magick, "-background", "none", "-density", "288",
                    str(svg_path), "-resize", f"{out_w}x{out_h}!", str(out_png),
                ],
                capture_output=True,
                timeout=8,
                check=False,
            )
            if proc.returncode == 0 and out_png.exists():
                with Image.open(out_png) as im:
                    return im.convert("RGBA"), "magick"
        except (OSError, subprocess.SubprocessError):
            pass

    chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    if chrome.exists():
        profile_dir = work_dir / "chrome_profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        try:
            proc = subprocess.run(
                [
                    str(chrome),
                    "--headless=new",
                    "--disable-gpu",
                    "--no-sandbox",
                    f"--user-data-dir={profile_dir}",
                    "--default-background-color=00000000",
                    f"--window-size={out_w},{out_h}",
                    f"--screenshot={out_png}",
                    svg_path.resolve().as_uri(),
                ],
                capture_output=True,
                timeout=10,
                check=False,
            )
            if proc.returncode == 0 and out_png.exists():
                with Image.open(out_png) as im:
                    return im.convert("RGBA").resize((out_w, out_h), Image.Resampling.LANCZOS), "chrome"
        except (OSError, subprocess.SubprocessError):
            pass

    return None, None


def _draw_fallback_sprite(name: str, w: int, h: int) -> Image.Image:
    """
    无外部 SVG 光栅化工具时（例如沙盒环境），用 Pillow 4× 超采样绘制
    与 island-0.svg 同色系的暖橡木桌岛、双银灰显示器与办公椅剪影。
    """
    ss = 4
    cw, ch = max(4, w * ss), max(4, h * ss)
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")

    def sx(v: float) -> int:
        return round(v * ss * (w / max(1.0, float(ISLAND0_SCENE["sprites"][name][2] - ISLAND0_SCENE["sprites"][name][0]))))

    def sy(v: float) -> int:
        return round(v * ss * (h / max(1.0, float(ISLAND0_SCENE["sprites"][name][3] - ISLAND0_SCENE["sprites"][name][1]))))

    bb = ISLAND0_SCENE["sprites"][name]
    ox, oy = -bb[0], -bb[1]  # viewBox 左上偏移

    def rx(val: float) -> int:
        return sx(val + ox)

    def ry(val: float) -> int:
        return sy(val + oy)

    if name == "island-0":
        # 地面柔影
        d.rounded_rectangle([rx(2), ry(30), rx(136), ry(41)], radius=sy(5), fill=(43, 54, 72, 34))
        # 深灰金属桌腿
        for lx in (3, 62, 121):
            d.rounded_rectangle([rx(lx), ry(12), rx(lx + 6), ry(36)], radius=sx(1.5), fill=(52, 60, 76, 255))
        # 暖橡木桌面 + 厚边
        d.rounded_rectangle([rx(-2), ry(-24), rx(138), ry(15)], radius=sx(3), fill=(210, 180, 140, 255))
        d.rounded_rectangle([rx(-2), ry(-26), rx(138), ry(12)], radius=sx(3), fill=(238, 221, 196, 255), outline=(196, 170, 134, 255), width=max(1, ss // 2))
        # 桌面浅灰垫 + 键盘 + 鼠标
        for mx in (21, 86):
            d.rounded_rectangle([rx(mx), ry(1), rx(mx + 27), ry(9.5)], radius=sx(1.5), fill=(229, 232, 238, 255))
            d.rounded_rectangle([rx(mx + 4.5), ry(2.6), rx(mx + 18), ry(7)], radius=sx(0.8), fill=(247, 248, 250, 255), outline=(200, 207, 217, 255), width=1)
            d.ellipse([rx(mx + 20), ry(2.6), rx(mx + 23), ry(7)], fill=(236, 239, 244, 255), outline=(196, 203, 214, 255), width=1)
        # 左右双显示器（面向 far 和 near）
        for bx in (19.6, 84.8):
            d.rounded_rectangle([rx(bx + 9), ry(-4), rx(bx + 21), ry(-1)], radius=sx(0.8), fill=(192, 200, 214, 255))
            d.rectangle([rx(bx + 13.5), ry(-9), rx(bx + 16.5), ry(-3)], fill=(158, 168, 185, 255))
            d.rounded_rectangle([rx(bx), ry(-22.2), rx(bx + 30), ry(-5)], radius=sx(1.6), fill=(188, 196, 210, 255), outline=(92, 102, 120, 160), width=max(1, ss // 2))
            d.rounded_rectangle([rx(bx + 1.2), ry(-20.2), rx(bx + 28.8), ry(-6.2)], radius=sx(0.8), fill=(214, 222, 234, 255))
        # 小盆栽装饰增加真实办公室质感
        d.rounded_rectangle([rx(4), ry(-16), rx(11), ry(-7)], radius=sx(1.2), fill=(216, 136, 124, 255))
        d.ellipse([rx(2), ry(-23), rx(13), ry(-14)], fill=(116, 164, 128, 255))

    elif name == "screen-on":
        # near 侧面对用户亮起的深蓝代码显示器（背面是银灰，前面在 island-0 上）
        d.rounded_rectangle([rx(-15), ry(-22), rx(15), ry(-5)], radius=sx(1.6), fill=(37, 44, 56, 255))
        d.rounded_rectangle([rx(-13.6), ry(-20.4), rx(13.6), ry(-6.6)], radius=sx(0.8), fill=(40, 56, 82, 255))
        for idx, col in enumerate(((124, 196, 255, 220), (156, 224, 168, 210), (242, 200, 128, 200), (168, 184, 214, 190))):
            ly = -18 + idx * 2.8
            lw = 18 - (idx % 2) * 5
            d.line([(rx(-11), ry(ly)), (rx(-11 + lw), ry(ly))], fill=col, width=max(2, ss))

    elif name == "chair-far":
        d.ellipse([rx(-11), ry(1), rx(11), ry(9)], fill=(43, 54, 72, 36))
        d.rectangle([rx(-1.8), ry(-8), rx(1.8), ry(5)], fill=(86, 94, 110, 255))
        d.rounded_rectangle([rx(-14), ry(-39), rx(14), ry(-15)], radius=sx(5), fill=(112, 124, 144, 255), outline=(72, 82, 100, 220), width=max(1, ss // 2))
        d.rounded_rectangle([rx(-13), ry(-14), rx(13), ry(-4)], radius=sx(3.5), fill=(92, 104, 122, 255))

    elif name == "chair-seat":
        d.ellipse([rx(-12), ry(1), rx(12), ry(10)], fill=(43, 54, 72, 42))
        d.rectangle([rx(-2), ry(-7), rx(2), ry(6)], fill=(82, 90, 106, 255))
        d.rounded_rectangle([rx(-13), ry(-13), rx(13), ry(-2)], radius=sx(4), fill=(102, 114, 134, 255), outline=(68, 78, 96, 220), width=max(1, ss // 2))

    elif name == "chair-back-near":
        # near 侧办公椅背（遮挡 back 坐姿下半身）
        d.rounded_rectangle([rx(-14.5), ry(-37), rx(14.5), ry(-11)], radius=sx(5), fill=(116, 128, 148, 255), outline=(74, 84, 102, 230), width=max(1, ss // 2))
        d.rounded_rectangle([rx(-11), ry(-33), rx(11), ry(-15)], radius=sx(3.5), fill=(134, 146, 166, 255))
        d.rectangle([rx(-2), ry(-11), rx(2), ry(-2)], fill=(76, 86, 102, 255))

    return img.resize((w, h), Image.Resampling.LANCZOS)


def _load_scene_assets(art_dir: Path, scale: float, temp_dir: Path) -> tuple[dict[str, Image.Image], str]:
    """加载或回退绘制 island-0 实景 5 个图层素材。"""
    names = ("island-0", "chair-far", "chair-seat", "chair-back-near", "screen-on")
    light_dir = art_dir / "light"
    assets: dict[str, Image.Image] = {}
    renderer_used: str | None = None
    svg_ok = True

    temp_dir.mkdir(parents=True, exist_ok=True)
    for name in names:
        bb = ISLAND0_SCENE["sprites"][name]
        tw = max(4, round((bb[2] - bb[0]) * scale))
        th = max(4, round((bb[3] - bb[1]) * scale))
        if svg_ok:
            im, kind = _rasterize_svg_file(light_dir / f"{name}.svg", tw, th, temp_dir)
            if im is not None and kind is not None:
                assets[name] = im
                renderer_used = kind
                continue
            svg_ok = False
        assets[name] = _draw_fallback_sprite(name, tw, th)

    return assets, renderer_used or "pillow_fallback"


def _quantize_gif_frames(frames_rgba: list[Image.Image]) -> list[Image.Image]:
    """将多帧 RGBA 合成到统一共享调色板，彻底消除 GIF 静态背景闪烁。"""
    rgb_frames = [f.convert("RGB") for f in frames_rgba]
    w, h = rgb_frames[0].size
    atlas = Image.new("RGB", (w * len(rgb_frames), h))
    for i, rf in enumerate(rgb_frames):
        atlas.paste(rf, (i * w, 0))
    palette_img = atlas.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
    return [rf.quantize(palette=palette_img, dither=Image.Dither.NONE) for rf in rgb_frames]


def build_work_qa_gif(
    char_id: str,
    light_sprites: dict[str, Image.Image],
    pair_stats: dict[str, Any],
    anchor_top_y: int,
    out_art: Path,
    gif_out: Path,
    duration_ms: int = DEFAULT_GIF_DURATION_MS,
) -> str:
    """
    输出 2 帧循环动态验收 GIF:
      左侧: 棋盘格底并排展示 sit-a↔sit-b 与 back-a↔back-b（含绿色头顶对齐线与配准数据）
      右侧: 按 scene-data.js island-0 真实分层遮挡关系展示 far(sit) + near(back) 敲键盘动效
    返回实际使用的场景图层渲染器名称。
    """
    pad = 16
    gap = 12
    title_h = 34
    label_h = 22
    footer_h = 22

    left_w = scs.SPRITE_W * 2 + gap
    right_w = 500
    canvas_w = pad * 3 + left_w + right_w
    canvas_h = pad + title_h + label_h + scs.SPRITE_H + footer_h + pad

    scene_scale = 2.6
    # 计算 island-0 + far/near 的世界包围盒以居中放入右侧面板
    s = ISLAND0_SCENE
    is_wx, is_wy = _world_pt(s["island"]["c"], s["island"]["i"])
    far_wx, far_wy = _world_pt(s["far"]["c"], s["far"]["i"])
    near_wx, near_wy = _world_pt(s["near"]["c"], s["near"]["i"])
    scr_wx, scr_wy = _world_pt(s["island"]["c"] + s["near"]["sc"], s["island"]["i"])

    scene_min_x = is_wx + s["sprites"]["island-0"][0]
    scene_max_x = is_wx + s["sprites"]["island-0"][2]
    scene_min_y = far_wy + s["people"][1]
    scene_max_y = near_wy + s["people"][3]
    scene_w_px = round((scene_max_x - scene_min_x) * scene_scale)
    scene_h_px = round((scene_max_y - scene_min_y) * scene_scale)

    temp_svg_dir = gif_out.parent / f".tmp_svg_{char_id}"
    try:
        scene_assets, renderer_name = _load_scene_assets(out_art, scene_scale, temp_svg_dir)
    finally:
        if temp_svg_dir.exists():
            shutil.rmtree(temp_svg_dir, ignore_errors=True)

    font = ImageFont.load_default()
    frames_rgba: list[Image.Image] = []

    sit_info = pair_stats["sit"]
    back_info = pair_stats["back"]

    for frame_idx, suffix in enumerate(("a", "b")):
        frame = Image.new("RGBA", (canvas_w, canvas_h), (246, 248, 251, 255))
        draw = ImageDraw.Draw(frame, "RGBA")

        # 顶栏标题
        title = (
            f"WORK QA id={char_id}  frame={suffix.upper()} ({duration_ms}ms)  "
            f"anchor_y={anchor_top_y}  renderer={renderer_name}"
        )
        draw.text((pad, pad + 8), title, fill=(32, 38, 48, 255), font=font)

        panel_y = pad + title_h + label_h

        # 左侧: sit 与 back 双帧交替（棋盘格 + 绿色头顶线 + 蓝中心线）
        left_items = (
            ("sit", light_sprites[f"sit-{suffix}"], sit_info, pad),
            ("back", light_sprites[f"back-{suffix}"], back_info, pad + scs.SPRITE_W + gap),
        )
        for group_name, spr, info, gx in left_items:
            tag = (
                f"{group_name}-{suffix}  shift={info['reg_shift']}  "
                f"hMAD={info['head_mad']:.1f}  hand={info['hand_motion_score']:.1f}"
            )
            draw.text((gx + 2, panel_y - 16), tag, fill=(52, 60, 74, 255), font=font)

            tile = scs._make_checkerboard(scs.SPRITE_W, scs.SPRITE_H, tile=16)
            td = ImageDraw.Draw(tile, "RGBA")
            scs._draw_dashed_hline(td, 0, scs.SPRITE_W - 1, anchor_top_y, (38, 178, 92, 220))
            scs._draw_dashed_vline(td, scs.TARGET_CX, 0, scs.SPRITE_H - 1, (72, 128, 228, 120))
            tile = Image.alpha_composite(tile, spr)
            frame.paste(tile, (gx, panel_y))
            draw.rectangle([gx, panel_y, gx + scs.SPRITE_W - 1, panel_y + scs.SPRITE_H - 1], outline=(182, 190, 204, 255), width=1)

        # 右侧: island-0 实景分层工位
        rx = pad * 2 + left_w
        draw.text((rx + 2, panel_y - 16), f"island-0 preview (far=sit-{suffix}, near=back-{suffix})", fill=(52, 60, 74, 255), font=font)
        stage = Image.new("RGBA", (right_w, scs.SPRITE_H), (238, 241, 246, 255))
        sd = ImageDraw.Draw(stage, "RGBA")
        # 柔和办公地砖网格
        step_g = 32
        for gx in range(0, right_w, step_g):
            sd.line([(gx, 0), (gx, scs.SPRITE_H)], fill=(224, 229, 238, 255), width=1)
        for gy in range(0, scs.SPRITE_H, step_g):
            sd.line([(0, gy), (right_w, gy)], fill=(224, 229, 238, 255), width=1)

        ox = (right_w - scene_w_px) // 2
        oy = (scs.SPRITE_H - scene_h_px) // 2

        def _stage_pos(wx: float, wy: float, bb: tuple[int, int, int, int]) -> tuple[int, int]:
            return (
                ox + round((wx + bb[0] - scene_min_x) * scene_scale),
                oy + round((wy + bb[1] - scene_min_y) * scene_scale),
            )

        pw = round((s["people"][2] - s["people"][0]) * scene_scale)
        ph = round((s["people"][3] - s["people"][1]) * scene_scale)
        sit_small = light_sprites[f"sit-{suffix}"].resize((pw, ph), Image.Resampling.LANCZOS)
        back_small = light_sprites[f"back-{suffix}"].resize((pw, ph), Image.Resampling.LANCZOS)

        # 按 place.js 精确 depth 顺序从后到前合成
        layers = [
            (scene_assets["chair-far"], _stage_pos(far_wx, far_wy, s["sprites"]["chair-far"])),
            (sit_small, _stage_pos(far_wx, far_wy, s["people"])),
            (scene_assets["island-0"], _stage_pos(is_wx, is_wy, s["sprites"]["island-0"])),
            (scene_assets["screen-on"], _stage_pos(scr_wx, scr_wy, s["sprites"]["screen-on"])),
            (scene_assets["chair-seat"], _stage_pos(near_wx, near_wy, s["sprites"]["chair-seat"])),
            (back_small, _stage_pos(near_wx, near_wy, s["people"])),
            (scene_assets["chair-back-near"], _stage_pos(near_wx, near_wy, s["sprites"]["chair-back-near"])),
        ]
        for layer_img, (lx, ly) in layers:
            tmp = Image.new("RGBA", stage.size, (0, 0, 0, 0))
            _paste_with_clip(tmp, layer_img, lx, ly)
            stage = Image.alpha_composite(stage, tmp)

        frame.paste(stage, (rx, panel_y))
        draw.rectangle([rx, panel_y, rx + right_w - 1, panel_y + scs.SPRITE_H - 1], outline=(182, 190, 204, 255), width=1)

        # 底部状态条
        draw.text(
            (pad, panel_y + scs.SPRITE_H + 6),
            f"Frame {frame_idx + 1}/2 ({suffix.upper()})   green line = head top anchor (y={anchor_top_y})   blue line = cx={scs.TARGET_CX}",
            fill=(88, 96, 112, 255),
            font=font,
        )
        frames_rgba.append(frame)

    gif_out.parent.mkdir(parents=True, exist_ok=True)
    pal_frames = _quantize_gif_frames(frames_rgba)
    pal_frames[0].save(
        gif_out,
        format="GIF",
        save_all=True,
        append_images=pal_frames[1:],
        duration=duration_ms,
        loop=0,
        optimize=False,
    )
    return renderer_name


# ---------------------------------------------------------------------------
# 5. 单角色与批量处理入口
# ---------------------------------------------------------------------------

def process_work_sheet(
    sheet_path: Path,
    char_id: str,
    out_art: Path,
    subdir: str = DEFAULT_SUBDIR,
    ref_stand: Path | None = None,
    tol: int = scs.DEFAULT_TOL,
    feather: int = scs.DEFAULT_FEATHER,
    min_comp_ratio: float = scs.DEFAULT_MIN_COMP_RATIO,
    clean_shadow: bool = True,
    head_drop: int = DEFAULT_HEAD_DROP,
    reg_range: int = DEFAULT_REG_RANGE,
    gif_out: Path | None = None,
    gif_duration_ms: int = DEFAULT_GIF_DURATION_MS,
) -> dict[str, Any]:
    """执行单张 2×2 工作双帧角色表的切图、对齐、头部刚性配准、输出 PNG 与可选 GIF。"""
    with Image.open(sheet_path) as raw_im:
        sheet = raw_im.convert("RGBA")
    w, h = sheet.size

    is_transparent, global_bg_rgb = scs.detect_background_mode(sheet)
    x_splits, y_splits = compute_2x2_splits(sheet, is_transparent, global_bg_rgb)

    cropped_map: dict[str, Image.Image] = {}
    cell_meta: dict[str, Any] = {}
    for row_idx in range(2):
        for col_idx in range(2):
            pose = GRID_2X2_POSES[row_idx][col_idx]
            box = (x_splits[col_idx], y_splits[row_idx], x_splits[col_idx + 1], y_splits[row_idx + 1])
            cell = sheet.crop(box)
            cropped, meta = scs.matte_cell(
                cell,
                is_transparent=is_transparent,
                global_bg_rgb=global_bg_rgb,
                tol=tol,
                feather=feather,
                min_comp_ratio=min_comp_ratio,
                clean_shadow=clean_shadow,
            )
            meta["grid_box"] = list(box)
            cropped_map[pose] = cropped
            cell_meta[pose] = meta

    # 默认参考同目录下 {id}-stand.png
    effective_ref = ref_stand if ref_stand is not None else (out_art / "light" / subdir / f"{char_id}-stand.png")
    target_head_w, stand_top_y, found_ref = measure_ref_stand(effective_ref)
    anchor_top_y = stand_top_y + head_drop

    global_warnings: list[str] = []
    if not found_ref:
        global_warnings.append(f"ref_stand_missing_used_default:{effective_ref}")

    light_sprites: dict[str, Image.Image] = {}
    dark_sprites: dict[str, Image.Image] = {}
    pair_stats: dict[str, Any] = {}
    group_scales: dict[str, float] = {}

    for group_name, pose_a, pose_b in (("sit", "sit-a", "sit-b"), ("back", "back-a", "back-b")):
        crop_a = cropped_map[pose_a]
        crop_b = cropped_map[pose_b]
        hw_a = scs._estimate_head_width(crop_a, 0.0, 0.38)
        hw_b = scs._estimate_head_width(crop_b, 0.0, 0.38)
        hw_mean = (hw_a + hw_b) / 2.0
        if hw_mean > 8.0:
            g_scale = target_head_w / hw_mean
        else:
            g_scale = 260.0 / max(1, max(crop_a.height, crop_b.height))

        # 成对统一容身护栏：确保 A/B 严格保持完全相同的缩放比
        max_bw = max(crop_a.width, crop_b.width)
        max_bh = max(crop_a.height, crop_b.height)
        if max_bw * g_scale > scs.SPRITE_W - 6:
            g_scale = (scs.SPRITE_W - 6) / max_bw
            global_warnings.append(f"{group_name}:pair_width_guard")
        if anchor_top_y + max_bh * g_scale > scs.SPRITE_H - 2:
            g_scale = max(0.1, (scs.SPRITE_H - 2 - anchor_top_y) / max_bh)
            global_warnings.append(f"{group_name}:pair_height_guard")

        sw_a, sh_a = max(1, round(crop_a.width * g_scale)), max(1, round(crop_a.height * g_scale))
        sw_b, sh_b = max(1, round(crop_b.width * g_scale)), max(1, round(crop_b.height * g_scale))
        res_a = crop_a.resize((sw_a, sh_a), Image.Resampling.LANCZOS)
        res_b = crop_b.resize((sw_b, sh_b), Image.Resampling.LANCZOS)

        canvas_a, canvas_b, reg_info = register_head_pair(
            res_a, res_b, anchor_top_y=anchor_top_y, reg_range=reg_range
        )
        group_scales[group_name] = round(g_scale, 5)
        reg_info["scale"] = round(g_scale, 5)
        reg_info["head_w_a"] = round(hw_a, 1)
        reg_info["head_w_b"] = round(hw_b, 1)
        pair_stats[group_name] = reg_info
        for wtxt in reg_info["warnings"]:
            global_warnings.append(f"{group_name}:{wtxt}")

        light_sprites[pose_a] = canvas_a
        light_sprites[pose_b] = canvas_b
        dark_sprites[pose_a] = scs.apply_dark_theme(canvas_a)
        dark_sprites[pose_b] = scs.apply_dark_theme(canvas_b)

    light_dir = out_art / "light" / subdir
    dark_dir = out_art / "dark" / subdir
    light_dir.mkdir(parents=True, exist_ok=True)
    dark_dir.mkdir(parents=True, exist_ok=True)

    pose_report: dict[str, Any] = {}
    for pose in WORK_POSES:
        light_sprites[pose].save(light_dir / f"{char_id}-{pose}.png", "PNG")
        dark_sprites[pose].save(dark_dir / f"{char_id}-{pose}.png", "PNG")
        bbox, cov, y_feet = scs._compute_alpha_metrics(light_sprites[pose])
        pose_report[pose] = {
            "bbox": bbox,
            "y_feet": y_feet,
            "coverage": cov,
            "shadow_cleaned_px": cell_meta[pose]["shadow_cleaned_px"],
            "removed_noise_px": cell_meta[pose]["removed_noise_px"],
        }

    scene_renderer = None
    if gif_out is not None:
        scene_renderer = build_work_qa_gif(
            char_id=char_id,
            light_sprites=light_sprites,
            pair_stats=pair_stats,
            anchor_top_y=anchor_top_y,
            out_art=out_art,
            gif_out=gif_out,
            duration_ms=gif_duration_ms,
        )

    return {
        "id": char_id,
        "work_sheet": str(sheet_path),
        "sheet_size": [w, h],
        "mode": "transparent" if is_transparent else "opaque",
        "splits": {"x": x_splits, "y": y_splits},
        "ref_stand": str(effective_ref),
        "ref_stand_found": found_ref,
        "target_head_w": round(target_head_w, 1),
        "stand_top_y": stand_top_y,
        "anchor_top_y": anchor_top_y,
        "group_scales": group_scales,
        "pairs": pair_stats,
        "poses": pose_report,
        "gif_path": str(gif_out) if gif_out is not None else None,
        "scene_renderer": scene_renderer,
        "warnings": global_warnings,
    }


def _discover_work_sheets(raw_dir: Path) -> list[tuple[str, Path]]:
    pat = re.compile(r"^work_(.+)\.png$", re.IGNORECASE)
    found: list[tuple[str, Path]] = []
    for fp in raw_dir.iterdir():
        if not fp.is_file():
            continue
        m = pat.match(fp.name)
        if m:
            found.append((m.group(1), fp))

    def _sort_key(item: tuple[str, Path]) -> tuple[int, int, str]:
        cid = item[0]
        if cid.isdigit():
            return (0, int(cid), cid)
        return (1, 0, cid)

    found.sort(key=_sort_key)
    return found


def _resolve_batch_gif_path(gif_out: Path | None, char_id: str, total: int) -> Path | None:
    if gif_out is None:
        return None
    if total == 1 and gif_out.suffix.lower() == ".gif":
        return gif_out
    if gif_out.suffix.lower() == ".gif":
        return gif_out.with_name(f"{gif_out.stem}_{char_id}.gif")
    return gif_out / f"work_qa_{char_id}.gif"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Herdr 2×2 工作双帧切图、头部刚性配准与 GIF 验收管线")
    # 单角色模式
    p.add_argument("--work-sheet", type=str, default=None, help="输入 2×2 工作帧角色表 PNG 路径")
    p.add_argument("--id", type=str, default=None, help="角色 ID")
    p.add_argument("--ref-stand", type=str, default=None, help="参考 stand.png 路径")
    # 批量模式
    p.add_argument("--raw-dir", type=str, default=None, help="批量扫描 work_{id}.png 的目录")
    p.add_argument("--ref-dir", type=str, default=None, help="批量模式下参考 {id}-stand.png 所在目录")
    # 输出
    p.add_argument("--out-art", type=str, default=str(DEFAULT_OUT_ART), help="精灵输出根目录")
    p.add_argument("--subdir", type=str, default=DEFAULT_SUBDIR, help="light/dark 下子目录（默认 people-3d-v2）")
    p.add_argument("--gif-out", type=str, default=None, help="动态验收 GIF 输出路径（或批量目录）")
    p.add_argument("--gif-duration", type=int, default=DEFAULT_GIF_DURATION_MS, help="GIF 每帧时长 ms（默认 280）")
    # 算法参数
    p.add_argument("--tol", type=int, default=scs.DEFAULT_TOL, help="背景 Flood-Fill 主容差（默认 26）")
    p.add_argument("--feather", type=int, default=scs.DEFAULT_FEATHER, help="边缘平滑过渡容差（默认 18）")
    p.add_argument("--head-drop", type=int, default=DEFAULT_HEAD_DROP, help="相对 stand 头顶下移像素（默认 6）")
    p.add_argument("--reg-range", type=int, default=DEFAULT_REG_RANGE, help="头部刚性配准搜索半径（默认 14）")
    p.add_argument("--min-component-ratio", type=float, default=scs.DEFAULT_MIN_COMP_RATIO, help="最大连通分量保留比例（默认 0.015）")
    p.add_argument("--no-shadow-clean", action="store_true", help="禁用脚底极淡灰影清理")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    out_art = Path(args.out_art)
    gif_out = Path(args.gif_out) if args.gif_out else None

    if args.raw_dir is not None:
        raw_dir = Path(args.raw_dir)
        if not raw_dir.is_dir():
            print(f"错误: 目录不存在: {raw_dir}", file=sys.stderr)
            return 2
        jobs = _discover_work_sheets(raw_dir)
        if not jobs:
            print(f"错误: 在 {raw_dir} 中未找到 work_*.png", file=sys.stderr)
            return 1
        ref_dir = Path(args.ref_dir) if args.ref_dir else (out_art / "light" / args.subdir)
        items: list[dict[str, Any]] = []
        for cid, fp in jobs:
            res = process_work_sheet(
                sheet_path=fp,
                char_id=cid,
                out_art=out_art,
                subdir=args.subdir,
                ref_stand=ref_dir / f"{cid}-stand.png",
                tol=args.tol,
                feather=args.feather,
                min_comp_ratio=args.min_component_ratio,
                clean_shadow=not args.no_shadow_clean,
                head_drop=args.head_drop,
                reg_range=args.reg_range,
                gif_out=_resolve_batch_gif_path(gif_out, cid, len(jobs)),
                gif_duration_ms=args.gif_duration,
            )
            items.append(res)
        print(json.dumps({"mode": "batch", "processed": len(items), "items": items}, ensure_ascii=False, indent=2))
        return 0

    if not args.work_sheet or args.id is None:
        print("错误: 单角色模式需要 --work-sheet 和 --id（或使用 --raw-dir 批量模式）", file=sys.stderr)
        return 2

    ref_stand = Path(args.ref_stand) if args.ref_stand else None
    report = process_work_sheet(
        sheet_path=Path(args.work_sheet),
        char_id=str(args.id),
        out_art=out_art,
        subdir=args.subdir,
        ref_stand=ref_stand,
        tol=args.tol,
        feather=args.feather,
        min_comp_ratio=args.min_component_ratio,
        clean_shadow=not args.no_shadow_clean,
        head_drop=args.head_drop,
        reg_range=args.reg_range,
        gif_out=gif_out,
        gif_duration_ms=args.gif_duration,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
