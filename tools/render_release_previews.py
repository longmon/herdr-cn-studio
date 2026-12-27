#!/usr/bin/env python3
"""
tools/render_release_previews.py
为 Herdr 现代研发室 (herdr-cn-studio) v1.0.0 开源发布生成 4 张高清预览图：
  - preview.png               (1600×960 亮色主封面: 顶栏 + 左侧空间会话树 + 主终端 + 右侧竖版 3D 研发室)
  - layouts/studio-cn.png     (1600×960 布局选择器封面，替换旧矢量图)
  - assets/preview-dark.png   (1600×960 暗色曜石主题封面)
  - assets/preview-bottom.png (1600×960 底部 4:1 超宽全景长廊态)

特性：
  - 纯 Python 3.14 + Pillow 零外部依赖（内置高保真 SVG 矢量光栅化引擎，完整支持
    linearGradient/radialGradient/path(A/C/Q/H/V/L/M/Z)/rect(rx,ry)/ellipse/circle/polygon/polyline/line/transform）
  - 100% 直接加载仓库最新真实资产：room-portrait.svg / room-wide.svg / 全部家具道具 SVG /
    people-3d-v2（站/坐/打字/四向走路/喝茶/欢呼/招手）与 faces-3d-v2 真实 3D 圆角头像
  - 完全虚构的无隐私演示数据（路径 ~/projects/cloud-billing，零真实用户名/项目名/账号信息）
"""

from __future__ import annotations

import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
ART_DIR = REPO_ROOT / "mods" / "studio-office" / "art"
FACES_DIR = REPO_ROOT / "mods" / "studio-bar" / "faces-3d-v2"
THEMES_DIR = REPO_ROOT / "themes"

W_OUT, H_OUT = 1600, 960

# macOS 系统顶级字体
FONT_CJK_REG = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # idx=0 W3
FONT_CJK_BOLD = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # idx=2 W6
FONT_LATIN = "/System/Library/Fonts/SFNS.ttf"
FONT_MONO_REG = "/System/Library/Fonts/Menlo.ttc"  # idx=0 Regular
FONT_MONO_BOLD = "/System/Library/Fonts/Menlo.ttc"  # idx=1 Bold


# ---------------------------------------------------------------------------
# 字体加载与中英混排排版
# ---------------------------------------------------------------------------

_FONT_CACHE: dict[tuple[str, int, int], ImageFont.FreeTypeFont] = {}


def _get_font(path: str, size: int, index: int = 0) -> ImageFont.FreeTypeFont:
    key = (path, size, index)
    if key not in _FONT_CACHE:
        _FONT_CACHE[key] = ImageFont.truetype(path, size, index=index)
    return _FONT_CACHE[key]


def _is_cjk_or_wide(ch: str) -> bool:
    cp = ord(ch)
    return (
        0x2E80 <= cp <= 0x9FFF
        or 0xF900 <= cp <= 0xFAFF
        or 0xFF00 <= cp <= 0xFFEF
        or 0x3000 <= cp <= 0x303F
        or 0x2000 <= cp <= 0x206F
        or cp in (0x00B7, 0x2026)
    )


def _split_runs(text: str) -> list[tuple[str, bool]]:
    if not text:
        return []
    runs: list[tuple[str, bool]] = []
    cur_wide = _is_cjk_or_wide(text[0])
    buf = [text[0]]
    for ch in text[1:]:
        w = _is_cjk_or_wide(ch)
        if w == cur_wide:
            buf.append(ch)
        else:
            runs.append(("".join(buf), cur_wide))
            buf = [ch]
            cur_wide = w
    runs.append(("".join(buf), cur_wide))
    return runs


def measure_mixed(text: str, size: int, bold: bool = False, mono: bool = False) -> float:
    cjk_f = _get_font(FONT_CJK_BOLD if bold else FONT_CJK_REG, size, 2 if bold else 0)
    if mono:
        lat_f = _get_font(FONT_MONO_BOLD if bold else FONT_MONO_REG, max(9, round(size * 0.96)), 1 if bold else 0)
    else:
        lat_f = _get_font(FONT_CJK_BOLD if bold else FONT_LATIN, size, 2 if bold else 0)
    total = 0.0
    for seg, is_w in _split_runs(text):
        f = cjk_f if is_w else lat_f
        total += f.getlength(seg)
    return total


def draw_mixed_text(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    size: int,
    fill: tuple[int, ...],
    bold: bool = False,
    mono: bool = False,
) -> float:
    x, y = xy
    cjk_f = _get_font(FONT_CJK_BOLD if bold else FONT_CJK_REG, size, 2 if bold else 0)
    if mono:
        lat_f = _get_font(FONT_MONO_BOLD if bold else FONT_MONO_REG, max(9, round(size * 0.96)), 1 if bold else 0)
    else:
        lat_f = _get_font(FONT_CJK_BOLD if bold else FONT_LATIN, size, 2 if bold else 0)
    for seg, is_w in _split_runs(text):
        f = cjk_f if is_w else lat_f
        dy = 0.0 if is_w else (0.5 if not mono else 0.8)
        draw.text((x, y + dy), seg, font=f, fill=fill)
        x += f.getlength(seg)
    return x


# ---------------------------------------------------------------------------
# 色彩与 2D 仿射变换辅助
# ---------------------------------------------------------------------------

def hex_rgba(h: str, opacity: float = 1.0) -> tuple[int, int, int, int]:
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) == 8:
        r, g, b, a = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16)
        return (r, g, b, max(0, min(255, round(a * opacity))))
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return (r, g, b, max(0, min(255, round(255 * opacity))))


def _mul_mat(m1: tuple[float, ...], m2: tuple[float, ...]) -> tuple[float, ...]:
    a1, b1, c1, d1, e1, f1 = m1
    a2, b2, c2, d2, e2, f2 = m2
    return (
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * e2 + c1 * f2 + e1,
        b1 * e2 + d1 * f2 + f1,
    )


def _apply_mat(m: tuple[float, ...], x: float, y: float) -> tuple[float, float]:
    a, b, c, d, e, f = m
    return (a * x + c * y + e, b * x + d * y + f)


