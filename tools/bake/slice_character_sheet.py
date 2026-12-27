#!/usr/bin/env python3
"""
tools/bake/slice_character_sheet.py
Herdr 现代研发室 3×2 AI 角色表智能切图、双保险透明抠图与标准化管线脚本。

仅依赖 Python 3.14 标准库与 Pillow，零 numpy/cv2/rembg 依赖。

功能:
  1. 3×2 投影曲线谷底自动切分（在 W/3, 2W/3, H/2 的 ±12% 窗口内寻找低密度缝隙）
     固定顺序:
       Row 0: stand, sit, back
       Row 1: wave,  cheer, cup
  2. 双保险透明抠图:
     - 原生透明底: 保留原始 Alpha，仅做连通分量除杂
     - 不透明纯色底: 局部外边界中位背景色 + 8-邻域 BFS Flood-Fill（绝不误抠封闭白衬衫/白鞋）
       + 脚底极淡灰影轻柔清理 + 1~2px 平滑羽化与 Color Decontamination（去白边/溢色）
       + 最大连通分量过滤（保留面积 >= 最大分量 1.5%）
  3. 统一尺度与锚点归一化到 228×368 RGBA（严格对齐 scene-data.js [-27,-76,30,16] 与 people-3d 实测锚点）
     同时输出 light 与 dark（温和夜景色彩矩阵，复用 bake_people_3d.py dark_palette_hex 公式）
  4. 从高清未缩小的 stand 主体提取头肩区域，4× 超采样抗锯齿圆角合成为 128×128 RGBA 莫兰迪头像
  5. 可选 --qa-out 生成横版 QA 质检总览拼图，stdout 输出简洁 JSON 统计报告
  6. 支持单张模式（--sheet / --id）与批量模式（--cast / --raw-dir）

用法示例:
  单张:
    python3 tools/bake/slice_character_sheet.py \
      --sheet raw/sheet_0.png --id 0 --face-bg "#F4E4C8" --qa-out qa_0.png

  批量:
    python3 tools/bake/slice_character_sheet.py \
      --cast tools/bake/cast_v2.json --raw-dir raw_sheets/ --qa-out qa_dir/
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections import deque
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_OUT_ART = REPO_ROOT / "mods" / "studio-office" / "art"
DEFAULT_OUT_FACES = REPO_ROOT / "mods" / "studio-bar" / "faces-3d"
DEFAULT_SUBDIR = "people-3d"

# 严格对齐 scene-data.js: people = [-27, -76, 30, 16] => 57×92 world px, 4× => 228×368 px
SPRITE_W = 228
SPRITE_H = 368
ORIGIN_X = 108  # (0 - (-27)) * 4
ORIGIN_Y = 304  # (0 - (-76)) * 4

# 3×2 固定姿势排布顺序
GRID_POSES: tuple[tuple[str, str, str], tuple[str, str, str]] = (
    ("stand", "sit", "back"),
    ("wave", "cheer", "cup"),
)
POSES: tuple[str, ...] = ("stand", "sit", "back", "wave", "cheer", "cup")

# 实测 24 张现有 mods/studio-office/art/light/people-3d/*.png 得到的精确底锚 y 坐标:
# stand/wave/cheer: y_feet = 308 (all 24/24), cx = 108 (feet_cx = 107.4)
# sit/back:         y_feet = 245 (all 24/24, 对应腰臀裁切线 y=-15 => (-15+76)*4=244), cx = 108
# cup:              y_feet = 357 (all 24/24, 下移 64px 留出 11px 底边距), cx = 109
TARGET_Y_FEET: dict[str, int] = {
    "stand": 308,
    "wave": 308,
    "cheer": 308,
    "sit": 245,
    "back": 245,
    "cup": 357,
}
TARGET_CX = 108

# 头像规格
FACE_SIZE = 128
DEFAULT_FACE_RADIUS = 28
DEFAULT_FACE_BG = "#E4E8EC"

# 抠图与标准化默认参数
DEFAULT_TOL = 26
DEFAULT_FEATHER = 18
DEFAULT_TARGET_HEIGHT = 260
DEFAULT_MAX_WIDTH = 206
DEFAULT_MIN_COMP_RATIO = 0.015

# 头宽比自动校准参数（防止 AI 为填满单元格把 sit/back/cup 画大一圈）
SIT_POSES: tuple[str, ...] = ("sit", "back", "cup")
HEAD_RATIO_TRIGGER = 1.05
HEAD_RATIO_MIN = 0.72
SIT_HEAD_DROP_PX = 21  # 全身坐姿回退头顶对齐时，比站姿头顶低约半个头（18~24px）

# 8-邻域偏移
NEIGHBORS_8: tuple[tuple[int, int], ...] = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0),           (1, 0),
    (-1, 1),  (0, 1),  (1, 1),
)


# ---------------------------------------------------------------------------
# 基础色彩与工具函数
# ---------------------------------------------------------------------------

def parse_hex_color(value: str) -> tuple[int, int, int]:
    """解析 #RGB 或 #RRGGBB 颜色字符串。"""
    h = value.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError(f"无效的十六进制颜色: {value!r}")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _clamp_u8(v: float) -> int:
    if v <= 0.0:
        return 0
    if v >= 255.0:
        return 255
    return round(v)


def _dark_channel_luts() -> tuple[list[int], list[int], list[int]]:
    """复用 bake_people_3d.py 的 dark_palette_hex 温和夜景矩阵，预计算 RGB LUT。"""
    lut_r = [_clamp_u8(0.84 * v + 0.022 * 255.0) for v in range(256)]
    lut_g = [_clamp_u8(0.84 * v + 0.026 * 255.0) for v in range(256)]
    lut_b = [_clamp_u8(0.92 * v + 0.036 * 255.0) for v in range(256)]
    return lut_r, lut_g, lut_b


DARK_LUT_R, DARK_LUT_G, DARK_LUT_B = _dark_channel_luts()


def apply_dark_theme(img: Image.Image) -> Image.Image:
    """对 RGBA 精灵应用温和夜景色彩矩阵，保留原 Alpha，透明像素 RGB 清零。"""
    rgba = img.convert("RGBA")
    r, g, b, a = rgba.split()
    r = r.point(DARK_LUT_R)
    g = g.point(DARK_LUT_G)
    b = b.point(DARK_LUT_B)
    dark = Image.merge("RGBA", (r, g, b, a))
    # 透明像素 RGB 清零，避免压缩脏色且缩小体积
    zero_rgb = Image.new("RGBA", dark.size, (0, 0, 0, 0))
    mask = a.point(lambda v: 255 if v > 0 else 0)
    zero_rgb.paste(dark, (0, 0), mask)
    # paste(..., mask) 会混合 alpha，这里直接放回原精确 alpha 通道
    zero_rgb.putalpha(a)
    return zero_rgb