def _parse_transform(tf_str: str | None) -> tuple[float, ...]:
    mat = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
    if not tf_str:
        return mat
    for fn, args_s in re.findall(r"([a-zA-Z]+)\(([^)]*)\)", tf_str):
        nums = [float(v) for v in re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", args_s)]
        if fn == "translate":
            tx = nums[0] if nums else 0.0
            ty = nums[1] if len(nums) > 1 else 0.0
            mat = _mul_mat(mat, (1.0, 0.0, 0.0, 1.0, tx, ty))
        elif fn == "scale":
            sx = nums[0] if nums else 1.0
            sy = nums[1] if len(nums) > 1 else sx
            mat = _mul_mat(mat, (sx, 0.0, 0.0, sy, 0.0, 0.0))
        elif fn == "rotate":
            ang = math.radians(nums[0] if nums else 0.0)
            ca, sa = math.cos(ang), math.sin(ang)
            rm = (ca, sa, -sa, ca, 0.0, 0.0)
            if len(nums) >= 3:
                cx, cy = nums[1], nums[2]
                mat = _mul_mat(mat, (1.0, 0.0, 0.0, 1.0, cx, cy))
                mat = _mul_mat(mat, rm)
                mat = _mul_mat(mat, (1.0, 0.0, 0.0, 1.0, -cx, -cy))
            else:
                mat = _mul_mat(mat, rm)
    return mat


def _mat_scale_est(m: tuple[float, ...]) -> float:
    return (math.hypot(m[0], m[1]) + math.hypot(m[2], m[3])) * 0.5


# ---------------------------------------------------------------------------
# 内置高保真 SVG 矢量光栅化器（支持渐变 / path / 圆角矩形 / 椭圆 / 变换）
# ---------------------------------------------------------------------------

_PATH_TOKEN_RE = re.compile(r"[MmLlHhVvQqTtCcSsAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def _arc_to_cubic(
    x1: float, y1: float, rx: float, ry: float, phi_deg: float,
    fa: int, fs: int, x2: float, y2: float, steps: int = 16,
) -> list[tuple[float, float]]:
    if rx == 0.0 or ry == 0.0 or (x1 == x2 and y1 == y2):
        return [(x2, y2)]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(phi_deg % 360.0)
    cp, sp = math.cos(phi), math.sin(phi)
    dx2, dy2 = (x1 - x2) * 0.5, (y1 - y2) * 0.5
    x1p = cp * dx2 + sp * dy2
    y1p = -sp * dx2 + cp * dy2
    lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if lam > 1.0:
        s = math.sqrt(lam)
        rx *= s
        ry *= s
    rx2, ry2 = rx * rx, ry * ry
    x1p2, y1p2 = x1p * x1p, y1p * y1p
    num = max(0.0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
    den = rx2 * y1p2 + ry2 * x1p2
    coef = math.sqrt(num / den) if den > 1e-12 else 0.0
    if fa == fs:
        coef = -coef
    cxp = coef * (rx * y1p / ry)
    cyp = coef * (-ry * x1p / rx)
    cx = cp * cxp - sp * cyp + (x1 + x2) * 0.5
    cy = sp * cxp + cp * cyp + (y1 + y2) * 0.5

    def _ang(ux: float, uy: float, vx: float, vy: float) -> float:
        dot = ux * vx + uy * vy
        det = ux * vy - uy * vx
        return math.atan2(det, dot)

    ux, uy = (x1p - cxp) / rx, (y1p - cyp) / ry
    vx, vy = (-x1p - cxp) / rx, (-y1p - cyp) / ry
    t1 = _ang(1.0, 0.0, ux, uy)
    dt = _ang(ux, uy, vx, vy)
    if fs == 0 and dt > 0:
        dt -= 2.0 * math.pi
    elif fs == 1 and dt < 0:
        dt += 2.0 * math.pi

    n = max(6, int(math.ceil(abs(dt) / (math.pi / steps))))
    pts: list[tuple[float, float]] = []
    for k in range(1, n + 1):
        th = t1 + dt * (k / n)
        ex, ey = rx * math.cos(th), ry * math.sin(th)
        pts.append((cp * ex - sp * ey + cx, sp * ex + cp * ey + cy))
    return pts


def _parse_path_subpaths(d: str) -> list[tuple[list[tuple[float, float]], bool]]:
    tokens = _PATH_TOKEN_RE.findall(d)
    idx = 0
    n = len(tokens)
    cmd = ""
    cx, cy = 0.0, 0.0
    sx, sy = 0.0, 0.0
    last_ctrl: tuple[float, float] | None = None
    last_cmd = ""
    subpaths: list[tuple[list[tuple[float, float]], bool]] = []
    cur: list[tuple[float, float]] = []

    def _num() -> float:
        nonlocal idx
        v = float(tokens[idx])
        idx += 1
        return v

    def _is_cmd(tok: str) -> bool:
        return len(tok) == 1 and tok.isalpha()

    while idx < n:
        if _is_cmd(tokens[idx]):
            cmd = tokens[idx]
            idx += 1
        if cmd in ("M", "m"):
            if cur:
                subpaths.append((cur, False))
                cur = []
            x, y = _num(), _num()
            if cmd == "m":
                x += cx
                y += cy
            cx, cy = x, y
            sx, sy = x, y
            cur.append((cx, cy))
            cmd = "L" if cmd == "M" else "l"
            last_ctrl = None
        elif cmd in ("L", "l"):
            x, y = _num(), _num()
            if cmd == "l":
                x += cx
                y += cy
            cx, cy = x, y
            cur.append((cx, cy))
            last_ctrl = None
        elif cmd in ("H", "h"):
            x = _num()
            cx = x + cx if cmd == "h" else x
            cur.append((cx, cy))
            last_ctrl = None
        elif cmd in ("V", "v"):
            y = _num()
            cy = y + cy if cmd == "v" else y
            cur.append((cx, cy))
            last_ctrl = None
        elif cmd in ("Q", "q"):
            qx, qy, x, y = _num(), _num(), _num(), _num()
            if cmd == "q":
                qx += cx
                qy += cy
                x += cx
                y += cy
            for k in range(1, 11):
                t = k / 10.0
                mt = 1.0 - t
                cur.append((mt * mt * cx + 2 * mt * t * qx + t * t * x, mt * mt * cy + 2 * mt * t * qy + t * t * y))
            last_ctrl = (qx, qy)
            cx, cy = x, y
        elif cmd in ("T", "t"):
            x, y = _num(), _num()
            if cmd == "t":
                x += cx
                y += cy
            if last_cmd in ("Q", "q", "T", "t") and last_ctrl is not None:
                qx, qy = 2 * cx - last_ctrl[0], 2 * cy - last_ctrl[1]
            else:
                qx, qy = cx, cy
            for k in range(1, 11):
                t = k / 10.0
                mt = 1.0 - t
                cur.append((mt * mt * cx + 2 * mt * t * qx + t * t * x, mt * mt * cy + 2 * mt * t * qy + t * t * y))
            last_ctrl = (qx, qy)
            cx, cy = x, y
        elif cmd in ("C", "c"):
            x1, y1, x2, y2, x, y = _num(), _num(), _num(), _num(), _num(), _num()
            if cmd == "c":
                x1 += cx
                y1 += cy
                x2 += cx
                y2 += cy
                x += cx
                y += cy
            for k in range(1, 15):
                t = k / 14.0
                mt = 1.0 - t
                px = mt ** 3 * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t ** 3 * x
                py = mt ** 3 * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y
                cur.append((px, py))
            last_ctrl = (x2, y2)
            cx, cy = x, y
        elif cmd in ("S", "s"):
            x2, y2, x, y = _num(), _num(), _num(), _num()
            if cmd == "s":
                x2 += cx
                y2 += cy
                x += cx
                y += cy
            if last_cmd in ("C", "c", "S", "s") and last_ctrl is not None:
                x1, y1 = 2 * cx - last_ctrl[0], 2 * cy - last_ctrl[1]
            else:
                x1, y1 = cx, cy
            for k in range(1, 15):
                t = k / 14.0
                mt = 1.0 - t
                px = mt ** 3 * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t ** 3 * x
                py = mt ** 3 * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y
                cur.append((px, py))
            last_ctrl = (x2, y2)
            cx, cy = x, y
        elif cmd in ("A", "a"):
            rx, ry, rot, fa, fs, x, y = _num(), _num(), _num(), int(_num()), int(_num()), _num(), _num()
            if cmd == "a":
                x += cx
                y += cy
            cur.extend(_arc_to_cubic(cx, cy, rx, ry, rot, fa, fs, x, y))
            cx, cy = x, y
            last_ctrl = None
        elif cmd in ("Z", "z"):
            if cur:
                subpaths.append((cur, True))
                cur = []
            cx, cy = sx, sy
            last_ctrl = None
        else:
            break
        last_cmd = cmd
    if cur:
        subpaths.append((cur, False))
    return subpaths


def _rounded_rect_pts(x: float, y: float, w: float, h: float, rx: float, ry: float) -> list[tuple[float, float]]:
    rx = max(0.0, min(rx, w * 0.5))
    ry = max(0.0, min(ry, h * 0.5))
    if rx <= 0.01 or ry <= 0.01:
        return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    pts: list[tuple[float, float]] = []
    corners = (
        (x + w - rx, y + ry, -math.pi / 2, 0.0),
        (x + w - rx, y + h - ry, 0.0, math.pi / 2),
        (x + rx, y + h - ry, math.pi / 2, math.pi),
        (x + rx, y + ry, math.pi, 1.5 * math.pi),
    )
    for cx, cy, a0, a1 in corners:
        for k in range(7):
            a = a0 + (a1 - a0) * (k / 6.0)
            pts.append((cx + rx * math.cos(a), cy + ry * math.sin(a)))
    return pts


def _ellipse_pts(cx: float, cy: float, rx: float, ry: float, segs: int = 36) -> list[tuple[float, float]]:
    return [
        (cx + rx * math.cos(2.0 * math.pi * k / segs), cy + ry * math.sin(2.0 * math.pi * k / segs))
        for k in range(segs)
    ]


def _interp_stops(stops: list[tuple[float, tuple[int, int, int, int]]], t: float) -> tuple[int, int, int, int]:
    if not stops:
        return (0, 0, 0, 255)
    if t <= stops[0][0]:
        return stops[0][1]
    if t >= stops[-1][0]:
        return stops[-1][1]
    for i in range(len(stops) - 1):
        t0, c0 = stops[i]
        t1, c1 = stops[i + 1]
        if t0 <= t <= t1:
            f = (t - t0) / max(1e-9, t1 - t0)
            return (
                round(c0[0] + (c1[0] - c0[0]) * f),
                round(c0[1] + (c1[1] - c0[1]) * f),
                round(c0[2] + (c1[2] - c0[2]) * f),
                round(c0[3] + (c1[3] - c0[3]) * f),
            )
    return stops[-1][1]


def _build_gradient_patch(
    grad: dict[str, Any],
    bbox: tuple[int, int, int, int],
    mat: tuple[float, ...],
    opacity: float,
) -> Image.Image:
    x0, y0, x1, y1 = bbox
    pw, ph = max(1, x1 - x0), max(1, y1 - y0)
    stops = grad["stops"]

    if grad["type"] == "linear":
        gx1, gy1 = _apply_mat(mat, grad["x1"], grad["y1"])
        gx2, gy2 = _apply_mat(mat, grad["x2"], grad["y2"])
        dx, dy = gx2 - gx1, gy2 - gy1
        len_sq = dx * dx + dy * dy
        if len_sq < 1e-6:
            c = stops[0][1]
            return Image.new("RGBA", (pw, ph), (c[0], c[1], c[2], round(c[3] * opacity)))

        # 垂直 / 水平渐变快速路径（1D 条带拉伸）
        if abs(dx) < 0.5:
            col_buf = bytearray(ph * 4)
            for y in range(ph):
                t = ((y0 + y + 0.5) - gy1) / dy
                r, g, b, a = _interp_stops(stops, t)
                i = y * 4
                col_buf[i], col_buf[i + 1], col_buf[i + 2], col_buf[i + 3] = r, g, b, round(a * opacity)
            strip = Image.frombytes("RGBA", (1, ph), bytes(col_buf))
            return strip.resize((pw, ph), Image.Resampling.NEAREST)
        if abs(dy) < 0.5:
            row_buf = bytearray(pw * 4)
            for x in range(pw):
                t = ((x0 + x + 0.5) - gx1) / dx
                r, g, b, a = _interp_stops(stops, t)
                i = x * 4
                row_buf[i], row_buf[i + 1], row_buf[i + 2], row_buf[i + 3] = r, g, b, round(a * opacity)
            strip = Image.frombytes("RGBA", (pw, 1), bytes(row_buf))
            return strip.resize((pw, ph), Image.Resampling.NEAREST)

        # 斜向渐变：降采样到 1/4 栅格计算后双线性放大，肉眼平滑且飞快
        ds = max(1, min(4, min(pw, ph) // 16))
        sw, sh = max(2, pw // ds), max(2, ph // ds)
        buf = bytearray(sw * sh * 4)
        for sy in range(sh):
            wy = y0 + (sy + 0.5) * (ph / sh)
            for sx in range(sw):
                wx = x0 + (sx + 0.5) * (pw / sw)
                t = ((wx - gx1) * dx + (wy - gy1) * dy) / len_sq
                r, g, b, a = _interp_stops(stops, t)
                i = (sy * sw + sx) * 4
                buf[i], buf[i + 1], buf[i + 2], buf[i + 3] = r, g, b, round(a * opacity)
        small = Image.frombytes("RGBA", (sw, sh), bytes(buf))
        return small.resize((pw, ph), Image.Resampling.BILINEAR)

    # radialGradient（常用作暗色台灯/吊灯柔光光晕）
    cx, cy = _apply_mat(mat, grad["cx"], grad["cy"])
    rad = max(1.0, grad["r"] * _mat_scale_est(mat))
    ds = max(1, min(4, min(pw, ph) // 24))
    sw, sh = max(2, pw // ds), max(2, ph // ds)
    buf = bytearray(sw * sh * 4)
    for sy in range(sh):
        wy = y0 + (sy + 0.5) * (ph / sh)
        for sx in range(sw):
            wx = x0 + (sx + 0.5) * (pw / sw)
            t = math.hypot(wx - cx, wy - cy) / rad
            r, g, b, a = _interp_stops(stops, t)
            i = (sy * sw + sx) * 4
            buf[i], buf[i + 1], buf[i + 2], buf[i + 3] = r, g, b, round(a * opacity)
    small = Image.frombytes("RGBA", (sw, sh), bytes(buf))
    return small.resize((pw, ph), Image.Resampling.BILINEAR)


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1]


def _draw_dashed_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    color: tuple[int, int, int, int],
    width: int,
    dash_arr: list[float],
) -> None:
    if len(pts) < 2 or not dash_arr:
        return
    pattern = dash_arr if len(dash_arr) % 2 == 0 else dash_arr * 2
    p_idx = 0
    rem = max(0.5, pattern[0])
    drawing = True
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        seg_len = math.hypot(x1 - x0, y1 - y0)
        if seg_len < 1e-4:
            continue
        pos = 0.0
        ux, uy = (x1 - x0) / seg_len, (y1 - y0) / seg_len
        while pos < seg_len:
            step = min(rem, seg_len - pos)
            if drawing:
                draw.line(
                    [(x0 + ux * pos, y0 + uy * pos), (x0 + ux * (pos + step), y0 + uy * (pos + step))],
                    fill=color,
                    width=width,
                )
            pos += step
            rem -= step
            if rem <= 1e-4:
                p_idx = (p_idx + 1) % len(pattern)
                rem = max(0.5, pattern[p_idx])
                drawing = not drawing


_SVG_CACHE: dict[tuple[str, int, int], Image.Image] = {}


def render_svg_to_image(svg_path: Path, out_w: int, out_h: int, supersample: int = 2) -> Image.Image:
    """高保真纯 Python + Pillow 光栅化仓库 SVG 文件为透明 RGBA PNG。"""
    key = (str(svg_path), out_w, out_h)
    if key in _SVG_CACHE:
        return _SVG_CACHE[key]

    root = ET.parse(svg_path).getroot()
    vb = root.attrib.get("viewBox")
    if vb:
        vx, vy, vw, vh = [float(x) for x in re.split(r"[\s,]+", vb.strip())]
    else:
        vx, vy = 0.0, 0.0
        vw = float(root.attrib.get("width", out_w))
        vh = float(root.attrib.get("height", out_h))

    cw, ch = max(2, out_w * supersample), max(2, out_h * supersample)
    sx = cw / vw
    sy = ch / vh
    base_mat = (sx, 0.0, 0.0, sy, -vx * sx, -vy * sy)

    # 解析 defs 里的渐变
    grads: dict[str, dict[str, Any]] = {}
    for elem in root.iter():
        tag = _strip_ns(elem.tag)
        if tag in ("linearGradient", "radialGradient"):
            gid = elem.attrib.get("id")
            if not gid:
                continue
            stops: list[tuple[float, tuple[int, int, int, int]]] = []
            for st in elem:
                if _strip_ns(st.tag) != "stop":
                    continue
                off_s = st.attrib.get("offset", "0").strip()
                off = float(off_s[:-1]) / 100.0 if off_s.endswith("%") else float(off_s)
                sc = st.attrib.get("stop-color", "#000000")
                so = float(st.attrib.get("stop-opacity", "1"))
                stops.append((off, hex_rgba(sc, so)))
            stops.sort(key=lambda t: t[0])
            if tag == "linearGradient":
                grads[gid] = {
                    "type": "linear",
                    "x1": float(elem.attrib.get("x1", "0")),
                    "y1": float(elem.attrib.get("y1", "0")),
                    "x2": float(elem.attrib.get("x2", "1")),
                    "y2": float(elem.attrib.get("y2", "0")),
                    "stops": stops,
                }
            else:
                grads[gid] = {
                    "type": "radial",
                    "cx": float(elem.attrib.get("cx", "0.5")),
                    "cy": float(elem.attrib.get("cy", "0.5")),
                    "r": float(elem.attrib.get("r", "0.5")),
                    "stops": stops,
                }

    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))

    def _paint_subpaths(
        subpaths: list[tuple[list[tuple[float, float]], bool]],
        attrib: dict[str, str],
        mat: tuple[float, ...],
        cur_opacity: float,
        fill_default: str = "#000000",
    ) -> None:
        if not subpaths:
            return
        fill_s = attrib.get("fill", fill_default).strip()
        fill_op = float(attrib.get("fill-opacity", "1")) * cur_opacity
        stroke_s = attrib.get("stroke", "none").strip()
        stroke_op = float(attrib.get("stroke-opacity", "1")) * cur_opacity
        sw_raw = float(attrib.get("stroke-width", "1"))
        sw_px = max(1, round(sw_raw * _mat_scale_est(mat)))
        dash_s = attrib.get("stroke-dasharray", "").strip()
        dash_arr = [
            float(v) * _mat_scale_est(mat)
            for v in re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)", dash_s)
        ] if dash_s and dash_s != "none" else []

        t_paths = [[_apply_mat(mat, px, py) for px, py in pts] for pts, _ in subpaths]

        # 填充
        if fill_s != "none" and fill_op > 0.002:
            if fill_s.startswith("url(#"):
                gid = fill_s[5:-1].strip()
                grad = grads.get(gid)
                if grad is not None:
                    xs = [p[0] for pts in t_paths for p in pts]
                    ys = [p[1] for pts in t_paths for p in pts]
                    bx0 = max(0, int(math.floor(min(xs))) - 1)
                    by0 = max(0, int(math.floor(min(ys))) - 1)
                    bx1 = min(cw, int(math.ceil(max(xs))) + 2)
                    by1 = min(ch, int(math.ceil(max(ys))) + 2)
                    if bx1 > bx0 and by1 > by0:
                        mask = Image.new("L", (bx1 - bx0, by1 - by0), 0)
                        md = ImageDraw.Draw(mask)
                        for pts in t_paths:
                            if len(pts) >= 3:
                                local_pts = [(p[0] - bx0, p[1] - by0) for p in pts]
                                md.polygon(local_pts, fill=255)
                        patch = _build_gradient_patch(grad, (bx0, by0, bx1, by1), mat, fill_op)
                        pa = patch.getchannel("A")
                        # mask ∩ patch alpha
                        comb = Image.new("L", mask.size, 0)
                        comb.paste(pa, (0, 0), mask)
                        patch.putalpha(comb)
                        canvas.alpha_composite(patch, (bx0, by0))
            else:
                rgba = hex_rgba(fill_s, fill_op)
                if rgba[3] > 0:
                    xs = [p[0] for pts in t_paths for p in pts]
                    ys = [p[1] for pts in t_paths for p in pts]
                    bx0 = max(0, int(math.floor(min(xs))) - 1)
                    by0 = max(0, int(math.floor(min(ys))) - 1)
                    bx1 = min(cw, int(math.ceil(max(xs))) + 2)
                    by1 = min(ch, int(math.ceil(max(ys))) + 2)
                    if bx1 > bx0 and by1 > by0:
                        if rgba[3] == 255:
                            cd = ImageDraw.Draw(canvas, "RGBA")
                            for pts in t_paths:
                                if len(pts) >= 3:
                                    cd.polygon(pts, fill=rgba)
                        else:
                            overlay = Image.new("RGBA", (bx1 - bx0, by1 - by0), (0, 0, 0, 0))
                            od = ImageDraw.Draw(overlay, "RGBA")
                            for pts in t_paths:
                                if len(pts) >= 3:
                                    od.polygon([(p[0] - bx0, p[1] - by0) for p in pts], fill=rgba)
                            canvas.alpha_composite(overlay, (bx0, by0))

        # 描边
        if stroke_s != "none" and stroke_op > 0.002 and not stroke_s.startswith("url(#"):
            s_rgba = hex_rgba(stroke_s, stroke_op)
            if s_rgba[3] > 0:
                xs = [p[0] for pts in t_paths for p in pts]
                ys = [p[1] for pts in t_paths for p in pts]
                pad = sw_px + 2
                bx0 = max(0, int(math.floor(min(xs))) - pad)
                by0 = max(0, int(math.floor(min(ys))) - pad)
                bx1 = min(cw, int(math.ceil(max(xs))) + pad)
                by1 = min(ch, int(math.ceil(max(ys))) + pad)
                if bx1 > bx0 and by1 > by0:
                    overlay = Image.new("RGBA", (bx1 - bx0, by1 - by0), (0, 0, 0, 0))
                    od = ImageDraw.Draw(overlay, "RGBA")
                    for pts, (_, closed) in zip(t_paths, subpaths):
                        if len(pts) < 2:
                            continue
                        lpts = [(p[0] - bx0, p[1] - by0) for p in pts]
                        if closed and lpts[0] != lpts[-1]:
                            lpts.append(lpts[0])
                        if dash_arr:
                            _draw_dashed_polyline(od, lpts, s_rgba, sw_px, dash_arr)
                        else:
                            od.line(lpts, fill=s_rgba, width=sw_px, joint="curve")
                    canvas.alpha_composite(overlay, (bx0, by0))

    def _walk(elem: ET.Element, mat: tuple[float, ...], opacity: float) -> None:
        tag = _strip_ns(elem.tag)
        if tag == "defs":
            return
        cur_op = opacity * float(elem.attrib.get("opacity", "1"))
        cur_mat = _mul_mat(mat, _parse_transform(elem.attrib.get("transform")))
        a = elem.attrib

        if tag in ("svg", "g"):
            for child in elem:
                _walk(child, cur_mat, cur_op)
        elif tag == "rect":
            x = float(a.get("x", "0"))
            y = float(a.get("y", "0"))
            w = float(a.get("width", "0"))
            h = float(a.get("height", "0"))
            rx_s, ry_s = a.get("rx"), a.get("ry")
            rx = float(rx_s) if rx_s is not None else (float(ry_s) if ry_s is not None else 0.0)
            ry = float(ry_s) if ry_s is not None else rx
            if w > 0 and h > 0:
                _paint_subpaths([(_rounded_rect_pts(x, y, w, h, rx, ry), True)], a, cur_mat, cur_op)
        elif tag == "circle":
            cx, cy, r = float(a.get("cx", "0")), float(a.get("cy", "0")), float(a.get("r", "0"))
            if r > 0:
                _paint_subpaths([(_ellipse_pts(cx, cy, r, r), True)], a, cur_mat, cur_op)
        elif tag == "ellipse":
            cx, cy = float(a.get("cx", "0")), float(a.get("cy", "0"))
            rx, ry = float(a.get("rx", "0")), float(a.get("ry", "0"))
            if rx > 0 and ry > 0:
                _paint_subpaths([(_ellipse_pts(cx, cy, rx, ry), True)], a, cur_mat, cur_op)
        elif tag == "line":
            x1, y1 = float(a.get("x1", "0")), float(a.get("y1", "0"))
            x2, y2 = float(a.get("x2", "0")), float(a.get("y2", "0"))
            _paint_subpaths([([(x1, y1), (x2, y2)], False)], a, cur_mat, cur_op, fill_default="none")
        elif tag in ("polygon", "polyline"):
            nums = [float(v) for v in re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", a.get("points", ""))]
            pts = [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
            if pts:
                closed = tag == "polygon"
                _paint_subpaths([(pts, closed)], a, cur_mat, cur_op, fill_default="#000000" if closed else "none")
        elif tag == "path":
            d_str = a.get("d", "")
            if d_str:
                _paint_subpaths(_parse_path_subpaths(d_str), a, cur_mat, cur_op)

    _walk(root, base_mat, 1.0)
    out = canvas.resize((out_w, out_h), Image.Resampling.LANCZOS)
    _SVG_CACHE[key] = out
    return out


# ---------------------------------------------------------------------------
# UI 基础绘件（圆角阴影卡片、矢量图标、状态胶囊）
# ---------------------------------------------------------------------------

def draw_rounded_card(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    radius: int,
    fill: tuple[int, int, int, int],
    border: tuple[int, int, int, int] | None = None,
    shadow_alpha: int = 0,
) -> None:
    x0, y0, x1, y1 = box
    if shadow_alpha > 0:
        pad = 14
        sh = Image.new("RGBA", (x1 - x0 + pad * 2, y1 - y0 + pad * 2), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh, "RGBA")
        sd.rounded_rectangle([pad, pad + 3, x1 - x0 + pad, y1 - y0 + pad + 3], radius=radius, fill=(15, 23, 42, shadow_alpha))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=6))
        canvas.alpha_composite(sh, (x0 - pad, y0 - pad))
    ss = 2
    lw, lh = (x1 - x0) * ss, (y1 - y0) * ss
    layer = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer, "RGBA")
    ld.rounded_rectangle(
        [0, 0, lw - 1, lh - 1],
        radius=radius * ss,
        fill=fill,
        outline=border,
        width=ss if border else 0,
    )
    canvas.alpha_composite(layer.resize((x1 - x0, y1 - y0), Image.Resampling.LANCZOS), (x0, y0))


def _aa_pill(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    radius: int,
    fill: tuple[int, int, int, int],
    border: tuple[int, int, int, int] | None = None,
    border_w: int = 1,
) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        return
    ss = 2
    layer = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer, "RGBA")
    ld.rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius=radius * ss, fill=fill, outline=border, width=border_w * ss if border else 0)
    canvas.alpha_composite(layer.resize((w, h), Image.Resampling.LANCZOS), (x0, y0))


def _draw_dot(canvas: Image.Image, cx: float, cy: float, r: float, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = max(4, round(r * 2 * ss + 4))
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(im).ellipse([2, 2, s - 3, s - 3], fill=color)
    out = im.resize((max(2, round(s / ss)), max(2, round(s / ss))), Image.Resampling.LANCZOS)
    canvas.alpha_composite(out, (round(cx - out.width / 2), round(cy - out.height / 2)))


def _draw_sidebar_icon(canvas: Image.Image, x: int, y: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 14 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([4, 6, s - 5, s - 7], radius=2 * ss, outline=color, width=int(1.4 * ss))
    d.line([(4 + 4 * ss, 6), (4 + 4 * ss, s - 7)], fill=color, width=int(1.3 * ss))
    canvas.alpha_composite(im.resize((14, 14), Image.Resampling.LANCZOS), (x, y))


def _draw_chevron(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], expanded: bool = True) -> None:
    ss = 4
    s = 10 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if expanded:
        d.line([(2 * ss, 3.4 * ss), (5 * ss, 6.6 * ss), (8 * ss, 3.4 * ss)], fill=color, width=int(1.4 * ss), joint="curve")
    else:
        d.line([(3.4 * ss, 2 * ss), (6.6 * ss, 5 * ss), (3.4 * ss, 8 * ss)], fill=color, width=int(1.4 * ss), joint="curve")
    canvas.alpha_composite(im.resize((10, 10), Image.Resampling.LANCZOS), (cx - 5, cy - 5))


def _draw_plus_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.line([(s / 2, 2.2 * ss), (s / 2, s - 2.2 * ss)], fill=color, width=int(1.4 * ss))
    d.line([(2.2 * ss, s / 2), (s - 2.2 * ss, s / 2)], fill=color, width=int(1.4 * ss))
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_double_left(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    """4× AA 矢量绘制 « 收起侧栏图标（彻底杜绝缺字方框）。"""
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = int(1.35 * ss)
    for ox in (0.0, 3.6 * ss):
        d.line([(5.8 * ss + ox, 2.6 * ss), (2.6 * ss + ox, 6.0 * ss), (5.8 * ss + ox, 9.4 * ss)], fill=color, width=w, joint="curve")
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_check_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], size: int = 11) -> None:
    """4× AA 矢量绘制 ✓ 对勾图标。"""
    ss = 4
    s = size * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.line(
        [(s * 0.18, s * 0.54), (s * 0.41, s * 0.77), (s * 0.84, s * 0.26)],
        fill=color,
        width=max(2, int(size * 0.15 * ss)),
        joint="curve",
    )
    canvas.alpha_composite(im.resize((size, size), Image.Resampling.LANCZOS), (round(cx - size / 2), round(cy - size / 2)))