def _border_pixels_rgba(buf: bytes, w: int, h: int, thickness: int = 2) -> list[tuple[int, int, int, int]]:
    """提取图像四条外边界 thickness 像素厚度的 RGBA 值。"""
    out: list[tuple[int, int, int, int]] = []
    t = max(1, min(thickness, w // 4, h // 4))
    stride = w * 4
    # 上下边
    for y in list(range(t)) + list(range(h - t, h)):
        row_off = y * stride
        for x in range(w):
            i = row_off + x * 4
            out.append((buf[i], buf[i + 1], buf[i + 2], buf[i + 3]))
    # 左右边（去掉已采样的角）
    for y in range(t, h - t):
        row_off = y * stride
        for x in list(range(t)) + list(range(w - t, w)):
            i = row_off + x * 4
            out.append((buf[i], buf[i + 1], buf[i + 2], buf[i + 3]))
    return out


def _corner_mean_alpha(buf: bytes, w: int, h: int) -> float:
    """计算四角采样区域的平均 Alpha。"""
    cs = max(4, min(16, w // 20, h // 20))
    stride = w * 4
    total = 0
    count = 0
    boxes = (
        (0, 0, cs, cs),
        (w - cs, 0, w, cs),
        (0, h - cs, cs, h),
        (w - cs, h - cs, w, h),
    )
    for x0, y0, x1, y1 in boxes:
        for y in range(y0, y1):
            row_off = y * stride
            for x in range(x0, x1):
                total += buf[row_off + x * 4 + 3]
                count += 1
    return total / max(1, count)


def _median_rgb(pixels: list[tuple[int, int, int, int]]) -> tuple[int, int, int]:
    """对 RGBA 列表计算 RGB 各通道中位数。"""
    if not pixels:
        return (255, 255, 255)
    rs = sorted(p[0] for p in pixels)
    gs = sorted(p[1] for p in pixels)
    bs = sorted(p[2] for p in pixels)
    mid = len(pixels) // 2
    return (rs[mid], gs[mid], bs[mid])


def _color_dist_sq(r: int, g: int, b: int, br: int, bg: int, bb: int) -> int:
    dr = r - br
    dg = g - bg
    db = b - bb
    return dr * dr + dg * dg + db * db


def detect_background_mode(img: Image.Image) -> tuple[bool, tuple[int, int, int]]:
    """
    判定角色表是否为原生透明背景。
    返回 (is_transparent, global_bg_rgb)。
    """
    rgba = img.convert("RGBA")
    w, h = rgba.size
    buf = rgba.tobytes()
    border = _border_pixels_rgba(buf, w, h, thickness=2)
    corner_alpha = _corner_mean_alpha(buf, w, h)
    border_alpha = sum(p[3] for p in border) / max(1, len(border))
    if corner_alpha < 12.0 and border_alpha < 12.0:
        return True, (0, 0, 0)
    return False, _median_rgb(border)


# ---------------------------------------------------------------------------
# 1. 3×2 投影曲线谷底切分
# ---------------------------------------------------------------------------

def _smooth_1d(values: list[float], radius: int = 3) -> list[float]:
    n = len(values)
    if n == 0 or radius <= 0:
        return values[:]
    prefix = [0.0] * (n + 1)
    for i, v in enumerate(values):
        prefix[i + 1] = prefix[i] + v
    out = [0.0] * n
    for i in range(n):
        lo = max(0, i - radius)
        hi = min(n, i + radius + 1)
        out[i] = (prefix[hi] - prefix[lo]) / (hi - lo)
    return out


def _find_valley_split(profile: list[float], nominal: int, half_window: int) -> int:
    """
    在 [nominal - half_window, nominal + half_window] 窗口内寻找最低密度谷底切线。
    若存在宽纯白/纯透明空白带，取最长低谷段（<= min_val + 0.002）的中点；
    等长时优先选最靠近 nominal 的低谷段中点。
    """
    n = len(profile)
    lo = max(1, nominal - half_window)
    hi = min(n - 2, nominal + half_window)
    if lo >= hi:
        return max(1, min(n - 1, nominal))

    min_val = min(profile[lo : hi + 1])
    thresh = min_val + 0.002

    best_mid = nominal
    best_len = -1
    best_dist = n + 1

    i = lo
    while i <= hi:
        if profile[i] <= thresh:
            start = i
            while i <= hi and profile[i] <= thresh:
                i += 1
            end = i - 1
            seg_len = end - start + 1
            mid = (start + end) // 2
            dist = abs(mid - nominal)
            if seg_len > best_len or (seg_len == best_len and dist < best_dist):
                best_len = seg_len
                best_dist = dist
                best_mid = mid
        else:
            i += 1

    return best_mid


def compute_grid_splits(
    img: Image.Image,
    is_transparent: bool,
    global_bg_rgb: tuple[int, int, int],
    window_ratio: float = 0.12,
    proj_tol: int = 22,
) -> tuple[list[int], list[int]]:
    """
    计算 3×2 网格的水平与垂直谷底切分坐标。
    返回 (x_splits=[0, x1, x2, W], y_splits=[0, y1, H])。
    """
    rgba = img.convert("RGBA")
    w, h = rgba.size
    buf = rgba.tobytes()
    stride = w * 4
    tol_sq = proj_tol * proj_tol
    br, bg, bb = global_bg_rgb

    # 大图采样步长设为 2 兼顾速度与精度（1536×1024 下足够精确）
    step = 2 if max(w, h) >= 900 else 1

    col_fg = [0] * w
    row_fg = [0] * h
    col_cnt = 0
    row_cnt = (w + step - 1) // step

    for y in range(0, h, step):
        row_off = y * stride
        col_cnt += 1
        r_hits = 0
        for x in range(0, w, step):
            i = row_off + x * 4
            if is_transparent:
                is_fg = buf[i + 3] > 20
            else:
                is_fg = (
                    buf[i + 3] > 20
                    and _color_dist_sq(buf[i], buf[i + 1], buf[i + 2], br, bg, bb) > tol_sq
                )
            if is_fg:
                r_hits += 1
                col_fg[x] += 1
        row_fg[y] = r_hits

    if step > 1:
        # 用相邻采样列插值填充未采样索引，避免锯齿干扰平滑曲线
        for x in range(1, w, step):
            prev_x = x - 1
            next_x = x + 1 if x + 1 < w else prev_x
            col_fg[x] = (col_fg[prev_x] + col_fg[next_x]) // 2
        for y in range(1, h, step):
            prev_y = y - 1
            next_y = y + 1 if y + 1 < h else prev_y
            row_fg[y] = (row_fg[prev_y] + row_fg[next_y]) // 2

    col_prof = _smooth_1d([c / max(1, col_cnt) for c in col_fg], radius=3)
    row_prof = _smooth_1d([r / max(1, row_cnt) for r in row_fg], radius=3)

    x1 = _find_valley_split(col_prof, round(w / 3.0), round(w * window_ratio))
    x2 = _find_valley_split(col_prof, round(2.0 * w / 3.0), round(w * window_ratio))
    # 确保 x1 < x2 留出合理最小列宽
    min_cell_w = max(8, w // 12)
    if x2 - x1 < min_cell_w:
        x1 = round(w / 3.0)
        x2 = round(2.0 * w / 3.0)

    y1 = _find_valley_split(row_prof, round(h / 2.0), round(h * window_ratio))
    min_cell_h = max(8, h // 8)
    if y1 < min_cell_h or h - y1 < min_cell_h:
        y1 = round(h / 2.0)

    return [0, x1, x2, w], [0, y1, h]


# ---------------------------------------------------------------------------
# 2. 双保险高精度透明抠图
# ---------------------------------------------------------------------------

def _filter_connected_components(
    alpha_buf: bytearray,
    w: int,
    h: int,
    min_ratio: float = DEFAULT_MIN_COMP_RATIO,
    alpha_thresh: int = 16,
    min_abs_px: int = 12,
) -> tuple[int, int]:
    """
    8-邻域连通分量过滤：保留面积 >= max(min_abs_px, max_area * min_ratio) 的组件。
    返回 (kept_components, removed_pixels)。
    """
    n = w * h
    labels = [-1] * n
    comp_sizes: list[int] = []
    cid = 0

    for idx in range(n):
        if labels[idx] != -1 or alpha_buf[idx] <= alpha_thresh:
            continue
        size = 0
        stack = [idx]
        labels[idx] = cid
        while stack:
            cur = stack.pop()
            size += 1
            cy, cx = divmod(cur, w)
            y0 = cy - 1 if cy > 0 else 0
            y1 = cy + 1 if cy + 1 < h else h - 1
            x0 = cx - 1 if cx > 0 else 0
            x1 = cx + 1 if cx + 1 < w else w - 1
            for ny in range(y0, y1 + 1):
                roff = ny * w
                for nx in range(x0, x1 + 1):
                    nidx = roff + nx
                    if labels[nidx] == -1 and alpha_buf[nidx] > alpha_thresh:
                        labels[nidx] = cid
                        stack.append(nidx)
        comp_sizes.append(size)
        cid += 1

    if not comp_sizes:
        return 0, 0

    max_area = max(comp_sizes)
    min_keep = max(min_abs_px, int(math.ceil(max_area * min_ratio)))
    keep = [s >= min_keep for s in comp_sizes]

    removed_px = 0
    for idx in range(n):
        lbl = labels[idx]
        if lbl != -1 and not keep[lbl]:
            if alpha_buf[idx] > 0:
                removed_px += 1
            alpha_buf[idx] = 0
        elif lbl == -1 and 0 < alpha_buf[idx] <= alpha_thresh:
            # 清理极淡游离噪点像素
            removed_px += 1
            alpha_buf[idx] = 0

    kept_count = sum(1 for k in keep if k)
    return kept_count, removed_px


def _clean_foot_shadow(
    raw: bytes,
    ext_bg: bytearray,
    w: int,
    h: int,
    bg_rgb: tuple[int, int, int],
) -> int:
    """
    仅在人物脚底最下方区域，清理与外部背景连通的低饱和极淡中性灰影拖尾。
    避免死板灰块压在场景自身阴影上，同时保护深色鞋子与纯白鞋底。
    返回被清理的阴影像素数量。
    """
    br, bg, bb = bg_rgb
    bg_lum = 0.299 * br + 0.587 * bg + 0.114 * bb

    # 仅在背景偏亮（常见白底/浅灰底）时执行淡灰影清理
    if bg_lum < 170.0:
        return 0

    # 先找当前前景大致垂直范围 [fg_y0, fg_y1]
    fg_y0 = h
    fg_y1 = -1
    for y in range(h):
        roff = y * w
        found = False
        for x in range(w):
            if ext_bg[roff + x] == 0:
                found = True
                break
        if found:
            if y < fg_y0:
                fg_y0 = y
            fg_y1 = y
    if fg_y1 <= fg_y0:
        return 0

    foot_start_y = fg_y0 + int((fg_y1 - fg_y0) * 0.86)
    min_lum = max(125.0, bg_lum - 74.0)
    max_lum = bg_lum - 5.0
    max_dist_sq = 110 * 110
    max_sat = 16

    def _is_faint_shadow(idx: int) -> bool:
        p = idx * 4
        r = raw[p]
        g = raw[p + 1]
        b = raw[p + 2]
        sat = max(r, g, b) - min(r, g, b)
        if sat > max_sat:
            return False
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        if lum < min_lum or lum > max_lum:
            return False
        if _color_dist_sq(r, g, b, br, bg, bb) > max_dist_sq:
            return False
        return True

    q: deque[int] = deque()
    for y in range(foot_start_y, h):
        roff = y * w
        for x in range(w):
            idx = roff + x
            if ext_bg[idx] != 0:
                continue
            if not _is_faint_shadow(idx):
                continue
            # 检查是否邻接外部背景
            touches_bg = False
            for dx, dy in NEIGHBORS_8:
                nx = x + dx
                ny = y + dy
                if 0 <= nx < w and 0 <= ny < h and ext_bg[ny * w + nx] == 1:
                    touches_bg = True
                    break
            if touches_bg:
                ext_bg[idx] = 2  # 暂标记为待清理淡灰影
                q.append(idx)

    cleaned = 0
    while q:
        cur = q.popleft()
        cleaned += 1
        cy, cx = divmod(cur, w)
        for dx, dy in NEIGHBORS_8:
            nx = cx + dx
            ny = cy + dy
            if nx < 0 or nx >= w or ny < foot_start_y or ny >= h:
                continue
            nidx = ny * w + nx
            if ext_bg[nidx] == 0 and _is_faint_shadow(nidx):
                ext_bg[nidx] = 2
                q.append(nidx)

    # 将标记为 2 的淡灰影并入外部背景 1
    if cleaned > 0:
        for i in range(foot_start_y * w, w * h):
            if ext_bg[i] == 2:
                ext_bg[i] = 1
    return cleaned


def _tight_bbox_from_alpha(alpha_buf: bytearray, w: int, h: int, thresh: int = 8) -> tuple[int, int, int, int] | None:
    x0, y0, x1, y1 = w, h, -1, -1
    for y in range(h):
        roff = y * w
        for x in range(w):
            if alpha_buf[roff + x] > thresh:
                if x < x0:
                    x0 = x
                if x > x1:
                    x1 = x
                if y < y0:
                    y0 = y
                if y > y1:
                    y1 = y
    if x1 < x0 or y1 < y0:
        return None
    return (x0, y0, x1 + 1, y1 + 1)


def _smoothstep(t: float) -> float:
    if t <= 0.0:
        return 0.0
    if t >= 1.0:
        return 1.0
    return t * t * (3.0 - 2.0 * t)


def matte_cell(
    cell_img: Image.Image,
    is_transparent: bool,
    global_bg_rgb: tuple[int, int, int],
    tol: int = DEFAULT_TOL,
    feather: int = DEFAULT_FEATHER,
    min_comp_ratio: float = DEFAULT_MIN_COMP_RATIO,
    clean_shadow: bool = True,
) -> tuple[Image.Image, dict[str, Any]]:
    """
    对单个姿势单元格执行双保险抠图并裁剪到主体 tight bbox。
    返回 (cropped_rgba, meta)。
    """
    rgba = cell_img.convert("RGBA")
    w, h = rgba.size
    raw = rgba.tobytes()
    n = w * h

    out_rgba = bytearray(raw)
    alpha_buf = bytearray(n)
    for i in range(n):
        alpha_buf[i] = raw[i * 4 + 3]

    meta: dict[str, Any] = {
        "cell_size": [w, h],
        "mode": "transparent" if is_transparent else "opaque",
        "bg_rgb": list(global_bg_rgb),
        "shadow_cleaned_px": 0,
        "removed_noise_px": 0,
        "kept_components": 0,
    }

    if is_transparent:
        # 原生透明底：保留原始 Alpha，仅做连通分量除杂
        kept, removed = _filter_connected_components(
            alpha_buf, w, h, min_ratio=min_comp_ratio, alpha_thresh=16
        )
        meta["kept_components"] = kept
        meta["removed_noise_px"] = removed
    else:
        # 采样局部四条外边界像素中位色作为 local bg_rgb
        border = _border_pixels_rgba(raw, w, h, thickness=2)
        local_bg = _median_rgb(border)
        # 若局部边界颜色一致性极差且与全局差太大，则回退全局背景色
        if border:
            bg_diff_sq = _color_dist_sq(
                local_bg[0], local_bg[1], local_bg[2],
                global_bg_rgb[0], global_bg_rgb[1], global_bg_rgb[2],
            )
            if bg_diff_sq > 45 * 45:
                in_tol = sum(
                    1 for p in border
                    if _color_dist_sq(p[0], p[1], p[2], local_bg[0], local_bg[1], local_bg[2]) <= tol * tol
                )
                if in_tol < len(border) * 0.45:
                    local_bg = global_bg_rgb

        meta["bg_rgb"] = list(local_bg)
        br, bg, bb = local_bg
        tol_sq = tol * tol
        feather_max = max(tol + 1, tol + feather)
        feather_span = float(feather_max - tol)

        # 8-邻域 BFS Flood-Fill，从四条外边界所有接近 bg_rgb 的像素出发
        ext_bg = bytearray(n)
        q: deque[int] = deque()

        def _try_seed(x: int, y: int) -> None:
            idx = y * w + x
            if ext_bg[idx]:
                return
            p = idx * 4
            if raw[p + 3] <= 12 or _color_dist_sq(raw[p], raw[p + 1], raw[p + 2], br, bg, bb) <= tol_sq:
                ext_bg[idx] = 1
                q.append(idx)

        for x in range(w):
            _try_seed(x, 0)
            _try_seed(x, h - 1)
        for y in range(1, h - 1):
            _try_seed(0, y)
            _try_seed(w - 1, y)

        while q:
            cur = q.popleft()
            cy, cx = divmod(cur, w)
            y0 = cy - 1 if cy > 0 else 0
            y1 = cy + 1 if cy + 1 < h else h - 1
            x0 = cx - 1 if cx > 0 else 0
            x1 = cx + 1 if cx + 1 < w else w - 1
            for ny in range(y0, y1 + 1):
                roff = ny * w
                for nx in range(x0, x1 + 1):
                    nidx = roff + nx
                    if ext_bg[nidx]:
                        continue
                    p = nidx * 4
                    if raw[p + 3] <= 12 or _color_dist_sq(raw[p], raw[p + 1], raw[p + 2], br, bg, bb) <= tol_sq:
                        ext_bg[nidx] = 1
                        q.append(nidx)

        # 脚底极淡灰影清理（仅限底部区域、与外背景连通、低饱和淡灰）
        if clean_shadow:
            cleaned_shadow = _clean_foot_shadow(raw, ext_bg, w, h, local_bg)
            meta["shadow_cleaned_px"] = cleaned_shadow
            # 淡灰影移除后可能释放原本被阴影封口的两腿间外部白底洞，补做一次局部 8-邻域 Flood-Fill
            if cleaned_shadow > 0:
                refill_q: deque[int] = deque()
                scan_y0 = max(0, int(h * 0.60))
                for y in range(scan_y0, h):
                    roff = y * w
                    for x in range(w):
                        idx = roff + x
                        if ext_bg[idx] != 0:
                            continue
                        p = idx * 4
                        if raw[p + 3] > 12 and _color_dist_sq(raw[p], raw[p + 1], raw[p + 2], br, bg, bb) > tol_sq:
                            continue
                        # 仅从已紧贴外部背景的新开口处启动补漏
                        y0_ = y - 1 if y > 0 else 0
                        y1_ = y + 1 if y + 1 < h else h - 1
                        x0_ = x - 1 if x > 0 else 0
                        x1_ = x + 1 if x + 1 < w else w - 1
                        touches = False
                        for ny in range(y0_, y1_ + 1):
                            nroff = ny * w
                            for nx in range(x0_, x1_ + 1):
                                if ext_bg[nroff + nx] == 1:
                                    touches = True
                                    break
                            if touches:
                                break
                        if touches:
                            ext_bg[idx] = 1
                            refill_q.append(idx)
                while refill_q:
                    cur = refill_q.popleft()
                    cy, cx = divmod(cur, w)
                    y0_ = cy - 1 if cy > 0 else 0
                    y1_ = cy + 1 if cy + 1 < h else h - 1
                    x0_ = cx - 1 if cx > 0 else 0
                    x1_ = cx + 1 if cx + 1 < w else w - 1
                    for ny in range(y0_, y1_ + 1):
                        nroff = ny * w
                        for nx in range(x0_, x1_ + 1):
                            nidx = nroff + nx
                            if ext_bg[nidx]:
                                continue
                            p = nidx * 4
                            if raw[p + 3] <= 12 or _color_dist_sq(raw[p], raw[p + 1], raw[p + 2], br, bg, bb) <= tol_sq:
                                ext_bg[nidx] = 1
                                refill_q.append(nidx)

        # 先按外部背景置 0，内部封闭像素保留原始 Alpha（绝不误抠白衬衫/眼白/白鞋）
        for i in range(n):
            if ext_bg[i] == 1:
                alpha_buf[i] = 0

        # 查找紧贴外部背景的第 1 层与第 2 层边缘像素
        ring1: list[int] = []
        ring_map = bytearray(n)
        for y in range(h):
            roff = y * w
            y0 = y - 1 if y > 0 else 0
            y1 = y + 1 if y + 1 < h else h - 1
            for x in range(w):
                idx = roff + x
                if ext_bg[idx] != 0:
                    continue
                x0 = x - 1 if x > 0 else 0
                x1 = x + 1 if x + 1 < w else w - 1
                adj = False
                for ny in range(y0, y1 + 1):
                    nroff = ny * w
                    for nx in range(x0, x1 + 1):
                        if ext_bg[nroff + nx] == 1:
                            adj = True
                            break
                    if adj:
                        break
                if adj:
                    ring_map[idx] = 1
                    ring1.append(idx)

        ring2: list[int] = []
        if feather > 0:
            for idx in ring1:
                cy, cx = divmod(idx, w)
                for dx, dy in NEIGHBORS_8:
                    nx = cx + dx
                    ny = cy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        nidx = ny * w + nx
                        if ext_bg[nidx] == 0 and ring_map[nidx] == 0:
                            ring_map[nidx] = 2
                            ring2.append(nidx)

        # 平滑 Alpha 羽化 + Color Decontamination（边缘去白边/溢色）
        if feather > 0:
            for ring_id, indices in ((1, ring1), (2, ring2)):
                for idx in indices:
                    p = idx * 4
                    r = raw[p]
                    g = raw[p + 1]
                    b = raw[p + 2]
                    orig_a = alpha_buf[idx]
                    if orig_a == 0:
                        continue
                    dist = math.sqrt(_color_dist_sq(r, g, b, br, bg, bb))
                    # 第 2 层只轻度柔化极靠近背景色的抗锯齿像素，防止侵入白色衣物内部
                    if ring_id == 2 and dist >= tol + feather_span * 0.72:
                        continue
                    if dist < feather_max:
                        t = (dist - tol) / feather_span
                        new_a = round(_smoothstep(t) * orig_a)
                        alpha_buf[idx] = max(0, min(255, new_a))
                        if 0 < new_a < 255:
                            a_raw = new_a / 255.0
                            a_f = max(a_raw, 0.22)
                            inv_a = 1.0 - a_raw
                            dr = _clamp_u8((r - inv_a * br) / a_f)
                            dg = _clamp_u8((g - inv_a * bg) / a_f)
                            db = _clamp_u8((b - inv_a * bb) / a_f)
                            # 若反推前景仍显著发白/贴近背景，向相邻内部不透明前景拉回以彻底消除白边
                            de_dist = math.sqrt(_color_dist_sq(dr, dg, db, br, bg, bb))
                            if de_dist < 110.0:
                                cy, cx = divmod(idx, w)
                                in_r, in_g, in_b, cnt = 0, 0, 0, 0
                                for dx, dy in NEIGHBORS_8:
                                    nx, ny = cx + dx, cy + dy
                                    if 0 <= nx < w and 0 <= ny < h:
                                        nidx = ny * w + nx
                                        if ext_bg[nidx] == 0 and ring_map[nidx] == 0 and alpha_buf[nidx] >= 230:
                                            np_ = nidx * 4
                                            in_r += raw[np_]
                                            in_g += raw[np_ + 1]
                                            in_b += raw[np_ + 2]
                                            cnt += 1
                                if cnt == 0:
                                    for dx, dy in NEIGHBORS_8:
                                        nx, ny = cx + dx, cy + dy
                                        if 0 <= nx < w and 0 <= ny < h:
                                            nidx = ny * w + nx
                                            if ext_bg[nidx] == 0 and ring_map[nidx] != 1 and alpha_buf[nidx] >= 230:
                                                np_ = nidx * 4
                                                in_r += raw[np_]
                                                in_g += raw[np_ + 1]
                                                in_b += raw[np_ + 2]
                                                cnt += 1
                                if cnt > 0:
                                    ir, ig, ib = in_r / cnt, in_g / cnt, in_b / cnt
                                    in_dist = math.sqrt(_color_dist_sq(round(ir), round(ig), round(ib), br, bg, bb))
                                    if in_dist > de_dist + 18.0:
                                        pull = min(0.75, 0.35 + (1.0 - a_raw) * 0.45)
                                        dr = _clamp_u8(dr * (1.0 - pull) + ir * pull)
                                        dg = _clamp_u8(dg * (1.0 - pull) + ig * pull)
                                        db = _clamp_u8(db * (1.0 - pull) + ib * pull)
                            out_rgba[p] = dr
                            out_rgba[p + 1] = dg
                            out_rgba[p + 2] = db

            # 对 ring 1 中仍然完全不透明但色相明显偏浅白溢色的边界像素，做轻微去白边混合
            spill_max = tol + feather_span * 1.45
            for idx in ring1:
                a_val = alpha_buf[idx]
                if a_val < 200:
                    continue
                p = idx * 4
                r, g, b = out_rgba[p], out_rgba[p + 1], out_rgba[p + 2]
                dist = math.sqrt(_color_dist_sq(r, g, b, br, bg, bb))
                if dist < spill_max:
                    cy, cx = divmod(idx, w)
                    in_r, in_g, in_b, cnt = 0, 0, 0, 0
                    for dx, dy in NEIGHBORS_8:
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h:
                            nidx = ny * w + nx
                            if ext_bg[nidx] == 0 and ring_map[nidx] != 1 and alpha_buf[nidx] >= 230:
                                np_ = nidx * 4
                                in_r += raw[np_]
                                in_g += raw[np_ + 1]
                                in_b += raw[np_ + 2]
                                cnt += 1
                    if cnt > 0:
                        ir, ig, ib = in_r / cnt, in_g / cnt, in_b / cnt
                        # 仅当内部相邻色比当前边像素更远离背景（避免污染本来就纯白的边缘）
                        in_dist = math.sqrt(_color_dist_sq(round(ir), round(ig), round(ib), br, bg, bb))
                        if in_dist > dist + 14.0:
                            mix = 0.45 * (1.0 - max(0.0, dist - tol) / max(1.0, spill_max - tol))
                            mix = max(0.0, min(0.45, mix))
                            out_rgba[p] = _clamp_u8(r * (1.0 - mix) + ir * mix)
                            out_rgba[p + 1] = _clamp_u8(g * (1.0 - mix) + ig * mix)
                            out_rgba[p + 2] = _clamp_u8(b * (1.0 - mix) + ib * mix)

        # 最大连通分量过滤（清除角落噪点/文字碎块）
        kept, removed = _filter_connected_components(
            alpha_buf, w, h, min_ratio=min_comp_ratio, alpha_thresh=16
        )
        meta["kept_components"] = kept
        meta["removed_noise_px"] = removed

    # 回写 Alpha 通道；全透明像素 RGB 归零
    for i in range(n):
        a = alpha_buf[i]
        p = i * 4
        out_rgba[p + 3] = a
        if a == 0:
            out_rgba[p] = 0
            out_rgba[p + 1] = 0
            out_rgba[p + 2] = 0

    bbox = _tight_bbox_from_alpha(alpha_buf, w, h, thresh=8)
    if bbox is None:
        raise ValueError("单元格抠图后为空，未检测到有效人物前景")

    full_img = Image.frombytes("RGBA", (w, h), bytes(out_rgba))
    cropped = full_img.crop(bbox)
    meta["raw_bbox_in_cell"] = list(bbox)
    meta["cropped_size"] = list(cropped.size)
    return cropped, meta


# ---------------------------------------------------------------------------
# 3. 统一尺度 + 精准锚点归一化到 228×368 RGBA
# ---------------------------------------------------------------------------

def _weighted_x_center(img: Image.Image, y0_frac: float, y1_frac: float, alpha_thresh: int = 96) -> float:
    """计算主体垂直区间 [y0_frac, y1_frac] 内的非透明像素水平质心。"""
    w, h = img.size
    raw = img.tobytes()
    y0 = max(0, min(h - 1, int(math.floor(h * y0_frac))))
    y1 = max(y0 + 1, min(h, int(math.ceil(h * y1_frac))))
    stride = w * 4
    wsum = 0.0
    xsum = 0.0
    for y in range(y0, y1):
        roff = y * stride
        for x in range(w):
            a = raw[roff + x * 4 + 3]
            if a > alpha_thresh:
                wsum += a
                xsum += a * (x + 0.5)
    if wsum > 0.0:
        return xsum / wsum
    return w / 2.0


def _estimate_head_width(
    img: Image.Image,
    y0_frac: float,
    y1_frac: float,
    alpha_thresh: int = 96,
    percentile: float = 0.85,
) -> float:
    """
    计算主体顶部区间 [y0_frac, y1_frac] 每行非透明像素跨度 w(y) 的指定百分位（默认 P85），
    用于估算头宽并排除极少数漂浮杂点或局部凸起手臂。
    """
    w, h = img.size
    raw = img.tobytes()
    y0 = max(0, min(h - 1, int(math.floor(h * y0_frac))))
    y1 = max(y0 + 1, min(h, int(math.ceil(h * y1_frac))))
    stride = w * 4
    spans: list[int] = []
    for y in range(y0, y1):
        roff = y * stride
        x_min = w
        x_max = -1
        count = 0
        for x in range(w):
            if raw[roff + x * 4 + 3] > alpha_thresh:
                if x < x_min:
                    x_min = x
                if x > x_max:
                    x_max = x
                count += 1
        if count >= 3 and x_max >= x_min:
            spans.append(x_max - x_min + 1)
    if not spans:
        return 0.0
    spans.sort()
    pos = percentile * (len(spans) - 1)
    lo = int(math.floor(pos))
    hi = min(len(spans) - 1, lo + 1)
    frac = pos - lo
    return spans[lo] * (1.0 - frac) + spans[hi] * frac


def _compute_alpha_metrics(img: Image.Image, thresh: int = 8) -> tuple[list[int] | None, float, int | None]:
    """返回 (bbox, coverage, y_feet)。"""
    w, h = img.size
    alpha = img.getchannel("A")
    raw_a = alpha.tobytes()
    nonzero = sum(1 for v in raw_a if v > thresh)
    cov = nonzero / max(1, w * h)
    bbox = alpha.point(lambda v: 255 if v > thresh else 0).getbbox()
    if bbox is None:
        return None, cov, None
    return list(bbox), round(cov, 4), bbox[3]


def normalize_poses(
    cropped_map: dict[str, Image.Image],
    target_height: int = DEFAULT_TARGET_HEIGHT,
    max_width: int = DEFAULT_MAX_WIDTH,
) -> tuple[dict[str, Image.Image], dict[str, Image.Image], dict[str, Any]]:
    """
    计算站姿统一缩放比例 base_scale，并对坐姿（sit/back/cup）按头宽比自动校准 pose_scale，
    精准归一化到 228×368 RGBA。
    返回 (light_sprites, dark_sprites, stats)。
    """
    stand_w, stand_h = cropped_map["stand"].size
    base_scale = float(target_height) / max(1, stand_h)
    scale_reason = "stand_target_height"

    # 先测量头宽，计算坐姿独立校准系数 head_ratio（避免未缩小的 sit/cup 先误压小 base_scale）
    head_w_stand = _estimate_head_width(cropped_map["stand"], 0.0, 0.30)
    head_w_raw: dict[str, float] = {"stand": head_w_stand}
    head_ratios: dict[str, float] = {}
    for pose in POSES:
        if pose in SIT_POSES:
            hw = _estimate_head_width(cropped_map[pose], 0.0, 0.38)
            head_w_raw[pose] = hw
            if head_w_stand > 12.0 and hw > head_w_stand * HEAD_RATIO_TRIGGER:
                ratio = max(HEAD_RATIO_MIN, min(1.0, head_w_stand / hw))
            else:
                ratio = 1.0
            head_ratios[pose] = ratio
        else:
            if pose != "stand":
                head_w_raw[pose] = _estimate_head_width(cropped_map[pose], 0.0, 0.30)
            head_ratios[pose] = 1.0

    # stand 宽度上限约束
    if stand_w * base_scale > max_width:
        base_scale = float(max_width) / stand_w
        scale_reason = "stand_max_width"

    # 画布容身护栏：确保站立/举手/坐姿（按各自 head_ratio 后）不截头、不截手
    canvas_safe_w = max(max_width, SPRITE_W - 10)
    for pose in POSES:
        bw, bh = cropped_map[pose].size
        hr = head_ratios[pose]
        eff_scale = base_scale * hr
        if bw * eff_scale > canvas_safe_w:
            base_scale = float(canvas_safe_w) / max(1e-6, bw * hr)
            scale_reason = f"{pose}_canvas_width_guard"
        if pose in ("stand", "wave", "cheer"):
            max_h = TARGET_Y_FEET[pose] - 6  # 顶部留 >= 6px 安全边距
            if bh * eff_scale > max_h:
                base_scale = float(max_h) / max(1e-6, bh * hr)
                scale_reason = f"{pose}_canvas_top_guard"
        elif pose == "cup":
            max_h = TARGET_Y_FEET["cup"] - 12
            if bh * eff_scale > max_h:
                base_scale = float(max_h) / max(1e-6, bh * hr)
                scale_reason = "cup_canvas_top_guard"

    stand_sh = max(1, round(stand_h * base_scale))
    stand_top_y = TARGET_Y_FEET["stand"] - stand_sh

    light_sprites: dict[str, Image.Image] = {}
    dark_sprites: dict[str, Image.Image] = {}
    pose_stats: dict[str, Any] = {}
    global_warnings: list[str] = []

    if stand_sh < 210 or stand_sh > 294:
        global_warnings.append(f"stand_height_out_of_expected_range:{stand_sh}")

    for pose in POSES:
        src = cropped_map[pose]
        bw, bh = src.size
        hr = head_ratios[pose]
        pose_scale = base_scale * hr
        sw = max(1, round(bw * pose_scale))
        sh = max(1, round(bh * pose_scale))
        resized = src.resize((sw, sh), Image.Resampling.LANCZOS)

        # 水平锚点：站姿/挥手/欢呼按脚底带中心，避免举手拽偏人物中心；坐姿/背影/端杯按躯干带中心
        if pose in ("stand", "wave", "cheer"):
            anchor_x = _weighted_x_center(resized, 0.86, 1.0)
            if sw >= 10 and (anchor_x < sw * 0.08 or anchor_x > sw * 0.92):
                anchor_x = _weighted_x_center(resized, 0.35, 0.65)
        else:
            anchor_x = _weighted_x_center(resized, 0.30, 0.70)

        px = round(TARGET_CX - anchor_x)
        warnings: list[str] = []

        if pose in ("sit", "back"):
            if sh <= TARGET_Y_FEET[pose] - 10:
                py = TARGET_Y_FEET[pose] - sh
                anchor_mode = f"hip_{TARGET_Y_FEET[pose]}"
            else:
                # 保留腿脚的 sit/back 若硬对齐 y=245 会截头，改为比站姿头顶低约半个头（21px）
                py = stand_top_y + SIT_HEAD_DROP_PX
                anchor_mode = f"head_drop_{SIT_HEAD_DROP_PX}"
                warnings.append("sit_back_tall_fallback_head_drop")
        else:
            py = TARGET_Y_FEET[pose] - sh
            anchor_mode = f"feet_{TARGET_Y_FEET[pose]}"

        # 画布安全钳制
        clamped_x = max(0, min(SPRITE_W - sw, px))
        clamped_y = max(0, min(SPRITE_H - sh, py))
        if clamped_x != px:
            warnings.append(f"x_clamped:{px}->{clamped_x}")
            px = clamped_x
        if clamped_y != py:
            warnings.append(f"y_clamped:{py}->{clamped_y}")
            py = clamped_y

        canvas = Image.new("RGBA", (SPRITE_W, SPRITE_H), (0, 0, 0, 0))
        canvas.paste(resized, (px, py))
        dark_canvas = apply_dark_theme(canvas)

        bbox, cov, y_feet = _compute_alpha_metrics(canvas)
        if cov < 0.05:
            warnings.append(f"low_coverage:{cov}")
        elif cov > 0.72:
            warnings.append(f"high_coverage:{cov}")

        light_sprites[pose] = canvas
        dark_sprites[pose] = dark_canvas
        pose_stats[pose] = {
            "cropped_size": [bw, bh],
            "scaled_size": [sw, sh],
            "pose_scale": round(pose_scale, 5),
            "head_w_raw": round(head_w_raw[pose], 1),
            "head_w_ratio": round(hr, 4),
            "anchor_mode": anchor_mode,
            "bbox": bbox,
            "y_feet": y_feet,
            "coverage": cov,
            "warnings": warnings,
        }
        if warnings:
            global_warnings.extend(f"{pose}:{w}" for w in warnings)

    stats = {
        "scale": round(base_scale, 5),
        "scale_reason": scale_reason,
        "head_w_stand": round(head_w_stand, 1),
        "target_cx": TARGET_CX,
        "target_y_feet": TARGET_Y_FEET,
        "poses": pose_stats,
        "warnings": global_warnings,
    }
    return light_sprites, dark_sprites, stats


# ---------------------------------------------------------------------------
# 4. 同人同脸 128×128 莫兰迪圆角胸像头像
# ---------------------------------------------------------------------------

def build_face_avatar(
    stand_cropped: Image.Image,
    face_bg_hex: str = DEFAULT_FACE_BG,
    size: int = FACE_SIZE,
    radius: int = DEFAULT_FACE_RADIUS,
) -> Image.Image:
    """
    直接从高清未缩小的 stand 主体提取头部与双肩（顶部 0%~52% + 顶部 9% 空气留白），
    居中裁切正方形并 LANCZOS 缩放到 128×128，合成在 4× 超采样抗锯齿莫兰迪圆角底卡上。
    """
    bw, bh = stand_cropped.size
    crop_h = max(1, round(bh * 0.52))
    pad_top = round(crop_h * 0.09)
    side = max(1, crop_h + pad_top)

    # 按头部区域（顶部 32%）的质心 x 居中，防止持物或头发微偏
    head_cx = _weighted_x_center(stand_cropped, 0.02, 0.34)
    src_x0 = round(head_cx - side / 2.0)
    src_y0 = -pad_top

    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    # 计算原图与目标正方形的交集矩形，安全粘贴（负数坐标自动保留透明空气留白）
    inter_x0 = max(0, src_x0)
    inter_y0 = max(0, src_y0)
    inter_x1 = min(bw, src_x0 + side)
    inter_y1 = min(bh, src_y0 + side)
    if inter_x1 > inter_x0 and inter_y1 > inter_y0:
        region = stand_cropped.crop((inter_x0, inter_y0, inter_x1, inter_y1))
        square.paste(region, (inter_x0 - src_x0, inter_y0 - src_y0))

    portrait = square.resize((size, size), Image.Resampling.LANCZOS)

    # 4× 超采样抗锯齿圆角遮罩
    ss = 4
    hi = size * ss
    mask_hi = Image.new("L", (hi, hi), 0)
    ImageDraw.Draw(mask_hi).rounded_rectangle(
        [0, 0, hi - 1, hi - 1],
        radius=radius * ss,
        fill=255,
    )
    mask = mask_hi.resize((size, size), Image.Resampling.LANCZOS)

    bg_rgb = parse_hex_color(face_bg_hex)
    bg = Image.new("RGBA", (size, size), (*bg_rgb, 255))
    comp = Image.alpha_composite(bg, portrait)
    comp.putalpha(mask)
    return comp


# ---------------------------------------------------------------------------
# 5. QA 质检总览拼图
# ---------------------------------------------------------------------------

def _make_checkerboard(w: int, h: int, tile: int = 16) -> Image.Image:
    c1 = (242, 244, 247, 255)
    c2 = (224, 229, 236, 255)
    img = Image.new("RGBA", (w, h), c1)
    draw = ImageDraw.Draw(img)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            if ((x // tile) + (y // tile)) % 2 == 1:
                draw.rectangle([x, y, min(w - 1, x + tile - 1), min(h - 1, y + tile - 1)], fill=c2)
    return img


def _draw_dashed_hline(draw: ImageDraw.ImageDraw, x0: int, x1: int, y: int, color: tuple[int, int, int, int], dash: int = 6, gap: int = 4) -> None:
    x = x0
    while x < x1:
        draw.line([(x, y), (min(x1, x + dash), y)], fill=color, width=1)
        x += dash + gap


def _draw_dashed_vline(draw: ImageDraw.ImageDraw, x: int, y0: int, y1: int, color: tuple[int, int, int, int], dash: int = 6, gap: int = 4) -> None:
    y = y0
    while y < y1:
        draw.line([(x, y), (x, min(y1, y + dash))], fill=color, width=1)
        y += dash + gap


def build_qa_sheet(
    char_id: str,
    light_sprites: dict[str, Image.Image],
    dark_sprites: dict[str, Image.Image],
    face_avatar: Image.Image,
    stats: dict[str, Any],
    mode: str,
    splits: dict[str, Any],
) -> Image.Image:
    """
    生成横向 QA 质检总览图:
      上排: 棋盘格透明底展示 6 个 light 姿势（叠浅红虚线标出目标锚线）+ 右侧 128×128 头像
      下排: 深色底 #181C26 展示 dark 的 stand/sit/wave/cup 4 个姿势 + 右侧关键统计摘要
    """
    pad = 20
    gap = 12
    label_h = 22
    top_title_h = 34
    face_col_w = 180

    row_w = len(POSES) * SPRITE_W + (len(POSES) - 1) * gap + gap + face_col_w
    canvas_w = pad * 2 + row_w
    canvas_h = pad + top_title_h + label_h + SPRITE_H + 28 + label_h + SPRITE_H + pad

    sheet = Image.new("RGBA", (canvas_w, canvas_h), (247, 248, 250, 255))
    draw = ImageDraw.Draw(sheet, "RGBA")
    font = ImageFont.load_default()

    # 顶栏标题
    warn_count = len(stats.get("warnings", []))
    title = (
        f"QA id={char_id}  mode={mode}  scale={stats['scale']} ({stats['scale_reason']})  "
        f"splits_x={splits['x']}  splits_y={splits['y']}  warnings={warn_count}"
    )
    draw.text((pad, pad + 6), title, fill=(32, 37, 46, 255), font=font)

    # 上排: light 6 姿势（棋盘格底）
    row0_y = pad + top_title_h + label_h
    for i, pose in enumerate(POSES):
        gx = pad + i * (SPRITE_W + gap)
        pinfo = stats["poses"][pose]
        tag = f"L:{pose}  y={pinfo['y_feet']}  cov={pinfo['coverage']:.2f}"
        if pinfo.get("head_w_ratio", 1.0) < 0.999:
            tag += f" hr={pinfo['head_w_ratio']:.2f}"
        if pinfo["warnings"]:
            tag += " !"
        draw.text((gx + 2, row0_y - 16), tag, fill=(185, 45, 45, 255) if pinfo["warnings"] else (58, 66, 80, 255), font=font)

        tile_bg = _make_checkerboard(SPRITE_W, SPRITE_H, tile=16)
        tile_draw = ImageDraw.Draw(tile_bg, "RGBA")
        _draw_dashed_hline(tile_draw, 0, SPRITE_W - 1, TARGET_Y_FEET[pose], (228, 72, 72, 190))
        _draw_dashed_vline(tile_draw, TARGET_CX, 0, SPRITE_H - 1, (72, 128, 228, 120))
        tile_bg = Image.alpha_composite(tile_bg, light_sprites[pose])
        sheet.paste(tile_bg, (gx, row0_y))

        draw.rectangle([gx, row0_y, gx + SPRITE_W - 1, row0_y + SPRITE_H - 1], outline=(180, 188, 200, 255), width=1)

    # 上排右侧: 128×128 头像
    fx = pad + len(POSES) * (SPRITE_W + gap)
    face_box_x = fx + (face_col_w - FACE_SIZE) // 2
    face_box_y = row0_y + (SPRITE_H - FACE_SIZE) // 2 - 20
    draw.text((face_box_x, face_box_y - 18), "face 128x128", fill=(58, 66, 80, 255), font=font)
    face_bg = _make_checkerboard(FACE_SIZE, FACE_SIZE, tile=12)
    face_comp = Image.alpha_composite(face_bg, face_avatar)
    sheet.paste(face_comp, (face_box_x, face_box_y))
    draw.rectangle([face_box_x - 1, face_box_y - 1, face_box_x + FACE_SIZE, face_box_y + FACE_SIZE], outline=(180, 188, 200, 255), width=1)

    # 下排: dark 深色底 #181C26 展示 stand/sit/wave/cup
    dark_poses = ("stand", "sit", "wave", "cup")
    row1_y = row0_y + SPRITE_H + 28 + label_h
    draw.rounded_rectangle([pad - 6, row1_y - label_h - 6, canvas_w - pad + 6, row1_y + SPRITE_H + 6], radius=10, fill=(24, 28, 38, 255))

    for i, pose in enumerate(dark_poses):
        gx = pad + i * (SPRITE_W + gap)
        pinfo = stats["poses"][pose]
        draw.text((gx + 2, row1_y - 16), f"D:{pose}  y={pinfo['y_feet']}  cx={TARGET_CX}", fill=(208, 214, 228, 255), font=font)
        dark_bg = Image.new("RGBA", (SPRITE_W, SPRITE_H), (24, 28, 38, 255))
        dark_draw = ImageDraw.Draw(dark_bg, "RGBA")
        _draw_dashed_hline(dark_draw, 0, SPRITE_W - 1, TARGET_Y_FEET[pose], (255, 118, 118, 160))
        _draw_dashed_vline(dark_draw, TARGET_CX, 0, SPRITE_H - 1, (118, 168, 255, 100))
        dark_bg = Image.alpha_composite(dark_bg, dark_sprites[pose])
        sheet.paste(dark_bg, (gx, row1_y))
        draw.rectangle([gx, row1_y, gx + SPRITE_W - 1, row1_y + SPRITE_H - 1], outline=(58, 66, 84, 255), width=1)

    # 下排右侧摘要
    summary_x = pad + len(dark_poses) * (SPRITE_W + gap) + 16
    sy = row1_y + 18
    lines = [
        f"ID: {char_id}",
        f"Sprite: {SPRITE_W}x{SPRITE_H} RGBA",
        f"Anchor: cx={TARGET_CX}",
        f"Stand/Wave/Cheer y: {TARGET_Y_FEET['stand']}",
        f"Sit/Back y: {TARGET_Y_FEET['sit']}",
        f"Cup y: {TARGET_Y_FEET['cup']}",
        f"Scale: {stats['scale']}",
        f"Warnings ({warn_count}):",
    ]
    for wtxt in stats.get("warnings", [])[:12]:
        lines.append(f"  - {wtxt}")
    if not stats.get("warnings"):
        lines.append("  (none)")
    for line in lines:
        draw.text((summary_x, sy), line, fill=(214, 220, 232, 255), font=font)
        sy += 18

    return sheet


# ---------------------------------------------------------------------------
# 单张与批量管线入口
# ---------------------------------------------------------------------------

def process_sheet(
    sheet_path: Path,
    char_id: str,
    out_art: Path,
    subdir: str,
    out_faces: Path,
    face_bg: str = DEFAULT_FACE_BG,
    tol: int = DEFAULT_TOL,
    feather: int = DEFAULT_FEATHER,
    target_height: int = DEFAULT_TARGET_HEIGHT,
    max_width: int = DEFAULT_MAX_WIDTH,
    face_radius: int = DEFAULT_FACE_RADIUS,
    min_comp_ratio: float = DEFAULT_MIN_COMP_RATIO,
    clean_shadow: bool = True,
    qa_out: Path | None = None,
) -> dict[str, Any]:
    """执行单张 3×2 角色表的完整切图、抠图、归一化、头像与可选 QA 图输出。"""
    sheet = Image.open(sheet_path).convert("RGBA")
    w, h = sheet.size

    is_transparent, global_bg_rgb = detect_background_mode(sheet)
    x_splits, y_splits = compute_grid_splits(sheet, is_transparent, global_bg_rgb)

    cropped_map: dict[str, Image.Image] = {}
    cell_meta: dict[str, Any] = {}
    for row_idx in range(2):
        for col_idx in range(3):
            pose = GRID_POSES[row_idx][col_idx]
            box = (x_splits[col_idx], y_splits[row_idx], x_splits[col_idx + 1], y_splits[row_idx + 1])
            cell = sheet.crop(box)
            cropped, meta = matte_cell(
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

    light_sprites, dark_sprites, norm_stats = normalize_poses(
        cropped_map,
        target_height=target_height,
        max_width=max_width,
    )
    face_avatar = build_face_avatar(
        cropped_map["stand"],
        face_bg_hex=face_bg,
        size=FACE_SIZE,
        radius=face_radius,
    )

    light_dir = out_art / "light" / subdir
    dark_dir = out_art / "dark" / subdir
    light_dir.mkdir(parents=True, exist_ok=True)
    dark_dir.mkdir(parents=True, exist_ok=True)
    out_faces.mkdir(parents=True, exist_ok=True)

    for pose in POSES:
        light_sprites[pose].save(light_dir / f"{char_id}-{pose}.png", "PNG")
        dark_sprites[pose].save(dark_dir / f"{char_id}-{pose}.png", "PNG")
    face_path = out_faces / f"{char_id}.png"
    face_avatar.save(face_path, "PNG")

    if qa_out is not None:
        qa_out.parent.mkdir(parents=True, exist_ok=True)
        qa_img = build_qa_sheet(
            char_id=char_id,
            light_sprites=light_sprites,
            dark_sprites=dark_sprites,
            face_avatar=face_avatar,
            stats=norm_stats,
            mode="transparent" if is_transparent else "opaque",
            splits={"x": x_splits, "y": y_splits},
        )
        qa_img.save(qa_out, "PNG")

    # 汇总简洁报告
    pose_report: dict[str, Any] = {}
    for pose in POSES:
        ps = norm_stats["poses"][pose]
        cm = cell_meta[pose]
        pose_report[pose] = {
            "coverage": ps["coverage"],
            "bbox": ps["bbox"],
            "y_feet": ps["y_feet"],
            "pose_scale": ps["pose_scale"],
            "head_w_ratio": ps["head_w_ratio"],
            "anchor_mode": ps["anchor_mode"],
            "shadow_cleaned_px": cm["shadow_cleaned_px"],
            "removed_noise_px": cm["removed_noise_px"],
            "warnings": ps["warnings"],
        }

    return {
        "id": char_id,
        "sheet": str(sheet_path),
        "sheet_size": [w, h],
        "mode": "transparent" if is_transparent else "opaque",
        "global_bg_rgb": list(global_bg_rgb),
        "splits": {"x": x_splits, "y": y_splits},
        "scale": norm_stats["scale"],
        "scale_reason": norm_stats["scale_reason"],
        "head_w_stand": norm_stats["head_w_stand"],
        "face_bg": face_bg,
        "face_path": str(face_path),
        "qa_path": str(qa_out) if qa_out is not None else None,
        "warnings": norm_stats["warnings"],
        "poses": pose_report,
    }


def _load_cast_entries(cast_path: Path) -> list[dict[str, Any]]:
    """兼容列表、含列表键的对象或 id->obj 映射形式的 cast JSON。"""
    data = json.loads(cast_path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        raw_items = data
    elif isinstance(data, dict):
        for key in ("cast", "characters", "roster", "items"):
            if isinstance(data.get(key), list):
                raw_items = data[key]
                break
        else:
            raw_items = [{"id": k, **(v if isinstance(v, dict) else {})} for k, v in data.items()]
    else:
        raise ValueError(f"无法解析 cast 文件格式: {cast_path}")

    entries: list[dict[str, Any]] = []
    for item in raw_items:
        if not isinstance(item, dict) or "id" not in item:
            continue
        cid = str(item["id"])
        face_bg = item.get("faceBg") or item.get("face_bg") or item.get("bg") or DEFAULT_FACE_BG
        entries.append({"id": cid, "face_bg": face_bg, "sheet": item.get("sheet")})
    return entries


def _resolve_batch_qa_path(qa_out: Path | None, char_id: str, total: int) -> Path | None:
    if qa_out is None:
        return None
    if total == 1 and qa_out.suffix.lower() == ".png":
        return qa_out
    if qa_out.suffix.lower() == ".png":
        return qa_out.with_name(f"{qa_out.stem}_{char_id}.png")
    return qa_out / f"qa_{char_id}.png"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Herdr 3×2 AI 角色表切图与标准化管线")
    # 单张模式
    p.add_argument("--sheet", type=str, default=None, help="输入 3×2 角色表 PNG 路径")
    p.add_argument("--id", type=str, default=None, help="角色 ID")
    p.add_argument("--face-bg", type=str, default=DEFAULT_FACE_BG, help="头像莫兰迪圆角底色 hex")
    # 批量模式
    p.add_argument("--cast", type=str, default=None, help="批量角色配置 cast_v2.json 路径")
    p.add_argument("--raw-dir", type=str, default=None, help="批量模式下存放 sheet_{id}.png 的目录")
    # 输出目录
    p.add_argument("--out-art", type=str, default=str(DEFAULT_OUT_ART), help="精灵输出根目录")
    p.add_argument("--subdir", type=str, default=DEFAULT_SUBDIR, help="light/dark 下的子目录名")
    p.add_argument("--out-faces", type=str, default=str(DEFAULT_OUT_FACES), help="头像输出目录")
    p.add_argument("--qa-out", type=str, default=None, help="QA 质检总览图输出路径（或批量目录）")
    # 算法参数
    p.add_argument("--tol", type=int, default=DEFAULT_TOL, help="背景 Flood-Fill 主容差 (默认 26)")
    p.add_argument("--feather", type=int, default=DEFAULT_FEATHER, help="边缘平滑过渡容差 (默认 18)")
    p.add_argument("--target-height", type=int, default=DEFAULT_TARGET_HEIGHT, help="stand 归一化高度 (默认 260)")
    p.add_argument("--max-width", type=int, default=DEFAULT_MAX_WIDTH, help="stand 最大宽度约束 (默认 206)")
    p.add_argument("--face-radius", type=int, default=DEFAULT_FACE_RADIUS, help="128×128 头像圆角半径 (默认 28)")
    p.add_argument("--min-component-ratio", type=float, default=DEFAULT_MIN_COMP_RATIO, help="最大连通分量保留比例 (默认 0.015)")
    p.add_argument("--no-shadow-clean", action="store_true", help="禁用脚底极淡灰影清理")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    out_art = Path(args.out_art)
    out_faces = Path(args.out_faces)
    qa_out = Path(args.qa_out) if args.qa_out else None

    batch_mode = args.cast is not None or args.raw_dir is not None
    if batch_mode:
        if not args.cast or not args.raw_dir:
            print("错误: 批量模式需要同时提供 --cast 和 --raw-dir", file=sys.stderr)
            return 2
        cast_path = Path(args.cast)
        raw_dir = Path(args.raw_dir)
        entries = _load_cast_entries(cast_path)
        items: list[dict[str, Any]] = []
        missing: list[str] = []
        for entry in entries:
            cid = entry["id"]
            sheet_file = raw_dir / f"sheet_{cid}.png"
            if not sheet_file.exists() and entry.get("sheet"):
                cand = raw_dir / str(entry["sheet"])
                if cand.exists():
                    sheet_file = cand
            if not sheet_file.exists():
                missing.append(cid)
                continue
            item_qa = _resolve_batch_qa_path(qa_out, cid, len(entries))
            res = process_sheet(
                sheet_path=sheet_file,
                char_id=cid,
                out_art=out_art,
                subdir=args.subdir,
                out_faces=out_faces,
                face_bg=entry["face_bg"],
                tol=args.tol,
                feather=args.feather,
                target_height=args.target_height,
                max_width=args.max_width,
                face_radius=args.face_radius,
                min_comp_ratio=args.min_component_ratio,
                clean_shadow=not args.no_shadow_clean,
                qa_out=item_qa,
            )
            items.append(res)
        report = {
            "mode": "batch",
            "processed": len(items),
            "missing": missing,
            "items": items,
        }
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if items else 1

    if not args.sheet or args.id is None:
        print("错误: 单张模式需要提供 --sheet 和 --id（或使用 --cast 与 --raw-dir 批量模式）", file=sys.stderr)
        return 2

    report = process_sheet(
        sheet_path=Path(args.sheet),
        char_id=str(args.id),
        out_art=out_art,
        subdir=args.subdir,
        out_faces=out_faces,
        face_bg=args.face_bg,
        tol=args.tol,
        feather=args.feather,
        target_height=args.target_height,
        max_width=args.max_width,
        face_radius=args.face_radius,
        min_comp_ratio=args.min_component_ratio,
        clean_shadow=not args.no_shadow_clean,
        qa_out=qa_out,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