def _draw_prompt_chevron(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], size: int = 12) -> None:
    """4× AA 矢量绘制终端 ❯ 提示符右尖角。"""
    ss = 4
    s = size * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.line(
        [(s * 0.28, s * 0.18), (s * 0.72, s * 0.50), (s * 0.28, s * 0.82)],
        fill=color,
        width=max(2, int(size * 0.16 * ss)),
        joint="curve",
    )
    canvas.alpha_composite(im.resize((size, size), Image.Resampling.LANCZOS), (round(cx - size / 2), round(cy - size / 2)))


def _draw_split_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    """4× AA 矢量绘制分屏按钮图标。"""
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(1.15 * ss))
    d.rounded_rectangle([1.5 * ss, 2.0 * ss, 10.5 * ss, 10.0 * ss], radius=1.8 * ss, outline=color, width=w)
    d.line([(6.0 * ss, 2.0 * ss), (6.0 * ss, 10.0 * ss)], fill=color, width=w)
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_close_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    """4× AA 矢量绘制 × 关闭按钮图标。"""
    ss = 4
    s = 11 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(1.2 * ss))
    d.line([(2.5 * ss, 2.5 * ss), (8.5 * ss, 8.5 * ss)], fill=color, width=w)
    d.line([(8.5 * ss, 2.5 * ss), (2.5 * ss, 8.5 * ss)], fill=color, width=w)
    canvas.alpha_composite(im.resize((11, 11), Image.Resampling.LANCZOS), (cx - 5, cy - 5))


# ---------------------------------------------------------------------------
# 主题与完全虚构演示数据
# ---------------------------------------------------------------------------

def load_palette(tone: str) -> dict[str, tuple[int, int, int, int]]:
    theme_data = json.loads((THEMES_DIR / f"studio-cn-{tone}.json").read_text(encoding="utf-8"))
    c = theme_data["colors"]
    return {
        "bg": hex_rgba(theme_data["background"]),
        "fg": hex_rgba(theme_data["foreground"]),
        "chrome": hex_rgba(c["chrome"]),
        "canvas": hex_rgba(c["canvas"]),
        "surface": hex_rgba(c["surface"]),
        "raised": hex_rgba(c["raised"]),
        "border": hex_rgba(c["border"]),
        "selected": hex_rgba(c["selected"]),
        "hover": hex_rgba(c["hover"]),
        "muted": hex_rgba(c["muted"]),
        "dim": hex_rgba(c["dim"]),
        "accent": hex_rgba(c["accent"]),
        "accent_fg": hex_rgba(c["accent_foreground"]),
        "working": hex_rgba(c["working"]),
        "blocked": hex_rgba(c["blocked"]),
        "done": hex_rgba(c["done"]),
        "idle": hex_rgba(c["idle"]),
        "warn": hex_rgba("#D97706" if tone == "light" else "#FBBF24"),
        "sel_border": hex_rgba("#BFDBFE" if tone == "light" else "#2A4D78"),
        "term_muted": hex_rgba("#6B7280" if tone == "light" else "#94A3B8"),
        "diff_del_bg": hex_rgba("#FEF2F2" if tone == "light" else "#311B20"),
        "diff_del_fg": hex_rgba("#B91C1C" if tone == "light" else "#FCA5A5"),
        "diff_add_bg": hex_rgba("#ECFDF5" if tone == "light" else "#122B24"),
        "diff_add_fg": hex_rgba("#047857" if tone == "light" else "#6EE7B7"),
        "syn_kw": hex_rgba("#7C3AED" if tone == "light" else "#C4B5FD"),
        "syn_fn": hex_rgba("#2563EB" if tone == "light" else "#7DD3FC"),
        "syn_str": hex_rgba("#059669" if tone == "light" else "#86EFAC"),
        "syn_num": hex_rgba("#D97706" if tone == "light" else "#FDE68A"),
    }


DEMO_GROUPS: list[dict[str, Any]] = [
    {
        "name": "云账单引擎",
        "color": "#2563EB",
        "active": True,
        "sessions": [
            {"id": 0, "title": "对账索引重构", "agent": "Claude", "state": "working", "elapsed": "12m", "active": True},
            {"id": 4, "title": "迁移脚本确认", "agent": "Kimi", "state": "needs", "elapsed": "2m"},
            {"id": 1, "title": "分片单测回归", "agent": "Codex", "state": "done", "elapsed": "6m"},
        ],
    },
    {
        "name": "星图网关",
        "color": "#0EA5E9",
        "sessions": [
            {"id": 2, "title": "限流规则灰度", "agent": "Gemini", "state": "working", "elapsed": "8m"},
            {"id": 3, "title": "发布前审批", "agent": "Claude", "state": "approve", "elapsed": "4m"},
            {"id": 6, "title": "TLS 证书巡检", "agent": "Codex", "state": "idle", "elapsed": "19m"},
        ],
    },
    {
        "name": "灵犀助手",
        "color": "#8B5CF6",
        "sessions": [
            {"id": 8, "title": "多轮上下文压缩", "agent": "Gemini", "state": "working", "elapsed": "15m"},
            {"id": 7, "title": "工具调用基准测试", "agent": "Kimi", "state": "done", "elapsed": "11m"},
        ],
    },
    {
        "name": "研发基建",
        "color": "#10B981",
        "sessions": [
            {"id": 5, "title": "构建缓存优化", "agent": "Codex", "state": "working", "elapsed": "9m"},
            {"id": 10, "title": "发布流水线清理", "agent": "Claude", "state": "done", "elapsed": "23m"},
            {"id": 12, "title": "文档站暗色适配", "agent": "Gemini", "state": "idle", "elapsed": "31m"},
        ],
    },
]


# ---------------------------------------------------------------------------
# 顶部 40px 栏、左侧 236px 空间会话树、中间主终端
# ---------------------------------------------------------------------------

def render_topbar(canvas: Image.Image, p: dict[str, tuple[int, int, int, int]], tone: str, dock_active: str, orient_label: str) -> None:
    d = ImageDraw.Draw(canvas, "RGBA")
    d.rectangle([0, 0, W_OUT, 40], fill=p["chrome"])
    d.line([(0, 39), (W_OUT, 39)], fill=p["border"], width=1)

    # macOS 交通灯
    for cx, col in ((22, "#FF5F57"), (42, "#FEBC2E"), (62, "#28C840")):
        _draw_dot(canvas, cx, 20, 6.0, hex_rgba(col))

    # 左侧空间树开关按钮（激活态）
    _aa_pill(canvas, (80, 8, 104, 32), 7, p["selected"], p["accent"], 1)
    _draw_sidebar_icon(canvas, 85, 13, p["accent"])

    # 中段状态汇总胶囊（居中拖拽友好）
    chips = [
        (p["working"], "开发中 4", hex_rgba("#EFF6FF" if tone == "light" else "#16263D"), hex_rgba("#DBEAFE" if tone == "light" else "#1F3B5C")),
        (p["blocked"], "等你回 2", hex_rgba("#FEF2F2" if tone == "light" else "#311A21"), hex_rgba("#FECACA" if tone == "light" else "#582734")),
        (p["done"], "已完成 3", hex_rgba("#ECFDF5" if tone == "light" else "#122B24"), hex_rgba("#A7F3D0" if tone == "light" else "#1D4D3F")),
    ]
    chip_ws = [round(measure_mixed(lbl, 12, bold=True) + 30) for _, lbl, _, _ in chips]
    total_cw = sum(chip_ws) + 8 * (len(chips) - 1)
    cx = (W_OUT - total_cw) // 2 - 40
    for (dot_c, lbl, bg_c, bd_c), cw in zip(chips, chip_ws):
        _aa_pill(canvas, (cx, 8, cx + cw, 32), 12, bg_c, bd_c, 1)
        _draw_dot(canvas, cx + 11, 20, 3.5, dot_c)
        draw_mixed_text(d, (cx + 20, 13), lbl, 12, p["fg"], bold=True)
        cx += cw + 8

    # 右侧控制集群：停靠切换组 + 方向标签 + 虚构账号额度胶囊
    rx = W_OUT - 14
    # 账号额度胶囊（完全虚构：S 5h 42%）
    acct_lbl = "5h 42%"
    aw = round(measure_mixed(acct_lbl, 12, bold=True, mono=True) + 38)
    _aa_pill(canvas, (rx - aw, 8, rx, 32), 12, p["surface"], p["border"], 1)
    _aa_pill(canvas, (rx - aw + 4, 11, rx - aw + 22, 29), 9, p["selected"], None)
    draw_mixed_text(d, (rx - aw + 9, 13), "S", 11, p["accent"], bold=True)
    draw_mixed_text(d, (rx - aw + 27, 13), acct_lbl, 11, p["fg"], bold=True, mono=True)
    rx -= aw + 8

    # 方向标签胶囊
    ow = round(measure_mixed(orient_label, 11, bold=True) + 20)
    _aa_pill(canvas, (rx - ow, 8, rx, 32), 8, p["surface"], p["border"], 1)
    draw_mixed_text(d, (rx - ow + 10, 13), orient_label, 11, p["muted"], bold=True)
    rx -= ow + 8

    # 四态停靠切换胶囊组：右侧 / 底部 / 浮窗 / 隐
    dock_opts = [("right", "右侧"), ("bottom", "底部"), ("pip", "浮窗"), ("hidden", "隐")]
    widths = [round(measure_mixed(lbl, 11, bold=(oid == dock_active)) + 18) for oid, lbl in dock_opts]
    gw = sum(widths) + 4
    gx = rx - gw
    _aa_pill(canvas, (gx, 8, rx, 32), 8, p["surface"], p["border"], 1)
    px = gx + 2
    for (oid, lbl), w_i in zip(dock_opts, widths):
        if oid == dock_active:
            _aa_pill(canvas, (px, 10, px + w_i, 30), 6, p["selected"], p["sel_border"], 1)
            draw_mixed_text(d, (px + 9, 13), lbl, 11, p["accent"], bold=True)
        else:
            draw_mixed_text(d, (px + 9, 13), lbl, 11, p["muted"], bold=False)
        px += w_i


def render_spaces_rail(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    p: dict[str, tuple[int, int, int, int]],
    tone: str,
) -> None:
    x0, y0, x1, y1 = box
    draw_rounded_card(canvas, box, 10, p["surface"], p["border"], shadow_alpha=10 if tone == "light" else 35)
    d = ImageDraw.Draw(canvas, "RGBA")

    # 顶栏 36px：空间与会话 + 4 / 11 + + + «
    d.line([(x0 + 1, y0 + 36), (x1 - 1, y0 + 36)], fill=p["border"], width=1)
    draw_mixed_text(d, (x0 + 12, y0 + 11), "空间与会话", 12, p["fg"], bold=True)
    badge = "4 / 11"
    bw = round(measure_mixed(badge, 10, bold=True, mono=True) + 10)
    _aa_pill(canvas, (x0 + 82, y0 + 10, x0 + 82 + bw, y0 + 26), 4, p["raised"], None)
    draw_mixed_text(d, (x0 + 87, y0 + 12), badge, 10, p["muted"], bold=True, mono=True)
    _draw_plus_icon(canvas, x1 - 36, y0 + 18, p["muted"])
    _draw_double_left(canvas, x1 - 16, y0 + 18, p["muted"])

    state_color = {
        "working": p["working"],
        "needs": p["blocked"],
        "approve": p["warn"],
        "done": p["done"],
        "idle": p["idle"],
    }
    agent_colors = {
        "Claude": (hex_rgba("#2563EB" if tone == "light" else "#60A5FA"), hex_rgba("#EFF6FF" if tone == "light" else "#17253B")),
        "Codex": (hex_rgba("#059669" if tone == "light" else "#34D399"), hex_rgba("#ECFDF5" if tone == "light" else "#112921")),
        "Gemini": (hex_rgba("#7C3AED" if tone == "light" else "#C4B5FD"), hex_rgba("#F5F3FF" if tone == "light" else "#231B3B")),
        "Kimi": (hex_rgba("#D97706" if tone == "light" else "#FBBF24"), hex_rgba("#FFFBEB" if tone == "light" else "#2E2312")),
    }

    cy = y0 + 44
    for g in DEMO_GROUPS:
        # 空间分组头
        _draw_chevron(canvas, x0 + 15, cy + 12, p["muted"], expanded=True)
        _draw_dot(canvas, x0 + 28, cy + 12, 3.6, hex_rgba(g["color"]))
        draw_mixed_text(d, (x0 + 38, cy + 5), g["name"], 12, p["fg"], bold=True)
        cnt_s = str(len(g["sessions"]))
        cw = measure_mixed(cnt_s, 10, mono=True)
        draw_mixed_text(d, (x1 - 14 - cw, cy + 6), cnt_s, 10, p["dim"], mono=True)
        cy += 27

        for sess in g["sessions"]:
            row_h = 46
            is_act = bool(sess.get("active"))
            if is_act:
                _aa_pill(canvas, (x0 + 6, cy, x1 - 6, cy + row_h - 4), 8, p["selected"], p["sel_border"], 1)
            # 真实 3D 莫兰迪圆角头像（28×28）
            fp = FACES_DIR / f"{sess['id']}.png"
            if fp.exists():
                with Image.open(fp) as fav:
                    av = fav.convert("RGBA").resize((28, 28), Image.Resampling.LANCZOS)
                canvas.alpha_composite(av, (x0 + 15, cy + 7))
            # 状态小圆点（叠在头像右下角带 1px 描边环）
            ring_col = p["selected"] if is_act else p["surface"]
            _draw_dot(canvas, x0 + 41, cy + 32, 5.2, ring_col)
            _draw_dot(canvas, x0 + 41, cy + 32, 3.5, state_color[sess["state"]])

            # 会话标题（第 1 行）
            tx = x0 + 51
            draw_mixed_text(d, (tx, cy + 5), sess["title"], 12, p["fg"], bold=is_act)
            # 右侧耗时
            ew = measure_mixed(sess["elapsed"], 10, mono=True)
            draw_mixed_text(d, (x1 - 13 - ew, cy + 6), sess["elapsed"], 10, p["dim"], mono=True)

            # 第 2 行：Agent 标签胶囊 + 简洁状态文字
            ag_fg, ag_bg = agent_colors[sess["agent"]]
            aw = round(measure_mixed(sess["agent"], 9, bold=True) + 10)
            _aa_pill(canvas, (tx, cy + 23, tx + aw, cy + 37), 4, ag_bg, None)
            draw_mixed_text(d, (tx + 5, cy + 24), sess["agent"], 9, ag_fg, bold=True)
            st_lbl = {"working": "开发中", "needs": "等你回", "approve": "待审批", "done": "已完成", "idle": "空闲"}[sess["state"]]
            st_fg = state_color[sess["state"]] if sess["state"] in ("needs", "approve", "done") else p["muted"]
            draw_mixed_text(d, (tx + aw + 6, cy + 24), st_lbl, 10, st_fg)
            cy += row_h
        cy += 10

    # 底部极简提示条
    foot_y = y1 - 38
    if foot_y > cy + 6:
        d.line([(x0 + 12, foot_y), (x1 - 12, foot_y)], fill=p["border"], width=1)
        draw_mixed_text(d, (x0 + 14, foot_y + 12), "Ctrl+Opt+S 切换侧栏", 10, p["dim"], mono=True)


def render_terminal_pane(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    p: dict[str, tuple[int, int, int, int]],
    tone: str,
    compact: bool = False,
) -> None:
    x0, y0, x1, y1 = box
    draw_rounded_card(canvas, box, 10, p["bg"], p["border"], shadow_alpha=10 if tone == "light" else 35)
    # 聚焦蓝描边（忠实复刻 layouts/studio-cn.json focus: { width: 2, color: accent }）
    ss = 2
    border_layer = Image.new("RGBA", ((x1 - x0) * ss, (y1 - y0) * ss), (0, 0, 0, 0))
    ImageDraw.Draw(border_layer).rounded_rectangle(
        [0, 0, (x1 - x0) * ss - 1, (y1 - y0) * ss - 1],
        radius=10 * ss,
        outline=p["accent"],
        width=int(1.6 * ss),
    )
    canvas.alpha_composite(border_layer.resize((x1 - x0, y1 - y0), Image.Resampling.LANCZOS), (x0, y0))

    d = ImageDraw.Draw(canvas, "RGBA")

    # 28px Pane 顶栏
    hdr_h = 32
    d.line([(x0 + 1, y0 + hdr_h), (x1 - 1, y0 + hdr_h)], fill=p["border"], width=1)
    _aa_pill(canvas, (x0 + 10, y0 + 7, x0 + 40, y0 + 25), 5, p["selected"], None)
    draw_mixed_text(d, (x0 + 15, y0 + 10), "CLD", 10, p["accent"], bold=True, mono=True)
    title_str = "云账单引擎 · 对账索引重构"
    draw_mixed_text(d, (x0 + 48, y0 + 9), title_str, 12, p["fg"], bold=True)
    bx_branch = x0 + 48 + round(measure_mixed(title_str, 12, bold=True)) + 12
    bw = round(measure_mixed("feat/ledger-idx", 10, mono=True) + 14)
    _aa_pill(canvas, (bx_branch, y0 + 7, bx_branch + bw, y0 + 25), 5, p["raised"], p["border"], 1)
    draw_mixed_text(d, (bx_branch + 7, y0 + 10), "feat/ledger-idx", 10, p["muted"], mono=True)
    # 右上角简洁矢量窗口控制图标
    _draw_split_icon(canvas, x1 - 36, y0 + 16, p["dim"])
    _draw_close_icon(canvas, x1 - 18, y0 + 16, p["dim"])

    # 终端内容（完全虚构 ~/projects/cloud-billing）
    tx = x0 + 22
    ty = y0 + hdr_h + (16 if compact else 22)
    lh = 23 if compact else 26
    fs = 12 if compact else 13

    # 命令提示行
    draw_mixed_text(d, (tx, ty), "~/projects/cloud-billing", fs, p["term_muted"], mono=True)
    px = tx + measure_mixed("~/projects/cloud-billing  ", fs, mono=True)
    draw_mixed_text(d, (px, ty), "main → feat/ledger-idx", fs, p["syn_fn"], mono=True)
    px2 = px + measure_mixed("main → feat/ledger-idx  ·  ", fs, mono=True)
    draw_mixed_text(d, (px2, ty), "claude-opus-4", fs, p["syn_kw"], mono=True)
    ty += lh + 6

    # Task 标题
    _draw_dot(canvas, tx + 5, ty + 8, 3.8, p["accent"])
    draw_mixed_text(d, (tx + 16, ty), "Task  ", fs, p["fg"], bold=True, mono=True)
    draw_mixed_text(d, (tx + 16 + measure_mixed("Task  ", fs, bold=True, mono=True), ty), "重构对账批处理分片索引与幂等写回流水", fs, p["fg"], bold=True)
    ty += lh + 8

    # 代码 Diff 块
    diff_lines = [
        ("ctx", "  142   const rows = await db.query(\"SELECT * FROM ledger WHERE batch_id = ?\", [id]);"),
        ("del", "- 143   const idx = rows.filter((r) => r.status === \"PENDING\");"),
        ("add", "+ 143   const rows = await db.query("),
        ("add", "+ 144     \"SELECT id, amount_cents, status FROM ledger USE INDEX (idx_batch_status)\","),
        ("add", "+ 145     [id, \"PENDING\"]"),
        ("add", "+ 146   );"),
        ("add", "+ 147   return reconcileChunk(rows, { strictIdempotency: true, currency: \"CNY\" });"),
    ]
    diff_h = len(diff_lines) * (lh - 1) + 14
    _aa_pill(canvas, (tx - 6, ty - 6, x1 - 22, ty + diff_h - 6), 8, p["raised"], p["border"], 1)
    dy = ty + 2
    for kind, line in diff_lines:
        if kind == "del":
            d.rectangle([tx - 4, dy - 2, x1 - 24, dy + lh - 5], fill=p["diff_del_bg"])
            draw_mixed_text(d, (tx + 4, dy), line, fs - 1, p["diff_del_fg"], mono=True)
        elif kind == "add":
            d.rectangle([tx - 4, dy - 2, x1 - 24, dy + lh - 5], fill=p["diff_add_bg"])
            draw_mixed_text(d, (tx + 4, dy), line, fs - 1, p["diff_add_fg"], mono=True)
        else:
            draw_mixed_text(d, (tx + 4, dy), line, fs - 1, p["term_muted"], mono=True)
        dy += lh - 1
    ty += diff_h + (8 if compact else 14)

    # 运行验证与性能指标（使用 4× AA 矢量 ✓ 对勾图标，彻底杜绝缺字方框）
    checks = [
        ("check", p["done"], "bun test tests/reconcile.test.ts  ", "42/42 passed", " (38ms)"),
        ("check", p["done"], "sqlfluff lint migrations/idx_batch_status.sql  ", "0 warnings", ""),
        ("dot", p["accent"], "bench ledger-100k  ", "p99 412ms → 34ms  (-91.7%)", ""),
    ]
    for kind, mcol, prefix, hi, tail in checks:
        if ty + lh > y1 - (92 if compact else 112):
            break
        if kind == "check":
            _draw_check_icon(canvas, tx + 6, ty + 8, mcol, size=12)
        else:
            _draw_dot(canvas, tx + 6, ty + 8, 3.6, mcol)
        cx = tx + 20
        draw_mixed_text(d, (cx, ty), prefix, fs - 1, p["fg"], mono=True)
        cx += measure_mixed(prefix, fs - 1, mono=True)
        draw_mixed_text(d, (cx, ty), hi, fs - 1, mcol, bold=True, mono=True)
        if tail:
            cx += measure_mixed(hi, fs - 1, bold=True, mono=True)
            draw_mixed_text(d, (cx, ty), tail, fs - 1, p["term_muted"], mono=True)
        ty += lh

    ty += 6 if compact else 14

    # 协作确认条（展示真实人机协同）
    if ty + 48 < y1 - 36:
        bar_box = (tx - 6, ty, x1 - 22, ty + 46)
        bar_bg = hex_rgba("#EFF6FF" if tone == "light" else "#16243B")
        _aa_pill(canvas, bar_box, 8, bar_bg, p["sel_border"], 1)
        _draw_dot(canvas, tx + 10, ty + 23, 4.0, p["blocked"])
        draw_mixed_text(d, (tx + 22, ty + 16), "唐糖（Kimi CLI）等待确认：", fs - 1, p["fg"], bold=True)
        draw_mixed_text(d, (tx + 22 + measure_mixed("唐糖（Kimi CLI）等待确认：", fs - 1, bold=True), ty + 16), "是否将 idx_batch_status 迁移脚本应用到预发环境？", fs - 1, p["muted"])
        btn_x1 = x1 - 32
        btn_x0 = btn_x1 - 86
        _aa_pill(canvas, (btn_x0, ty + 10, btn_x1, ty + 36), 6, p["accent"], None)
        btn_txt = "Enter 执行"
        btw = measure_mixed(btn_txt, 11, bold=True)
        draw_mixed_text(d, (btn_x0 + (86 - btw) / 2, ty + 17), btn_txt, 11, p["accent_fg"], bold=True)
        ty += 60

    # 非紧凑模式追加精简变更摘要卡片（填充留白、提升真实研发氛围）
    if not compact and ty + 168 < y1 - 44:
        stat_box = (tx - 6, ty, x1 - 22, ty + 132)
        _aa_pill(canvas, stat_box, 8, p["raised"], p["border"], 1)
        draw_mixed_text(d, (tx + 8, ty + 11), "本轮变更摘要", 11, p["fg"], bold=True)
        r_sum = "3 files changed · +28 -9"
        rsw = measure_mixed(r_sum, 10, mono=True)
        draw_mixed_text(d, (x1 - 34 - rsw, ty + 12), r_sum, 10, p["dim"], mono=True)
        d.line([(tx + 6, ty + 32), (x1 - 34, ty + 32)], fill=p["border"], width=1)
        file_rows = [
            ("src/billing/reconcile.ts", "+11  -6", "索引查询下推 + 幂等键校验"),
            ("migrations/idx_batch_status.sql", "+10  -0", "新增联合索引 idx_batch_status"),
            ("tests/reconcile.test.ts", "+7   -3", "补齐分片回放与边界断言"),
        ]
        fy = ty + 42
        for fname, fstat, fdesc in file_rows:
            _draw_dot(canvas, tx + 14, fy + 8, 3.0, p["done"])
            draw_mixed_text(d, (tx + 24, fy), fname, 11, p["syn_fn"], mono=True)
            draw_mixed_text(d, (tx + 272, fy), fstat, 11, p["done"], mono=True)
            draw_mixed_text(d, (tx + 356, fy), fdesc, 11, p["muted"])
            fy += 28
        ty += 150

    # 输入光标行（矢量 ❯ 提示符，零缺字方框）
    if ty + 24 < y1 - 12:
        _draw_prompt_chevron(canvas, tx + 5, ty + 11, p["accent"], size=13)
        d.rectangle([tx + 20, ty + 2, tx + 29, ty + 20], fill=p["accent"])
        draw_mixed_text(d, (tx + 38, ty + 4), "按 Shift+Tab 切换工作模式 · Ctrl+Opt+D 切换办公室停靠", fs - 2, p["dim"])

    # 底部右侧极简性能/分支摘要（非紧凑模式）
    if not compact:
        info_y = y1 - 34
        d.line([(x0 + 16, info_y - 6), (x1 - 16, info_y - 6)], fill=p["border"], width=1)
        draw_mixed_text(d, (tx, info_y), "UTF-8  ·  LF  ·  TypeScript  ·  24 角色已就绪 (people-3d-v2)", 10, p["dim"], mono=True)
        r_txt = "Ln 147, Col 68"
        rw = measure_mixed(r_txt, 10, mono=True)
        draw_mixed_text(d, (x1 - 22 - rw, info_y), r_txt, 10, p["dim"], mono=True)


# ---------------------------------------------------------------------------
# 真实 SVG + 3D 盲盒人物现代研发室渲染器（右侧竖版 & 底部超宽）
# ---------------------------------------------------------------------------

def _load_scene_module(filename: str) -> dict[str, Any]:
    txt = (REPO_ROOT / "mods" / "studio-office" / filename).read_text(encoding="utf-8")
    m = re.search(r"export default (\{.*\});", txt, re.S)
    if not m:
        raise RuntimeError(f"无法解析 {filename}")
    return json.loads(m.group(1))


def _world(scene: dict[str, Any], c: float, i: float, z: float = 0.0) -> tuple[float, float]:
    pr = scene["proj"]
    return (
        c * pr["cx"] + i * pr["ix"] - scene["room"][0],
        c * pr["cy"] + i * pr["iy"] - z * scene["T"] - scene["room"][1],
    )


def _draw_office_bubble(
    canvas: Image.Image,
    tip_x: float,
    tip_y: float,
    text: str,
    kind: str,
    tone: str,
    stage_w: int,
    min_y: int = 36,
) -> None:
    """绘制清晰锐利的状态气泡（带圆角、微阴影、三角小尾尖与语义色前缀）。"""
    styles = {
        "needs": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#FCA5A5" if tone == "light" else "#9F3B4A"), hex_rgba("#DC2626" if tone == "light" else "#FB7185"), "!"),
        "ask": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#FCD34D" if tone == "light" else "#8A6620"), hex_rgba("#D97706" if tone == "light" else "#FBBF24"), "?"),
        "done": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#86EFAC" if tone == "light" else "#20694E"), hex_rgba("#059669" if tone == "light" else "#34D399"), "✓"),
        "working": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.95), hex_rgba("#BFDBFE" if tone == "light" else "#284B78"), hex_rgba("#2563EB" if tone == "light" else "#38BDF8"), "●"),
    }
    bg, bd, fg, glyph = styles[kind]
    fsize = 10
    tw = measure_mixed(text, fsize, bold=(kind in ("needs", "ask")))
    bw = round(tw + 26)
    bh = 21
    bx0 = round(max(6, min(stage_w - bw - 6, tip_x - bw / 2)))
    by1 = round(max(min_y + bh, tip_y - 6))
    by0 = by1 - bh
    bx1 = bx0 + bw

    # 柔影 + 气泡框
    _aa_pill(canvas, (bx0 + 1, by0 + 2, bx1 + 1, by1 + 2), 10, (15, 23, 42, 26 if tone == "light" else 75), None)
    _aa_pill(canvas, (bx0, by0, bx1, by1), 10, bg, bd, 1)

    # 尾尖
    tx = max(bx0 + 10, min(bx1 - 10, round(tip_x)))
    td = ImageDraw.Draw(canvas, "RGBA")
    td.polygon([(tx - 4, by1 - 1), (tx + 4, by1 - 1), (tx, by1 + 5)], fill=bg)
    td.line([(tx - 4, by1), (tx, by1 + 5), (tx + 4, by1)], fill=bd, width=1)

    # 语义标识与文字（done 用矢量对勾图标，杜绝缺字方框）
    if glyph == "✓":
        _draw_check_icon(canvas, bx0 + 12, by0 + 10, fg, size=10)
    elif glyph == "●":
        _draw_dot(canvas, bx0 + 11, by0 + 10.5, 2.8, fg)
    else:
        draw_mixed_text(td, (bx0 + 9, by0 + 5), glyph, fsize, fg, bold=True)
    text_col = hex_rgba("#111827" if tone == "light" else "#F1F5F9")
    draw_mixed_text(td, (bx0 + 19, by0 + 5), text, fsize, text_col, bold=(kind in ("needs", "ask")))


def _draw_office_stage(
    scene: dict[str, Any],
    tone: str,
    stage_w: int,
    stage_h: int,
    cast_placements: list[dict[str, Any]],
    mode: str,
    dock_chips: list[tuple[str, str, str]],
) -> Image.Image:
    """
    渲染真实 SVG 房间 + 全套家具道具 + 真实 people-3d-v2 3D 盲盒人物（含坐姿打字、四向走路、喝咖啡、招手、欢呼）
    """
    rw = scene["room"][2] - scene["room"][0]
    rh = scene["room"][3] - scene["room"][1]
    vx0 = scene["view"][0] - scene["room"][0]
    vy0 = scene["view"][1] - scene["room"][1]
    vx1 = scene["view"][2] - scene["room"][0]
    vy1 = scene["view"][3] - scene["room"][1]
    vw, vh = vx1 - vx0, vy1 - vy0

    # 0° 全幅满铺无缝延展
    scale_x = stage_w / vw
    scale_y = stage_h / vh
    if mode == "portrait":
        # 按宽度完整铺满（保留左右全部桌岛/绿植/自行车/滑板零裁切），上下以房间壁色/地板色无缝延展
        scale = scale_x
    else:
        # 底部 4:1 超宽全景长廊：按宽度满铺并微微居中裁剪多余上下边距，左右两端零白边
        scale = max(scale_x, scale_y)
        if vh * scale > stage_h * 1.18:
            scale = scale_x

    ox = (stage_w - vw * scale) * 0.5 - vx0 * scale
    if mode == "portrait":
        # 竖版房间居中偏下放置（顶部留出窗景天际无缝延展区，底部贴合地板延展）
        oy = 32 + (stage_h - 32 - vh * scale) * 0.42 - vy0 * scale
    else:
        oy = 32 + (stage_h - 32 - vh * scale) * 0.5 - vy0 * scale

    bg_fill = hex_rgba("#E4E8EF" if tone == "light" else "#121722")
    stage = Image.new("RGBA", (stage_w, stage_h), bg_fill)
    art_tone = ART_DIR / tone

    # 1. 房间底图（真实 room-portrait.svg / room-wide.svg）
    room_svg = art_tone / f"{scene['roomSprite']}.svg"
    room_img = render_svg_to_image(room_svg, max(4, round(rw * scale)), max(4, round(rh * scale)), supersample=2)

    # 竖版/超宽背景无缝色带延展（彻底消除上下/左右空白死边）
    rx0, ry0 = round(ox), round(oy)
    if mode == "portrait":
        # 取顶部有效墙/窗色条与底部地板色条垂直平铺填满整个舞台高度
        top_fill = hex_rgba("#DDE7F2" if tone == "light" else "#111A2B")
        bot_fill = hex_rgba("#D8DEE6" if tone == "light" else "#1D2432")
        sd_bg = ImageDraw.Draw(stage, "RGBA")
        wall_split = max(0, min(stage_h, ry0 + round(room_img.height * 0.12)))
        sd_bg.rectangle([0, 0, stage_w, wall_split], fill=top_fill)
        sd_bg.rectangle([0, wall_split, stage_w, stage_h], fill=bot_fill)
        # 地板延伸极淡网格接缝（增强无缝沉浸感）
        grid_c = hex_rgba("#C8D0DC" if tone == "light" else "#263042", 0.45)
        for gx in range(0, stage_w, 42):
            sd_bg.line([(gx, max(0, ry0 + room_img.height - 20)), (gx, stage_h)], fill=grid_c, width=1)
        for gy in range(max(0, ry0 + room_img.height - 4), stage_h, 28):
            sd_bg.line([(0, gy), (stage_w, gy)], fill=grid_c, width=1)
        # 左右两侧若极小缝隙（<2px）直接平铺
        if ry0 > 0:
            # 轻柔顶部窗景天空渐变（与 room-portrait.svg 顶边色完美衔接）
            for y in range(0, ry0 + 2):
                t = y / max(1, ry0 + 1)
                if tone == "light":
                    col = (round(220 + 24 * t), round(232 + 16 * t), round(246 + 6 * t), 255)
                else:
                    col = (round(12 + 8 * t), round(18 + 11 * t), round(32 + 16 * t), 255)
                sd_bg.line([(0, y), (stage_w, y)], fill=col, width=1)
    else:
        sd_bg = ImageDraw.Draw(stage, "RGBA")
        top_fill = hex_rgba("#E4EBF4" if tone == "light" else "#121A2A")
        sd_bg.rectangle([0, 0, stage_w, stage_h], fill=top_fill)

    stage.alpha_composite(room_img, (rx0, ry0))

    # 2. 收集全部 drawables 并按 depth 严格排序（完全忠实复刻 place.js）
    drawables: list[dict[str, Any]] = []
    occupied_islands = {item["island"] for item in cast_placements if "island" in item}

    for idx, is_ in enumerate(scene["islands"]):
        sname = f"island-{idx}" if idx in occupied_islands else "island-idle"
        bb = scene["sprites"][sname]
        wx, wy = _world(scene, is_["c"], is_["i"], 0)
        drawables.append({
            "kind": "svg",
            "name": sname,
            "x": wx + bb[0],
            "y": wy + bb[1],
            "w": bb[2] - bb[0],
            "h": bb[3] - bb[1],
            "key": is_["i"] + scene["ID"] / 2,
        })

    for d_idx, desk in enumerate(scene["desks"]):
        if desk["side"] == "far":
            bb = scene["sprites"]["chair-far"]
            wx, wy = _world(scene, desk["c"], desk["i"], 0)
            drawables.append({
                "kind": "svg", "name": "chair-far",
                "x": wx + bb[0], "y": wy + bb[1], "w": bb[2] - bb[0], "h": bb[3] - bb[1],
                "key": desk["i"] - 0.05,
            })
        else:
            bb_s = scene["sprites"]["chair-seat"]
            bb_b = scene["sprites"]["chair-back-near"]
            wx, wy = _world(scene, desk["c"], desk["i"], 0)
            drawables.append({
                "kind": "svg", "name": "chair-seat",
                "x": wx + bb_s[0], "y": wy + bb_s[1], "w": bb_s[2] - bb_s[0], "h": bb_s[3] - bb_s[1],
                "key": desk["i"] - 0.05,
            })
            drawables.append({
                "kind": "svg", "name": "chair-back-near",
                "x": wx + bb_b[0], "y": wy + bb_b[1], "w": bb_b[2] - bb_b[0], "h": bb_b[3] - bb_b[1],
                "key": desk["i"] + 0.30,
            })

    for dec in scene["decor"]:
        bb = scene["sprites"][dec["s"]]
        wx, wy = _world(scene, dec["c"], dec["i"], dec.get("z", 0))
        drawables.append({
            "kind": "svg", "name": dec["s"],
            "x": wx + bb[0], "y": wy + bb[1], "w": bb[2] - bb[0], "h": bb[3] - bb[1],
            "key": dec["key"],
        })

    # 人物 & 亮屏 & 阴影/光晕 & 状态气泡
    bubbles: list[dict[str, Any]] = []
    for item in cast_placements:
        pid = item["id"]
        pose = item["pose"]
        if "desk" in item:
            desk = scene["desks"][item["desk"]]
            c, i, z = desk["c"], desk["i"], 0.0
            is_obj = scene["islands"][desk["island"]]
            # 工位打字开启亮屏 screen-on.svg
            if desk["side"] == "near":
                bb_scr = scene["sprites"]["screen-on"]
                sx_w, sy_w = _world(scene, is_obj["c"] + desk["sc"], is_obj["i"], 0)
                drawables.append({
                    "kind": "svg", "name": "screen-on",
                    "x": sx_w + bb_scr[0], "y": sy_w + bb_scr[1],
                    "w": bb_scr[2] - bb_scr[0], "h": bb_scr[3] - bb_scr[1],
                    "key": is_obj["i"] + scene["ID"] / 2 + 0.01,
                })
        else:
            c, i, z = item["c"], item["i"], item.get("z", 0.0)

        fx, fy = _world(scene, c, i, z)
        bb_p = scene["people"]
        depth_k = item.get("key", i)

        # 地板柔影 / 红色求助光晕
        if item.get("halo"):
            h_bb = scene["fx"]["halo"]
            drawables.append({
                "kind": "svg_fx", "name": "halo",
                "x": fx + h_bb[0], "y": fy + h_bb[1], "w": h_bb[2] - h_bb[0], "h": h_bb[3] - h_bb[1],
                "key": depth_k - 0.002,
            })
        if item.get("shadow", not pose.startswith(("sit", "back", "cup"))):
            sh_bb = scene["fx"]["shadow"]
            drawables.append({
                "kind": "svg_fx", "name": "shadow",
                "x": fx + sh_bb[0], "y": fy + sh_bb[1], "w": sh_bb[2] - sh_bb[0], "h": sh_bb[3] - sh_bb[1],
                "key": depth_k - 0.001,
            })

        drawables.append({
            "kind": "person",
            "id": pid,
            "pose": pose,
            "x": fx + bb_p[0],
            "y": fy + bb_p[1],
            "w": bb_p[2] - bb_p[0],
            "h": bb_p[3] - bb_p[1],
            "key": depth_k,
        })

        if item.get("say"):
            head_y = fy - (scene["head"]["seat"] if pose == "cup" else scene["head"]["stand"])
            bubbles.append({
                "x": ox + (fx + 2 + item.get("say_dx", 0)) * scale,
                "y": oy + (head_y - (scene["head"]["top"] - scene["head"]["stand"]) - 2 + item.get("say_dy", 0)) * scale,
                "text": item["say"],
                "kind": item["say_kind"],
            })

    drawables.sort(key=lambda it: it["key"])

    # 3. 逐层光栅化并合成
    for it in drawables:
        px = round(ox + it["x"] * scale)
        py = round(oy + it["y"] * scale)
        pw = max(2, round(it["w"] * scale))
        ph = max(2, round(it["h"] * scale))
        if px + pw < 0 or py + ph < 0 or px > stage_w or py > stage_h:
            continue
        if it["kind"] == "svg":
            spr = render_svg_to_image(art_tone / f"{it['name']}.svg", pw, ph, supersample=2)
        elif it["kind"] == "svg_fx":
            fx_svg = ART_DIR / "fx" / f"{it['name']}.svg"
            if not fx_svg.exists():
                continue
            spr = render_svg_to_image(fx_svg, pw, ph, supersample=2)
        else:
            fp = art_tone / "people-3d-v2" / f"{it['id']}-{it['pose']}.png"
            with Image.open(fp) as pim:
                spr = pim.convert("RGBA").resize((pw, ph), Image.Resampling.LANCZOS)
        stage.alpha_composite(spr, (px, py))

    # 4. 绘制简洁中文状态气泡（置顶清晰可读）
    for b in bubbles:
        _draw_office_bubble(stage, b["x"], b["y"], b["text"], b["kind"], tone, stage_w, min_y=36)

    # 5. 顶部极简半透明停靠条（32px）
    bar_bg = hex_rgba("#FFFFFF" if tone == "light" else "#121722", 0.78)
    bar_bd = hex_rgba("#E4E7EC" if tone == "light" else "#262D3D", 0.85)
    d = ImageDraw.Draw(stage, "RGBA")
    d.rectangle([0, 0, stage_w, 32], fill=bar_bg)
    d.line([(0, 31), (stage_w, 31)], fill=bar_bd, width=1)
    # 左侧迷你停靠按钮
    dock_lbls = [("右", mode == "portrait"), ("底", mode == "wide"), ("浮", False)]
    bx = 8
    for dl, is_a in dock_lbls:
        bg_c = hex_rgba("#EFF6FF" if tone == "light" else "#1B2A42") if is_a else (0, 0, 0, 0)
        fg_c = hex_rgba("#2563EB" if tone == "light" else "#38BDF8") if is_a else hex_rgba("#667085" if tone == "light" else "#94A3B8")
        if is_a:
            _aa_pill(stage, (bx, 6, bx + 22, 26), 5, bg_c, None)
        draw_mixed_text(d, (bx + 6, 10), dl, 10, fg_c, bold=is_a)
        bx += 24
    # 右侧极简状态汇总胶囊
    cx = stage_w - 8
    for col_hex, txt in reversed(dock_chips):
        tw = round(measure_mixed(txt, 10, bold=True) + 22)
        cbg = hex_rgba("#FFFFFF" if tone == "light" else "#1B2230", 0.90)
        cbd = hex_rgba("#E4E7EC" if tone == "light" else "#2B3447", 0.95)
        _aa_pill(stage, (cx - tw, 6, cx, 26), 10, cbg, cbd, 1)
        _draw_dot(stage, cx - tw + 9, 16, 3.0, hex_rgba(col_hex))
        draw_mixed_text(d, (cx - tw + 16, 10), txt, 10, hex_rgba("#111827" if tone == "light" else "#E2E8F0"), bold=True)
        cx -= tw + 6

    return stage


def _portrait_cast() -> list[dict[str, Any]]:
    """右侧竖版 0° 研发室：16 位真实 3D 盲盒中国研发同事（零穿模、全姿势与四向走路同时在场）。"""
    return [
        # 休闲区（上方）
        {"id": 6, "c": 2.50, "i": 4.47, "z": 0.41, "pose": "cup", "key": 4.50},
        {"id": 12, "c": 1.55, "i": 5.82, "z": 0.34, "pose": "cup", "key": 5.84},
        {"id": 1, "c": 6.45, "i": 2.48, "pose": "cheer", "say": "单测 42/42 通过", "say_kind": "done", "say_dx": 0, "say_dy": -4},
        # 避开茶几(3.62, 5.56)与豆袋，在右侧开阔地毯过道向右漫步
        {"id": 7, "c": 6.95, "i": 7.65, "pose": "walk-right-a", "shadow": True},
        # 答疑台区（中段）
        {"id": 4, "c": 3.05, "i": 11.45, "pose": "wave", "halo": True, "say": "等待确认迁移脚本", "say_kind": "needs", "say_dx": -6, "say_dy": -12},
        {"id": 3, "c": 5.95, "i": 11.55, "pose": "wave", "say": "是否执行发布", "say_kind": "ask", "say_dx": 14, "say_dy": -2},
        {"id": 10, "c": 7.95, "i": 8.20, "pose": "walk-down-a", "shadow": True},
        {"id": 14, "c": 1.60, "i": 12.15, "pose": "walk-left-a", "shadow": True},
        # 工位岛区（下方 6 桌岛，坐姿敲键盘 + 过道四向走动）
        {"id": 0, "desk": 0, "island": 0, "pose": "sit-a", "say": "正在重构分片索引...", "say_kind": "working", "say_dx": -12, "say_dy": 14},
        {"id": 2, "desk": 1, "island": 0, "pose": "back-a"},
        {"id": 8, "desk": 4, "island": 1, "pose": "sit-a"},
        {"id": 5, "desk": 5, "island": 1, "pose": "back-a"},
        {"id": 16, "desk": 8, "island": 2, "pose": "sit-a"},
        {"id": 11, "desk": 13, "island": 3, "pose": "back-a"},
        {"id": 19, "c": 4.35, "i": 15.60, "pose": "walk-up-a", "shadow": True},
        {"id": 13, "c": 4.55, "i": 18.25, "pose": "walk-right-a", "shadow": True},
    ]


def _wide_cast() -> list[dict[str, Any]]:
    """底部 4:1 超宽全景长廊：15 位真实 3D 盲盒中国研发同事。"""
    return [
        # 左侧休闲茶水区
        {"id": 6, "c": 2.20, "i": 4.77, "z": 0.41, "pose": "cup", "key": 4.80},
        {"id": 12, "c": 5.20, "i": 6.18, "z": 0.34, "pose": "cup", "key": 6.20},
        {"id": 1, "c": 5.95, "i": 2.45, "pose": "cheer", "say": "单测 42/42 通过", "say_kind": "done", "say_dx": -6, "say_dy": -4},
        # 走廊四向漫步
        {"id": 7, "c": 9.80, "i": 2.30, "pose": "walk-right-a", "shadow": True},
        {"id": 10, "c": 15.20, "i": 2.25, "pose": "walk-down-a", "shadow": True},
        {"id": 13, "c": 20.60, "i": 2.35, "pose": "walk-left-a", "shadow": True},
        {"id": 19, "c": 24.40, "i": 2.35, "pose": "walk-up-a", "shadow": True},
        # 中央 6 桌岛打字工作
        {"id": 0, "desk": 0, "island": 0, "pose": "sit-a", "say": "正在重构分片索引...", "say_kind": "working", "say_dx": 28, "say_dy": -6},
        {"id": 2, "desk": 1, "island": 0, "pose": "back-a"},
        {"id": 8, "desk": 4, "island": 1, "pose": "sit-a"},
        {"id": 5, "desk": 9, "island": 2, "pose": "back-a"},
        {"id": 16, "desk": 12, "island": 3, "pose": "sit-a"},
        {"id": 11, "desk": 17, "island": 4, "pose": "back-a"},
        # 右侧答疑台
        {"id": 4, "c": 29.80, "i": 2.88, "pose": "wave", "halo": True, "say": "等待确认迁移脚本", "say_kind": "needs", "say_dx": -22, "say_dy": -8},
        {"id": 3, "c": 32.10, "i": 2.82, "pose": "wave", "say": "是否执行发布", "say_kind": "ask", "say_dx": 0, "say_dy": 14},
    ]


def _paste_rounded_stage(canvas: Image.Image, stage: Image.Image, box: tuple[int, int, int, int], radius: int, border_col: tuple[int, int, int, int], tone: str) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    draw_rounded_card(canvas, box, radius, (0, 0, 0, 0), None, shadow_alpha=12 if tone == "light" else 42)
    ss = 2
    mask_hi = Image.new("L", (w * ss, h * ss), 0)
    ImageDraw.Draw(mask_hi).rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius=radius * ss, fill=255)
    mask = mask_hi.resize((w, h), Image.Resampling.LANCZOS)
    clipped = stage.copy()
    clipped.putalpha(mask)
    canvas.alpha_composite(clipped, (x0, y0))
    # 细边框
    bd_hi = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    ImageDraw.Draw(bd_hi).rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius=radius * ss, outline=border_col, width=ss)
    canvas.alpha_composite(bd_hi.resize((w, h), Image.Resampling.LANCZOS), (x0, y0))


# ---------------------------------------------------------------------------
# 三套封面场景装配
# ---------------------------------------------------------------------------

def render_right_dock_scene(tone: str, out_paths: list[Path]) -> None:
    p = load_palette(tone)
    canvas = Image.new("RGBA", (W_OUT, H_OUT), p["chrome"])
    render_topbar(canvas, p, tone, dock_active="right", orient_label="竖版")

    pad_x, pad_y, gap = 8, 6, 8
    body_top = 40 + pad_y
    body_bot = H_OUT - pad_y

    rail_box = (pad_x, body_top, pad_x + 236, body_bot)
    office_w = 420
    office_box = (W_OUT - pad_x - office_w, body_top, W_OUT - pad_x, body_bot)
    term_box = (rail_box[2] + gap, body_top, office_box[0] - gap, body_bot)

    render_spaces_rail(canvas, rail_box, p, tone)
    render_terminal_pane(canvas, term_box, p, tone, compact=False)

    scene = _load_scene_module("scene-portrait.js")
    dock_chips = [("#2563EB" if tone == "light" else "#38BDF8", "开发中 4"), ("#EF4444" if tone == "light" else "#FB7185", "等你回 2"), ("#10B981" if tone == "light" else "#34D399", "已完成 3")]
    stage = _draw_office_stage(
        scene=scene,
        tone=tone,
        stage_w=office_box[2] - office_box[0],
        stage_h=office_box[3] - office_box[1],
        cast_placements=_portrait_cast(),
        mode="portrait",
        dock_chips=dock_chips,
    )
    _paste_rounded_stage(canvas, stage, office_box, radius=10, border_col=p["border"], tone=tone)

    rgb = canvas.convert("RGB")
    for op in out_paths:
        op.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(op, "PNG", optimize=True, compress_level=9)


def render_bottom_wide_scene(tone: str, out_path: Path) -> None:
    p = load_palette(tone)
    canvas = Image.new("RGBA", (W_OUT, H_OUT), p["chrome"])
    render_topbar(canvas, p, tone, dock_active="bottom", orient_label="超宽")

    pad_x, pad_y, gap = 8, 6, 8
    body_top = 40 + pad_y
    body_bot = H_OUT - pad_y

    rail_box = (pad_x, body_top, pad_x + 236, body_bot)
    bottom_h = 270
    bottom_box = (rail_box[2] + gap, body_bot - bottom_h, W_OUT - pad_x, body_bot)
    term_box = (rail_box[2] + gap, body_top, W_OUT - pad_x, bottom_box[1] - gap)

    render_spaces_rail(canvas, rail_box, p, tone)
    render_terminal_pane(canvas, term_box, p, tone, compact=True)

    scene = _load_scene_module("scene-wide.js")
    dock_chips = [("#2563EB", "开发中 4"), ("#EF4444", "等你回 2"), ("#10B981", "已完成 3")]
    stage = _draw_office_stage(
        scene=scene,
        tone=tone,
        stage_w=bottom_box[2] - bottom_box[0],
        stage_h=bottom_box[3] - bottom_box[1],
        cast_placements=_wide_cast(),
        mode="wide",
        dock_chips=dock_chips,
    )
    _paste_rounded_stage(canvas, stage, bottom_box, radius=10, border_col=p["border"], tone=tone)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, "PNG", optimize=True, compress_level=9)


def main() -> int:
    render_right_dock_scene(
        "light",
        [REPO_ROOT / "preview.png", REPO_ROOT / "layouts" / "studio-cn.png"],
    )
    render_right_dock_scene(
        "dark",
        [REPO_ROOT / "assets" / "preview-dark.png"],
    )
    render_bottom_wide_scene(
        "light",
        REPO_ROOT / "assets" / "preview-bottom.png",
    )

    for fp in (
        REPO_ROOT / "preview.png",
        REPO_ROOT / "layouts" / "studio-cn.png",
        REPO_ROOT / "assets" / "preview-dark.png",
        REPO_ROOT / "assets" / "preview-bottom.png",
    ):
        with Image.open(fp) as im:
            sz_kb = fp.stat().st_size / 1024.0
            print(f"{fp.relative_to(REPO_ROOT)}: {im.size} {im.mode} {sz_kb:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
