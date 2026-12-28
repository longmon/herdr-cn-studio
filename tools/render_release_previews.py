#!/usr/bin/env python3
"""
tools/render_release_previews.py
为 Herdr Studio 3D (herdr-studio-3d) 国际英文版开源发布生成 4 张 1600×960 高清预览图：
  - preview.png               (亮色主封面: 全英文 UI + 52px 双行大卡片 + Auto 太阳胶囊 + Momentide 形象墙)
  - layouts/studio-3d.png     (同步为最新主封面，供 Herdr 布局选择器展示)
  - assets/preview-dark.png   (暗色曜石主题: 深色 52px 大卡片 + Night 弯月暖灯研发室 + Momentide 形象墙)
  - assets/preview-bottom.png (底部 4:1 超宽全景长廊态: room-wide.svg + Momentide 形象墙)

特性：
  - 纯 Python 3.14 + Pillow 零外部依赖（内置高保真 SVG 矢量光栅化引擎）
  - 100% 加载仓库最新真实资产：room-portrait.svg / room-wide.svg / 全部家具道具 SVG /
    momentide-logo.png（按 scene-*.js brandSign 精确坐标贴墙）/ people-3d-v2 / faces-3d-v2
  - 完全虚构的无隐私英文演示数据（~/projects/cloud-billing）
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
BRAND_LOGO_PATH = ART_DIR / "brand" / "momentide-logo.png"
FACES_DIR = REPO_ROOT / "mods" / "studio-bar" / "faces-3d-v2"
THEMES_DIR = REPO_ROOT / "themes"

W_OUT, H_OUT = 1600, 960

# macOS 系统原厂字体
FONT_UI_REG = "/System/Library/Fonts/SFNS.ttf"
FONT_UI_BOLD = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # idx=2 W6 粗体兜底
FONT_CJK_REG = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # idx=0 W3
FONT_MONO_REG = "/System/Library/Fonts/Menlo.ttc"  # idx=0 Regular
FONT_MONO_BOLD = "/System/Library/Fonts/Menlo.ttc"  # idx=1 Bold
FONT_HELVE = "/System/Library/Fonts/HelveticaNeue.ttc"  # idx=0 Reg, idx=1 Bold


# ---------------------------------------------------------------------------
# 字体加载与混排引擎（英文优先 Helvetica Neue Bold / SF Pro，零缺字方框）
# ---------------------------------------------------------------------------

_FONT_CACHE: dict[tuple[str, int, int], ImageFont.FreeTypeFont] = {}


def _get_font(path: str, size: int, index: int = 0) -> ImageFont.FreeTypeFont:
    key = (path, size, index)
    if key not in _FONT_CACHE:
        _FONT_CACHE[key] = ImageFont.truetype(path, size, index=index)
    return _FONT_CACHE[key]


def _pick_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    if mono:
        return _get_font(FONT_MONO_BOLD if bold else FONT_MONO_REG, max(9, round(size * 0.96)), 1 if bold else 0)
    if bold:
        try:
            return _get_font(FONT_HELVE, size, 1)
        except Exception:
            return _get_font(FONT_UI_BOLD, size, 2)
    try:
        return _get_font(FONT_UI_REG, size, 0)
    except Exception:
        return _get_font(FONT_CJK_REG, size, 0)


def measure_text(text: str, size: int, bold: bool = False, mono: bool = False) -> float:
    return _pick_font(size, bold=bold, mono=mono).getlength(text)


def draw_text(
    draw: ImageDraw.ImageDraw,
    xy: tuple[float, float],
    text: str,
    size: int,
    fill: tuple[int, ...],
    bold: bool = False,
    mono: bool = False,
) -> float:
    f = _pick_font(size, bold=bold, mono=mono)
    draw.text(xy, text, font=f, fill=fill)
    return xy[0] + f.getlength(text)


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


def with_alpha(col: tuple[int, int, int, int], alpha: float) -> tuple[int, int, int, int]:
    return (col[0], col[1], col[2], max(0, min(255, round(255 * alpha))))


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
# 内置高保真 SVG 矢量光栅化器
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
        return math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)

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

        if abs(dx) < 0.5:
            col_buf = bytearray(ph * 4)
            for y in range(ph):
                t = ((y0 + y + 0.5) - gy1) / dy
                r, g, b, a = _interp_stops(stops, t)
                i = y * 4
                col_buf[i], col_buf[i + 1], col_buf[i + 2], col_buf[i + 3] = r, g, b, round(a * opacity)
            return Image.frombytes("RGBA", (1, ph), bytes(col_buf)).resize((pw, ph), Image.Resampling.NEAREST)
        if abs(dy) < 0.5:
            row_buf = bytearray(pw * 4)
            for x in range(pw):
                t = ((x0 + x + 0.5) - gx1) / dx
                r, g, b, a = _interp_stops(stops, t)
                i = x * 4
                row_buf[i], row_buf[i + 1], row_buf[i + 2], row_buf[i + 3] = r, g, b, round(a * opacity)
            return Image.frombytes("RGBA", (pw, 1), bytes(row_buf)).resize((pw, ph), Image.Resampling.NEAREST)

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
        return Image.frombytes("RGBA", (sw, sh), bytes(buf)).resize((pw, ph), Image.Resampling.BILINEAR)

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
    return Image.frombytes("RGBA", (sw, sh), bytes(buf)).resize((pw, ph), Image.Resampling.BILINEAR)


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
                                md.polygon([(p[0] - bx0, p[1] - by0) for p in pts], fill=255)
                        patch = _build_gradient_patch(grad, (bx0, by0, bx1, by1), mat, fill_op)
                        pa = patch.getchannel("A")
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
            x, y = float(a.get("x", "0")), float(a.get("y", "0"))
            w, h = float(a.get("width", "0")), float(a.get("height", "0"))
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
# 4× AA 矢量 UI 图标与基础绘件（零缺字方框）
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
        ImageDraw.Draw(sh, "RGBA").rounded_rectangle(
            [pad, pad + 3, x1 - x0 + pad, y1 - y0 + pad + 3],
            radius=radius,
            fill=(15, 23, 42, shadow_alpha),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(radius=6))
        canvas.alpha_composite(sh, (x0 - pad, y0 - pad))
    ss = 2
    lw, lh = (x1 - x0) * ss, (y1 - y0) * ss
    layer = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
    ImageDraw.Draw(layer, "RGBA").rounded_rectangle(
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
    radius: float,
    fill: tuple[int, int, int, int],
    border: tuple[int, int, int, int] | None = None,
    border_w: float = 1.0,
) -> None:
    x0, y0, x1, y1 = round(box[0]), round(box[1]), round(box[2]), round(box[3])
    w, h = x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        return
    ss = 2
    layer = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    r_px = min(radius * ss, min(w, h) * ss * 0.5)
    ImageDraw.Draw(layer, "RGBA").rounded_rectangle(
        [0, 0, w * ss - 1, h * ss - 1],
        radius=r_px,
        fill=fill,
        outline=border,
        width=max(1, round(border_w * ss)) if border else 0,
    )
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


def _draw_orient_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], orient: str) -> None:
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(1.2 * ss))
    if orient == "portrait":
        d.rounded_rectangle([3 * ss, 1.5 * ss, 9 * ss, 10.5 * ss], radius=1.5 * ss, outline=color, width=w)
    else:
        d.rounded_rectangle([1 * ss, 3.2 * ss, 11 * ss, 8.8 * ss], radius=1.5 * ss, outline=color, width=w)
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_sun_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 14 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = s / 2
    r = 2.6 * ss
    d.ellipse([m - r, m - r, m + r, m + r], fill=color)
    for k in range(8):
        ang = k * math.pi / 4.0
        x0, y0 = m + math.cos(ang) * 4.0 * ss, m + math.sin(ang) * 4.0 * ss
        x1, y1 = m + math.cos(ang) * 5.6 * ss, m + math.sin(ang) * 5.6 * ss
        d.line([(x0, y0), (x1, y1)], fill=color, width=max(2, int(1.15 * ss)))
    canvas.alpha_composite(im.resize((14, 14), Image.Resampling.LANCZOS), (cx - 7, cy - 7))


def _draw_moon_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], bg_cut: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 14 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = s / 2
    d.ellipse([m - 4.8 * ss, m - 4.8 * ss, m + 4.8 * ss, m + 4.8 * ss], fill=color)
    d.ellipse([m - 1.6 * ss, m - 6.0 * ss, m + 6.8 * ss, m + 2.4 * ss], fill=bg_cut)
    canvas.alpha_composite(im.resize((14, 14), Image.Resampling.LANCZOS), (cx - 7, cy - 7))


def _draw_settings_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 14 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = s / 2
    for k in range(6):
        ang = k * math.pi / 3.0
        x0, y0 = m + math.cos(ang) * 3.8 * ss, m + math.sin(ang) * 3.8 * ss
        x1, y1 = m + math.cos(ang) * 5.3 * ss, m + math.sin(ang) * 5.3 * ss
        d.line([(x0, y0), (x1, y1)], fill=color, width=max(2, int(1.6 * ss)))
    d.ellipse([m - 4.2 * ss, m - 4.2 * ss, m + 4.2 * ss, m + 4.2 * ss], outline=color, width=max(2, int(1.4 * ss)))
    d.ellipse([m - 1.8 * ss, m - 1.8 * ss, m + 1.8 * ss, m + 1.8 * ss], outline=color, width=max(2, int(1.2 * ss)))
    canvas.alpha_composite(im.resize((14, 14), Image.Resampling.LANCZOS), (cx - 7, cy - 7))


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
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = int(1.35 * ss)
    for ox in (0.0, 3.6 * ss):
        d.line([(5.8 * ss + ox, 2.6 * ss), (2.6 * ss + ox, 6.0 * ss), (5.8 * ss + ox, 9.4 * ss)], fill=color, width=w, joint="curve")
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_check_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], size: int = 11) -> None:
    ss = 4
    s = size * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.line([(s * 0.18, s * 0.54), (s * 0.41, s * 0.77), (s * 0.84, s * 0.26)], fill=color, width=max(2, int(size * 0.15 * ss)), joint="curve")
    canvas.alpha_composite(im.resize((size, size), Image.Resampling.LANCZOS), (round(cx - size / 2), round(cy - size / 2)))


def _draw_prompt_chevron(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int], size: int = 12) -> None:
    ss = 4
    s = size * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.line([(s * 0.28, s * 0.18), (s * 0.72, s * 0.50), (s * 0.28, s * 0.82)], fill=color, width=max(2, int(size * 0.16 * ss)), joint="curve")
    canvas.alpha_composite(im.resize((size, size), Image.Resampling.LANCZOS), (round(cx - size / 2), round(cy - size / 2)))


def _draw_split_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 12 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(1.15 * ss))
    d.rounded_rectangle([1.5 * ss, 2.0 * ss, 10.5 * ss, 10.0 * ss], radius=1.8 * ss, outline=color, width=w)
    d.line([(6.0 * ss, 2.0 * ss), (6.0 * ss, 10.0 * ss)], fill=color, width=w)
    canvas.alpha_composite(im.resize((12, 12), Image.Resampling.LANCZOS), (cx - 6, cy - 6))


def _draw_close_icon(canvas: Image.Image, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    ss = 4
    s = 11 * ss
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    w = max(2, int(1.2 * ss))
    d.line([(2.5 * ss, 2.5 * ss), (8.5 * ss, 8.5 * ss)], fill=color, width=w)
    d.line([(8.5 * ss, 2.5 * ss), (2.5 * ss, 8.5 * ss)], fill=color, width=w)
    canvas.alpha_composite(im.resize((11, 11), Image.Resampling.LANCZOS), (cx - 5, cy - 5))


# ---------------------------------------------------------------------------
# 主题与完全虚构国际英文版演示数据
# ---------------------------------------------------------------------------

def load_palette(tone: str) -> dict[str, tuple[int, int, int, int]]:
    theme_data = json.loads((THEMES_DIR / f"studio-3d-{tone}.json").read_text(encoding="utf-8"))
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
        "selected_text": hex_rgba("#1D4ED8" if tone == "light" else "#7DD3FC"),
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
        "sel_border": hex_rgba("#93C5FD" if tone == "light" else "#2A588B"),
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
        "name": "Cloud Billing",
        "color": "#2563EB",
        "sessions": [
            {"id": 0, "title": "Ledger Index", "model": "Claude · Opus 4.6", "state": "working", "elapsed": "12m", "active": True},
            {"id": 4, "title": "Migration Check", "model": "Kimi · K2.5", "state": "needs", "elapsed": "2m"},
            {"id": 1, "title": "Shard Tests", "model": "Codex · GPT-5.3", "state": "done", "elapsed": "6m"},
        ],
    },
    {
        "name": "StarGate Proxy",
        "color": "#0EA5E9",
        "sessions": [
            {"id": 2, "title": "Rate Limit Rollout", "model": "Gemini · 2.5 Pro", "state": "working", "elapsed": "8m"},
            {"id": 3, "title": "Prod Release Gate", "model": "Claude · Opus 4.6", "state": "approve", "elapsed": "4m"},
            {"id": 6, "title": "TLS Cert Audit", "model": "Codex · GPT-5.3", "state": "idle", "elapsed": "19m"},
        ],
    },
    {
        "name": "Lingxi Assistant",
        "color": "#8B5CF6",
        "sessions": [
            {"id": 8, "title": "Context Compaction", "model": "Gemini · 2.5 Pro", "state": "working", "elapsed": "15m"},
            {"id": 7, "title": "Tool Eval Bench", "model": "Kimi · K2.5", "state": "done", "elapsed": "11m"},
        ],
    },
    {
        "name": "Dev Infra",
        "color": "#10B981",
        "sessions": [
            {"id": 5, "title": "Build Cache Tune", "model": "Codex · GPT-5.3", "state": "working", "elapsed": "9m"},
            {"id": 10, "title": "CI Cleanup", "model": "Claude · Opus 4.6", "state": "done", "elapsed": "23m"},
            {"id": 12, "title": "Docs Dark Mode", "model": "Gemini · 2.5 Pro", "state": "idle", "elapsed": "31m"},
        ],
    },
]


# ---------------------------------------------------------------------------
# 顶部 40px 栏、左侧 236px（52px 双行大卡片）、中间主终端
# ---------------------------------------------------------------------------

def render_topbar(
    canvas: Image.Image,
    p: dict[str, tuple[int, int, int, int]],
    tone: str,
    dock_active: str,
    orient_label: str,
    daynight_label: str,
) -> None:
    d = ImageDraw.Draw(canvas, "RGBA")
    d.rectangle([0, 0, W_OUT, 40], fill=p["chrome"])
    d.line([(0, 39), (W_OUT, 39)], fill=p["border"], width=1)

    # macOS 交通灯
    for cx, col in ((22, "#FF5F57"), (42, "#FEBC2E"), (62, "#28C840")):
        _draw_dot(canvas, cx, 20, 6.0, hex_rgba(col))

    # 侧栏开关按钮（高亮激活）
    _aa_pill(canvas, (80, 8, 104, 32), 7, p["selected"], p["accent"], 1)
    _draw_sidebar_icon(canvas, 85, 13, p["accent"])

    # 中段状态汇总胶囊
    chips = [
        (p["working"], "Working 4", hex_rgba("#EFF6FF" if tone == "light" else "#16263D"), hex_rgba("#DBEAFE" if tone == "light" else "#1F3B5C")),
        (p["blocked"], "Needs you 2", hex_rgba("#FEF2F2" if tone == "light" else "#311A21"), hex_rgba("#FECACA" if tone == "light" else "#582734")),
        (p["done"], "Done 3", hex_rgba("#ECFDF5" if tone == "light" else "#122B24"), hex_rgba("#A7F3D0" if tone == "light" else "#1D4D3F")),
    ]
    chip_ws = [round(measure_text(lbl, 11, bold=True) + 28) for _, lbl, _, _ in chips]
    total_cw = sum(chip_ws) + 8 * (len(chips) - 1)
    cx = (W_OUT - total_cw) // 2 - 58
    for (dot_c, lbl, bg_c, bd_c), cw in zip(chips, chip_ws):
        _aa_pill(canvas, (cx, 8, cx + cw, 32), 12, bg_c, bd_c, 1)
        _draw_dot(canvas, cx + 11, 20, 3.4, dot_c)
        draw_text(d, (cx + 19, 14), lbl, 11, p["fg"], bold=True)
        cx += cw + 8

    # 右侧控制集群：停靠切换 | 方向 | 场景日夜切换 | 账号额度 | 设置齿轮
    rx = W_OUT - 12
    # 设置齿轮按钮
    _draw_settings_icon(canvas, rx - 13, 20, p["muted"])
    rx -= 30

    # 账号额度胶囊（完全虚构：S 5h 42%）
    acct_lbl = "5h 42%"
    aw = round(measure_text(acct_lbl, 11, bold=True, mono=True) + 38)
    _aa_pill(canvas, (rx - aw, 7, rx, 33), 13, p["surface"], p["border"], 1)
    _aa_pill(canvas, (rx - aw + 4, 11, rx - aw + 22, 29), 9, p["selected"], None)
    draw_text(d, (rx - aw + 9.5, 13.5), "S", 10, p["accent"], bold=True)
    _draw_dot(canvas, rx - aw + 21, 27, 2.8, p["done"])
    draw_text(d, (rx - aw + 27, 13.5), acct_lbl, 11, p["fg"], bold=True, mono=True)
    rx -= aw + 6

    # 场景日夜切换按钮（Auto 太阳 / Night 弯月）
    dn_w = round(measure_text(daynight_label, 11, bold=True) + 34)
    _aa_pill(canvas, (rx - dn_w, 7, rx, 33), 8, p["surface"], p["border"], 1)
    if tone == "dark":
        _draw_moon_icon(canvas, rx - dn_w + 13, 20, p["accent"], p["surface"])
    else:
        _draw_sun_icon(canvas, rx - dn_w + 13, 20, hex_rgba("#D97706"))
    draw_text(d, (rx - dn_w + 24, 13.5), daynight_label, 11, p["fg"], bold=True)
    rx -= dn_w + 6

    # 方向标签胶囊（Portrait / Ultra-Wide）
    ow = round(measure_text(orient_label, 11, bold=True) + 32)
    _aa_pill(canvas, (rx - ow, 7, rx, 33), 8, p["surface"], p["border"], 1)
    _draw_orient_icon(canvas, rx - ow + 13, 20, p["accent"], "portrait" if orient_label == "Portrait" else "wide")
    draw_text(d, (rx - ow + 23, 13.5), orient_label, 11, p["fg"], bold=True)
    rx -= ow + 6

    # 四态停靠切换胶囊组：Right | Bottom | Float | Hide
    dock_opts = [("right", "Right"), ("bottom", "Bottom"), ("pip", "Float"), ("hidden", "Hide")]
    widths = [round(measure_text(lbl, 11, bold=(oid == dock_active)) + 16) for oid, lbl in dock_opts]
    gw = sum(widths) + 4
    gx = rx - gw
    _aa_pill(canvas, (gx, 7, rx, 33), 8, p["surface"], p["border"], 1)
    px = gx + 2
    for (oid, lbl), w_i in zip(dock_opts, widths):
        if oid == dock_active:
            _aa_pill(canvas, (px, 9, px + w_i, 31), 6, p["selected"], p["sel_border"], 1)
            draw_text(d, (px + 8, 13.5), lbl, 11, p["accent"], bold=True)
        else:
            draw_text(d, (px + 8, 13.5), lbl, 11, p["muted"], bold=False)
        px += w_i


def render_spaces_rail(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    p: dict[str, tuple[int, int, int, int]],
    tone: str,
) -> None:
    """忠实还原最新 52px 双行大卡片（34px 3D 头像 + 标题 + 彩色状态胶囊 + 模型徽章）。"""
    x0, y0, x1, y1 = box
    draw_rounded_card(canvas, box, 10, p["surface"], p["border"], shadow_alpha=10 if tone == "light" else 35)
    d = ImageDraw.Draw(canvas, "RGBA")

    # 顶栏 36px：Spaces & Sessions + 4 / 11 + + + «
    d.line([(x0 + 1, y0 + 36), (x1 - 1, y0 + 36)], fill=p["border"], width=1)
    draw_text(d, (x0 + 12, y0 + 11.5), "Spaces", 12, p["fg"], bold=True)
    badge = "4 / 11"
    bx_badge = x0 + 62
    bw = round(measure_text(badge, 10, bold=True, mono=True) + 10)
    _aa_pill(canvas, (bx_badge, y0 + 10, bx_badge + bw, y0 + 26), 4, p["raised"], None)
    draw_text(d, (bx_badge + 5, y0 + 12), badge, 10, p["muted"], bold=True, mono=True)
    _draw_plus_icon(canvas, x1 - 36, y0 + 18, p["muted"])
    _draw_double_left(canvas, x1 - 16, y0 + 18, p["muted"])

    state_meta = {
        "working": (p["working"], "Working"),
        "needs": (p["blocked"], "Needs you"),
        "approve": (p["warn"], "Approve"),
        "done": (p["done"], "Done"),
        "idle": (p["idle"], "Idle"),
    }

    card_h = 52
    card_gap = 5
    av_sz = 34
    cy = y0 + 44

    for g in DEMO_GROUPS:
        # 空间分组头
        _draw_chevron(canvas, x0 + 15, cy + 11, p["muted"], expanded=True)
        _draw_dot(canvas, x0 + 28, cy + 11, 3.6, hex_rgba(g["color"]))
        draw_text(d, (x0 + 37, cy + 4.5), g["name"], 11, p["fg"], bold=True)
        cnt_s = str(len(g["sessions"]))
        cw = measure_text(cnt_s, 10, mono=True)
        draw_text(d, (x1 - 13 - cw, cy + 5.5), cnt_s, 10, p["dim"], mono=True)
        cy += 24

        for sess in g["sessions"]:
            if cy + card_h > y1 - 32:
                break
            is_act = bool(sess.get("active"))
            st = sess["state"]
            dot_c, st_word = state_meta[st]
            is_alert = st in ("needs", "approve")
            is_done = st == "done"

            card_box = (x0 + 7, cy, x1 - 7, cy + card_h)
            card_bg = p["selected"] if is_act else p["raised"]
            card_bd = p["sel_border"] if is_act else p["border"]
            _aa_pill(canvas, card_box, 9, card_bg, card_bd, 1)

            # 选中项左侧 3.5px 竖条
            if is_act:
                _aa_pill(canvas, (card_box[0] + 3.5, cy + 9, card_box[0] + 7, cy + card_h - 9), 2, p["accent"], None)

            # 34×34 真实 3D 莫兰迪圆角头像（选中带 1.5px accent 亮环）
            av_x = card_box[0] + 12
            av_y = cy + (card_h - av_sz) // 2
            fp = FACES_DIR / f"{sess['id']}.png"
            if fp.exists():
                with Image.open(fp) as fav:
                    av = fav.convert("RGBA").resize((av_sz, av_sz), Image.Resampling.LANCZOS)
                if is_act:
                    _aa_pill(canvas, (av_x - 1, av_y - 1, av_x + av_sz + 1, av_y + av_sz + 1), 9, p["surface"], p["accent"], 1.5)
                # 裁剪微圆角保持精致边缘
                ss = 2
                mk = Image.new("L", (av_sz * ss, av_sz * ss), 0)
                ImageDraw.Draw(mk).rounded_rectangle([0, 0, av_sz * ss - 1, av_sz * ss - 1], radius=8 * ss, fill=255)
                av.putalpha(mk.resize((av_sz, av_sz), Image.Resampling.LANCZOS))
                canvas.alpha_composite(av, (av_x, av_y))

            # 右下状态圆点（带 2px 背景色外环）
            _draw_dot(canvas, av_x + av_sz - 1, av_y + av_sz - 1, 5.4, card_bg)
            _draw_dot(canvas, av_x + av_sz - 1, av_y + av_sz - 1, 3.6, dot_c)

            # 右侧双行内容区
            tx = av_x + av_sz + 9
            # 第 1 行: 任务标题 + 耗时
            title_col = dot_c if is_alert else (p["selected_text"] if is_act else p["fg"])
            draw_text(d, (tx, cy + 9), sess["title"], 11.5 if False else 12, title_col, bold=(is_act or is_alert or st == "working"))
            ew = measure_text(sess["elapsed"], 9, mono=True)
            draw_text(d, (card_box[2] - 8 - ew, cy + 10.5), sess["elapsed"], 9, p["dim"], mono=True)

            # 第 2 行: 彩色状态胶囊 + 模型徽章
            if st == "idle":
                pill_bg = p["surface"]
                pill_bd = p["border"]
                pill_fg = p["muted"]
                p_dot = p["dim"]
            else:
                pill_bg = with_alpha(dot_c, 0.13 if tone == "light" else 0.18)
                pill_bd = with_alpha(dot_c, 0.34 if tone == "light" else 0.42)
                pill_fg = dot_c
                p_dot = dot_c

            pw = round(measure_text(st_word, 9, bold=True) + 18)
            py0 = cy + 28
            _aa_pill(canvas, (tx, py0, tx + pw, py0 + 16), 8, pill_bg, pill_bd, 1)
            _draw_dot(canvas, tx + 7, py0 + 8, 2.3, p_dot)
            draw_text(d, (tx + 12.5, py0 + 3), st_word, 9, pill_fg, bold=True)

            # 模型徽章（简洁紧凑，紧贴胶囊右侧绝不溢出）
            mx = tx + pw + 5
            avail_w = card_box[2] - 7 - mx
            model_txt = sess["model"]
            if measure_text(model_txt, 9) > avail_w:
                # 极窄时缩短前缀保持整洁零截断
                model_txt = model_txt.split(" · ")[-1]
            draw_text(d, (mx, py0 + 3), model_txt, 9, p["muted"] if not is_done else p["dim"], bold=False)

            cy += card_h + card_gap
        cy += 8

    # 底部极简提示条
    foot_y = y1 - 30
    if foot_y > cy - 4:
        d.line([(x0 + 12, foot_y), (x1 - 12, foot_y)], fill=p["border"], width=1)
        draw_text(d, (x0 + 14, foot_y + 9), "Ctrl+Opt+S  Toggle sidebar", 10, p["dim"], mono=True)


def render_terminal_pane(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    p: dict[str, tuple[int, int, int, int]],
    tone: str,
    compact: bool = False,
) -> None:
    x0, y0, x1, y1 = box
    draw_rounded_card(canvas, box, 10, p["bg"], p["border"], shadow_alpha=10 if tone == "light" else 35)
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

    # Pane 顶栏 32px
    hdr_h = 32
    d.line([(x0 + 1, y0 + hdr_h), (x1 - 1, y0 + hdr_h)], fill=p["border"], width=1)
    _aa_pill(canvas, (x0 + 10, y0 + 7, x0 + 40, y0 + 25), 5, p["selected"], None)
    draw_text(d, (x0 + 15, y0 + 10.5), "CLD", 10, p["accent"], bold=True, mono=True)
    title_str = "Cloud Billing  ·  Ledger Index"
    draw_text(d, (x0 + 48, y0 + 9.5), title_str, 12, p["fg"], bold=True)
    bx_branch = x0 + 48 + round(measure_text(title_str, 12, bold=True)) + 12
    bw = round(measure_text("feat/ledger-idx", 10, mono=True) + 14)
    _aa_pill(canvas, (bx_branch, y0 + 7, bx_branch + bw, y0 + 25), 5, p["raised"], p["border"], 1)
    draw_text(d, (bx_branch + 7, y0 + 10.5), "feat/ledger-idx", 10, p["muted"], mono=True)
    _draw_split_icon(canvas, x1 - 36, y0 + 16, p["dim"])
    _draw_close_icon(canvas, x1 - 18, y0 + 16, p["dim"])

    tx = x0 + 22
    ty = y0 + hdr_h + (16 if compact else 22)
    lh = 23 if compact else 26
    fs = 12 if compact else 13

    # 命令提示行（全虚构 ~/projects/cloud-billing）
    cx = draw_text(d, (tx, ty), "~/projects/cloud-billing  ", fs, p["term_muted"], mono=True)
    cx = draw_text(d, (cx, ty), "main -> feat/ledger-idx  ", fs, p["syn_fn"], mono=True)
    draw_text(d, (cx, ty), "claude-opus-4-6", fs, p["syn_kw"], mono=True)
    ty += lh + 6

    # Task 标题
    _draw_dot(canvas, tx + 5, ty + 8, 3.8, p["accent"])
    cx = draw_text(d, (tx + 16, ty), "Task  ", fs, p["fg"], bold=True, mono=True)
    draw_text(d, (cx, ty), "Refactor batch ledger sharding index & idempotent writes", fs, p["fg"], bold=True)
    ty += lh + 8

    # 代码 Diff 块
    diff_lines = [
        ("ctx", "  142   const rows = await db.query(\"SELECT * FROM ledger WHERE batch_id = ?\", [id]);"),
        ("del", "- 143   const idx = rows.filter((r) => r.status === \"PENDING\");"),
        ("add", "+ 143   const rows = await db.query("),
        ("add", "+ 144     \"SELECT id, amount_cents, status FROM ledger USE INDEX (idx_batch_status)\","),
        ("add", "+ 145     [id, \"PENDING\"]"),
        ("add", "+ 146   );"),
        ("add", "+ 147   return reconcileChunk(rows, { strictIdempotency: true, currency: \"USD\" });"),
    ]
    diff_h = len(diff_lines) * (lh - 1) + 14
    _aa_pill(canvas, (tx - 6, ty - 6, x1 - 22, ty + diff_h - 6), 8, p["raised"], p["border"], 1)
    dy = ty + 2
    for kind, line in diff_lines:
        if kind == "del":
            d.rectangle([tx - 4, dy - 2, x1 - 24, dy + lh - 5], fill=p["diff_del_bg"])
            draw_text(d, (tx + 4, dy), line, fs - 1, p["diff_del_fg"], mono=True)
        elif kind == "add":
            d.rectangle([tx - 4, dy - 2, x1 - 24, dy + lh - 5], fill=p["diff_add_bg"])
            draw_text(d, (tx + 4, dy), line, fs - 1, p["diff_add_fg"], mono=True)
        else:
            draw_text(d, (tx + 4, dy), line, fs - 1, p["term_muted"], mono=True)
        dy += lh - 1
    ty += diff_h + (8 if compact else 14)

    # 运行验证与基准
    checks = [
        ("check", p["done"], "bun test tests/reconcile.test.ts  ", "42/42 passed", " (38ms)"),
        ("check", p["done"], "sqlfluff lint migrations/idx_batch_status.sql  ", "0 warnings", ""),
        ("dot", p["accent"], "bench ledger-100k  ", "p99 412ms -> 34ms  (-91.7%)", ""),
    ]
    for kind, mcol, prefix, hi, tail in checks:
        if ty + lh > y1 - (92 if compact else 112):
            break
        if kind == "check":
            _draw_check_icon(canvas, tx + 6, ty + 8, mcol, size=12)
        else:
            _draw_dot(canvas, tx + 6, ty + 8, 3.6, mcol)
        cx = draw_text(d, (tx + 20, ty), prefix, fs - 1, p["fg"], mono=True)
        cx = draw_text(d, (cx, ty), hi, fs - 1, mcol, bold=True, mono=True)
        if tail:
            draw_text(d, (cx, ty), tail, fs - 1, p["term_muted"], mono=True)
        ty += lh

    ty += 6 if compact else 14

    # 协作确认条
    if ty + 48 < y1 - 36:
        bar_box = (tx - 6, ty, x1 - 22, ty + 46)
        bar_bg = hex_rgba("#EFF6FF" if tone == "light" else "#16243B")
        _aa_pill(canvas, bar_box, 8, bar_bg, p["sel_border"], 1)
        _draw_dot(canvas, tx + 10, ty + 23, 4.0, p["blocked"])
        cx = draw_text(d, (tx + 22, ty + 16), "Maya (Kimi CLI) awaiting confirmation: ", fs - 1, p["fg"], bold=True)
        draw_text(d, (cx, ty + 16), "Apply idx_batch_status migration to staging?", fs - 1, p["muted"])
        btn_x1 = x1 - 32
        btn_w = 104
        btn_x0 = btn_x1 - btn_w
        _aa_pill(canvas, (btn_x0, ty + 10, btn_x1, ty + 36), 6, p["accent"], None)
        btn_txt = "Enter to run"
        btw = measure_text(btn_txt, 11, bold=True)
        draw_text(d, (btn_x0 + (btn_w - btw) / 2, ty + 17), btn_txt, 11, p["accent_fg"], bold=True)
        ty += 60

    # 非紧凑模式追加英文变更摘要卡片
    if not compact and ty + 168 < y1 - 44:
        stat_box = (tx - 6, ty, x1 - 22, ty + 132)
        _aa_pill(canvas, stat_box, 8, p["raised"], p["border"], 1)
        draw_text(d, (tx + 8, ty + 11), "Summary of Changes", 11, p["fg"], bold=True)
        r_sum = "3 files changed  ·  +28  -9"
        rsw = measure_text(r_sum, 10, mono=True)
        draw_text(d, (x1 - 34 - rsw, ty + 12), r_sum, 10, p["dim"], mono=True)
        d.line([(tx + 6, ty + 32), (x1 - 34, ty + 32)], fill=p["border"], width=1)
        file_rows = [
            ("src/billing/reconcile.ts", "+11  -6", "Push index filter down + idempotency check"),
            ("migrations/idx_batch_status.sql", "+10  -0", "Add composite index idx_batch_status"),
            ("tests/reconcile.test.ts", "+7   -3", "Shard replay and boundary assertions"),
        ]
        fy = ty + 42
        for fname, fstat, fdesc in file_rows:
            _draw_dot(canvas, tx + 14, fy + 8, 3.0, p["done"])
            draw_text(d, (tx + 24, fy), fname, 11, p["syn_fn"], mono=True)
            draw_text(d, (tx + 272, fy), fstat, 11, p["done"], mono=True)
            draw_text(d, (tx + 356, fy), fdesc, 11, p["muted"])
            fy += 28
        ty += 150

    # 光标提示行
    if ty + 24 < y1 - 12:
        _draw_prompt_chevron(canvas, tx + 5, ty + 11, p["accent"], size=13)
        d.rectangle([tx + 20, ty + 2, tx + 29, ty + 20], fill=p["accent"])
        draw_text(d, (tx + 38, ty + 4), "Shift+Tab to cycle mode  ·  Ctrl+Opt+D to toggle dock", fs - 2, p["dim"])

    if not compact:
        info_y = y1 - 34
        d.line([(x0 + 16, info_y - 6), (x1 - 16, info_y - 6)], fill=p["border"], width=1)
        draw_text(d, (tx, info_y), "UTF-8  ·  LF  ·  TypeScript  ·  24 3D roles ready (people-3d-v2)", 10, p["dim"], mono=True)
        r_txt = "Ln 147, Col 68"
        rw = measure_text(r_txt, 10, mono=True)
        draw_text(d, (x1 - 22 - rw, info_y), r_txt, 10, p["dim"], mono=True)


# ---------------------------------------------------------------------------
# 真实 SVG 房间 + Momentide 公司形象墙招牌 + 3D 盲盒研发团队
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


def _draw_brand_sign(
    stage: Image.Image,
    scene: dict[str, Any],
    ox: float,
    oy: float,
    scale: float,
    tone: str,
) -> None:
    """
    严格复刻 office-view.js 的 brandSignNode：
    置于房间底图之后、所有家具与人物之前，使用 scene-*.js 精确 brandSign 坐标，
    渲染真实 Momentide 3D 粘土 Logo + Momentide / momentide.app。
    """
    bs = scene.get("brandSign")
    if not bs or not BRAND_LOGO_PATH.exists():
        return
    # brandSign 与 place.js 同样定义在 SVG viewBox 世界坐标系中，需减去 room[0]/room[1] 偏移
    cx = ox + (float(bs["cx"]) - float(scene["room"][0])) * scale
    cy = oy + (float(bs["cy"]) - float(scene["room"][1])) * scale
    box_w = float(bs["w"]) * scale
    box_h = float(bs["h"]) * scale

    logo_sz = max(16, min(36, round(28 * scale)))
    logo_r = max(4, round(logo_sz * 0.24))
    title_sz = max(10, min(17, round(13 * scale)))
    sub_sz = max(8, min(12, round(9.5 * scale)))
    gap = max(4, min(10, round(7 * scale)))

    title_str = "Momentide"
    sub_str = "momentide.app"
    title_col = hex_rgba("#0F172A" if tone == "light" else "#F8FAFC")
    sub_col = hex_rgba("#EA580C" if tone == "light" else "#FDBA74")

    text_w = max(measure_text(title_str, title_sz, bold=True), measure_text(sub_str, sub_sz, bold=True))
    content_w = logo_sz + gap + text_w
    start_x = cx - content_w * 0.5
    logo_x = round(start_x)
    logo_y = round(cy - logo_sz * 0.5)

    # 暗色暖光洗墙微柔光晕，增强招牌高级质感
    if tone == "dark":
        glow_w = max(20, round(box_w * 1.18))
        glow_h = max(16, round(box_h * 1.55))
        glow = Image.new("RGBA", (glow_w, glow_h), (0, 0, 0, 0))
        ImageDraw.Draw(glow, "RGBA").ellipse([0, 0, glow_w - 1, glow_h - 1], fill=(253, 186, 116, 36))
        glow = glow.filter(ImageFilter.GaussianBlur(radius=max(4, round(10 * scale))))
        stage.alpha_composite(glow, (round(cx - glow_w * 0.5), round(cy - glow_h * 0.5)))

    # Logo 微阴影 + 4× AA 圆角裁切
    sh = Image.new("RGBA", (logo_sz + 8, logo_sz + 8), (0, 0, 0, 0))
    ImageDraw.Draw(sh, "RGBA").rounded_rectangle([4, 5, logo_sz + 3, logo_sz + 4], radius=logo_r, fill=(15, 23, 42, 42 if tone == "light" else 90))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=2))
    stage.alpha_composite(sh, (logo_x - 4, logo_y - 4))

    with Image.open(BRAND_LOGO_PATH) as raw_logo:
        logo = raw_logo.convert("RGBA").resize((logo_sz, logo_sz), Image.Resampling.LANCZOS)
    ss = 2
    mask_hi = Image.new("L", (logo_sz * ss, logo_sz * ss), 0)
    ImageDraw.Draw(mask_hi).rounded_rectangle([0, 0, logo_sz * ss - 1, logo_sz * ss - 1], radius=logo_r * ss, fill=255)
    logo_mask = mask_hi.resize((logo_sz, logo_sz), Image.Resampling.LANCZOS)
    logo.putalpha(Image.composite(logo.getchannel("A"), Image.new("L", (logo_sz, logo_sz), 0), logo_mask))
    stage.alpha_composite(logo, (logo_x, logo_y))

    # 右侧两行品牌字
    td = ImageDraw.Draw(stage, "RGBA")
    tx = start_x + logo_sz + gap
    total_th = title_sz + 2 + sub_sz
    ty_top = cy - total_th * 0.5 - 1
    if tone == "dark":
        draw_text(td, (tx, ty_top + 1), title_str, title_sz, (0, 0, 0, 120), bold=True)
    draw_text(td, (tx, ty_top), title_str, title_sz, title_col, bold=True)
    draw_text(td, (tx, ty_top + title_sz + 2.5), sub_str, sub_sz, sub_col, bold=True)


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
    styles = {
        "needs": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#FCA5A5" if tone == "light" else "#9F3B4A"), hex_rgba("#DC2626" if tone == "light" else "#FB7185"), "!"),
        "ask": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#FCD34D" if tone == "light" else "#8A6620"), hex_rgba("#D97706" if tone == "light" else "#FBBF24"), "?"),
        "done": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.96), hex_rgba("#86EFAC" if tone == "light" else "#20694E"), hex_rgba("#059669" if tone == "light" else "#34D399"), "check"),
        "working": (hex_rgba("#FFFFFF" if tone == "light" else "#1E2534", 0.95), hex_rgba("#BFDBFE" if tone == "light" else "#284B78"), hex_rgba("#2563EB" if tone == "light" else "#38BDF8"), "dot"),
    }
    bg, bd, fg, glyph = styles[kind]
    fsize = 10
    tw = measure_text(text, fsize, bold=(kind in ("needs", "ask")))
    bw = round(tw + 26)
    bh = 21
    bx0 = round(max(6, min(stage_w - bw - 6, tip_x - bw / 2)))
    by1 = round(max(min_y + bh, tip_y - 6))
    by0 = by1 - bh
    bx1 = bx0 + bw

    _aa_pill(canvas, (bx0 + 1, by0 + 2, bx1 + 1, by1 + 2), 10, (15, 23, 42, 26 if tone == "light" else 75), None)
    _aa_pill(canvas, (bx0, by0, bx1, by1), 10, bg, bd, 1)

    tx = max(bx0 + 10, min(bx1 - 10, round(tip_x)))
    td = ImageDraw.Draw(canvas, "RGBA")
    td.polygon([(tx - 4, by1 - 1), (tx + 4, by1 - 1), (tx, by1 + 5)], fill=bg)
    td.line([(tx - 4, by1), (tx, by1 + 5), (tx + 4, by1)], fill=bd, width=1)

    if glyph == "check":
        _draw_check_icon(canvas, bx0 + 11, by0 + 10.5, fg, size=10)
    elif glyph == "dot":
        _draw_dot(canvas, bx0 + 10.5, by0 + 10.5, 2.8, fg)
    else:
        draw_text(td, (bx0 + 8.5, by0 + 5), glyph, fsize, fg, bold=True)
    text_col = hex_rgba("#111827" if tone == "light" else "#F1F5F9")
    draw_text(td, (bx0 + 18, by0 + 5.5), text, fsize, text_col, bold=(kind in ("needs", "ask")))


def _draw_office_stage(
    scene: dict[str, Any],
    tone: str,
    stage_w: int,
    stage_h: int,
    cast_placements: list[dict[str, Any]],
    mode: str,
    dock_chips: list[tuple[str, str]],
) -> Image.Image:
    rw = scene["room"][2] - scene["room"][0]
    rh = scene["room"][3] - scene["room"][1]
    vx0 = scene["view"][0] - scene["room"][0]
    vy0 = scene["view"][1] - scene["room"][1]
    vx1 = scene["view"][2] - scene["room"][0]
    vy1 = scene["view"][3] - scene["room"][1]
    vw, vh = vx1 - vx0, vy1 - vy0

    scale_x = stage_w / vw
    scale_y = stage_h / vh
    if mode == "portrait":
        scale = scale_x
    else:
        scale = max(scale_x, scale_y)
        if vh * scale > stage_h * 1.18:
            scale = scale_x

    ox = (stage_w - vw * scale) * 0.5 - vx0 * scale
    if mode == "portrait":
        oy = 32 + (stage_h - 32 - vh * scale) * 0.42 - vy0 * scale
    else:
        # 底部超宽长廊：紧贴 32px Dock 条下方对齐顶部墙面，保证右侧 Momentide 形象墙招牌 100% 完整露出
        oy = 32 - vy0 * scale
        if oy + vh * scale < stage_h:
            oy = stage_h - vh * scale

    bg_fill = hex_rgba("#E4E8EF" if tone == "light" else "#121722")
    stage = Image.new("RGBA", (stage_w, stage_h), bg_fill)
    art_tone = ART_DIR / tone

    room_svg = art_tone / f"{scene['roomSprite']}.svg"
    room_img = render_svg_to_image(room_svg, max(4, round(rw * scale)), max(4, round(rh * scale)), supersample=2)

    rx0, ry0 = round(ox), round(oy)
    sd_bg = ImageDraw.Draw(stage, "RGBA")
    if mode == "portrait":
        top_fill = hex_rgba("#DDE7F2" if tone == "light" else "#111A2B")
        bot_fill = hex_rgba("#D8DEE6" if tone == "light" else "#1D2432")
        wall_split = max(0, min(stage_h, ry0 + round(room_img.height * 0.12)))
        sd_bg.rectangle([0, 0, stage_w, wall_split], fill=top_fill)
        sd_bg.rectangle([0, wall_split, stage_w, stage_h], fill=bot_fill)
        grid_c = hex_rgba("#C8D0DC" if tone == "light" else "#263042", 0.45)
        for gx in range(0, stage_w, 42):
            sd_bg.line([(gx, max(0, ry0 + room_img.height - 20)), (gx, stage_h)], fill=grid_c, width=1)
        for gy in range(max(0, ry0 + room_img.height - 4), stage_h, 28):
            sd_bg.line([(0, gy), (stage_w, gy)], fill=grid_c, width=1)
        if ry0 > 0:
            for y in range(0, ry0 + 2):
                t = y / max(1, ry0 + 1)
                if tone == "light":
                    col = (round(220 + 24 * t), round(232 + 16 * t), round(246 + 6 * t), 255)
                else:
                    col = (round(12 + 8 * t), round(18 + 11 * t), round(32 + 16 * t), 255)
                sd_bg.line([(0, y), (stage_w, y)], fill=col, width=1)
    else:
        sd_bg.rectangle([0, 0, stage_w, stage_h], fill=hex_rgba("#E4EBF4" if tone == "light" else "#121A2A"))

    # 1. 房间底图
    stage.alpha_composite(room_img, (rx0, ry0))

    # 1.5 Momentide 公司形象墙招牌（精确位于房间底图之后、所有家具与人物之前！）
    _draw_brand_sign(stage, scene, ox, oy, scale, tone)

    # 2. 收集全部 drawables 并按 depth 严格排序
    drawables: list[dict[str, Any]] = []
    occupied_islands = {item["island"] for item in cast_placements if "island" in item}

    for idx, is_ in enumerate(scene["islands"]):
        sname = f"island-{idx}" if idx in occupied_islands else "island-idle"
        bb = scene["sprites"][sname]
        wx, wy = _world(scene, is_["c"], is_["i"], 0)
        drawables.append({
            "kind": "svg", "name": sname,
            "x": wx + bb[0], "y": wy + bb[1], "w": bb[2] - bb[0], "h": bb[3] - bb[1],
            "key": is_["i"] + scene["ID"] / 2,
        })

    for desk in scene["desks"]:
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

    bubbles: list[dict[str, Any]] = []
    for item in cast_placements:
        pid = item["id"]
        pose = item["pose"]
        if "desk" in item:
            desk = scene["desks"][item["desk"]]
            c, i, z = desk["c"], desk["i"], 0.0
            is_obj = scene["islands"][desk["island"]]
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
            "kind": "person", "id": pid, "pose": pose,
            "x": fx + bb_p[0], "y": fy + bb_p[1], "w": bb_p[2] - bb_p[0], "h": bb_p[3] - bb_p[1],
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

    for b in bubbles:
        _draw_office_bubble(stage, b["x"], b["y"], b["text"], b["kind"], tone, stage_w, min_y=36)

    # 顶部极简半透明停靠条（32px）
    bar_bg = hex_rgba("#FFFFFF" if tone == "light" else "#121722", 0.78)
    bar_bd = hex_rgba("#E4E7EC" if tone == "light" else "#262D3D", 0.85)
    d = ImageDraw.Draw(stage, "RGBA")
    d.rectangle([0, 0, stage_w, 32], fill=bar_bg)
    d.line([(0, 31), (stage_w, 31)], fill=bar_bd, width=1)
    bx = 8
    for dl, is_a in (("Right", mode == "portrait"), ("Bottom", mode == "wide"), ("Float", False)):
        bg_c = hex_rgba("#EFF6FF" if tone == "light" else "#1B2A42") if is_a else (0, 0, 0, 0)
        fg_c = hex_rgba("#2563EB" if tone == "light" else "#38BDF8") if is_a else hex_rgba("#667085" if tone == "light" else "#94A3B8")
        bw_i = round(measure_text(dl, 10, bold=is_a) + 12)
        if is_a:
            _aa_pill(stage, (bx, 6, bx + bw_i, 26), 5, bg_c, None)
        draw_text(d, (bx + 6, 10.5), dl, 10, fg_c, bold=is_a)
        bx += bw_i + 2

    cx = stage_w - 8
    for col_hex, txt in reversed(dock_chips):
        tw = round(measure_text(txt, 10, bold=True) + 22)
        cbg = hex_rgba("#FFFFFF" if tone == "light" else "#1B2230", 0.90)
        cbd = hex_rgba("#E4E7EC" if tone == "light" else "#2B3447", 0.95)
        _aa_pill(stage, (cx - tw, 6, cx, 26), 10, cbg, cbd, 1)
        _draw_dot(stage, cx - tw + 9, 16, 3.0, hex_rgba(col_hex))
        draw_text(d, (cx - tw + 16, 10.5), txt, 10, hex_rgba("#111827" if tone == "light" else "#E2E8F0"), bold=True)
        cx -= tw + 6

    return stage


def _portrait_cast() -> list[dict[str, Any]]:
    """右侧竖版 0° 研发室：15 位真实 3D 盲盒研发同事（刻意避开中央 Momentide 形象墙招牌！）。"""
    return [
        # 休闲区（上方）
        {"id": 6, "c": 2.50, "i": 4.47, "z": 0.41, "pose": "cup", "key": 4.50},
        {"id": 12, "c": 1.55, "i": 5.82, "z": 0.34, "pose": "cup", "key": 5.84},
        {"id": 1, "c": 6.45, "i": 2.48, "pose": "cheer", "say": "42/42 tests passed", "say_kind": "done", "say_dx": -4, "say_dy": -4},
        # 避开茶几与 Momentide 招牌区域，站在右侧地毯过道向右漫步
        {"id": 7, "c": 7.45, "i": 7.95, "pose": "walk-right-a", "shadow": True},
        # 答疑台区（中段，避开 cy=235 招牌，让气泡清晰贴在各自头顶）
        {"id": 4, "c": 2.75, "i": 11.45, "pose": "wave", "halo": True, "say": "Confirm migration script", "say_kind": "needs", "say_dx": -6, "say_dy": -12},
        {"id": 3, "c": 6.35, "i": 11.55, "pose": "wave", "say": "Approve prod deploy", "say_kind": "ask", "say_dx": 14, "say_dy": -2},
        {"id": 14, "c": 1.45, "i": 12.15, "pose": "walk-left-a", "shadow": True},
        # 工位岛区（下方 6 桌岛，坐姿打字 + 四向漫步）
        {"id": 0, "desk": 0, "island": 0, "pose": "sit-a", "say": "Refactoring index...", "say_kind": "working", "say_dx": -14, "say_dy": 12},
        {"id": 2, "desk": 1, "island": 0, "pose": "back-a"},
        {"id": 8, "desk": 4, "island": 1, "pose": "sit-a"},
        {"id": 5, "desk": 5, "island": 1, "pose": "back-a"},
        {"id": 16, "desk": 8, "island": 2, "pose": "sit-a"},
        {"id": 11, "desk": 13, "island": 3, "pose": "back-a"},
        {"id": 19, "c": 4.35, "i": 15.60, "pose": "walk-up-a", "shadow": True},
        {"id": 13, "c": 4.55, "i": 18.25, "pose": "walk-right-a", "shadow": True},
    ]


def _wide_cast() -> list[dict[str, Any]]:
    """底部 4:1 超宽全景长廊：15 位真实 3D 盲盒研发同事（刻意避开右侧 Momentide 形象墙！）。"""
    return [
        # 左侧休闲茶水区
        {"id": 6, "c": 2.20, "i": 4.77, "z": 0.41, "pose": "cup", "key": 4.80},
        {"id": 12, "c": 5.20, "i": 6.18, "z": 0.34, "pose": "cup", "key": 6.20},
        {"id": 1, "c": 5.95, "i": 2.45, "pose": "cheer", "say": "42/42 tests passed", "say_kind": "done", "say_dx": -8, "say_dy": -4},
        # 走廊四向漫步
        {"id": 7, "c": 9.80, "i": 2.30, "pose": "walk-right-a", "shadow": True},
        {"id": 10, "c": 15.20, "i": 2.25, "pose": "walk-down-a", "shadow": True},
        {"id": 13, "c": 20.60, "i": 2.35, "pose": "walk-left-a", "shadow": True},
        {"id": 19, "c": 24.40, "i": 2.35, "pose": "walk-up-a", "shadow": True},
        # 中央 6 桌岛打字工作
        {"id": 0, "desk": 0, "island": 0, "pose": "sit-a", "say": "Refactoring index...", "say_kind": "working", "say_dx": 28, "say_dy": -6},
        {"id": 2, "desk": 1, "island": 0, "pose": "back-a"},
        {"id": 8, "desk": 4, "island": 1, "pose": "sit-a"},
        {"id": 5, "desk": 9, "island": 2, "pose": "back-a"},
        {"id": 16, "desk": 12, "island": 3, "pose": "sit-a"},
        {"id": 11, "desk": 17, "island": 4, "pose": "back-a"},
        # 右侧答疑台（气泡下移错开 Momentide 墙面招牌 cx=1454, cy=-58！）
        {"id": 4, "c": 29.35, "i": 3.45, "pose": "wave", "halo": True, "say": "Confirm migration script", "say_kind": "needs", "say_dx": -34, "say_dy": 4},
        {"id": 3, "c": 32.10, "i": 3.40, "pose": "wave", "say": "Approve prod deploy", "say_kind": "ask", "say_dx": -2, "say_dy": 14},
    ]


def _paste_rounded_stage(
    canvas: Image.Image,
    stage: Image.Image,
    box: tuple[int, int, int, int],
    radius: int,
    border_col: tuple[int, int, int, int],
    tone: str,
) -> None:
    x0, y0, x1, y1 = round(box[0]), round(box[1]), round(box[2]), round(box[3])
    w, h = x1 - x0, y1 - y0
    draw_rounded_card(canvas, box, radius, (0, 0, 0, 0), None, shadow_alpha=12 if tone == "light" else 42)
    ss = 2
    mask_hi = Image.new("L", (w * ss, h * ss), 0)
    ImageDraw.Draw(mask_hi).rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius=radius * ss, fill=255)
    mask = mask_hi.resize((w, h), Image.Resampling.LANCZOS)
    clipped = stage.copy()
    clipped.putalpha(mask)
    canvas.alpha_composite(clipped, (x0, y0))
    bd_hi = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    ImageDraw.Draw(bd_hi).rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius=radius * ss, outline=border_col, width=ss)
    canvas.alpha_composite(bd_hi.resize((w, h), Image.Resampling.LANCZOS), (x0, y0))


# ---------------------------------------------------------------------------
# 三套封面场景装配
# ---------------------------------------------------------------------------

def render_right_dock_scene(tone: str, out_paths: list[Path]) -> None:
    p = load_palette(tone)
    canvas = Image.new("RGBA", (W_OUT, H_OUT), p["chrome"])
    render_topbar(canvas, p, tone, dock_active="right", orient_label="Portrait", daynight_label="Auto" if tone == "light" else "Night")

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
    dock_chips = [
        ("#2563EB" if tone == "light" else "#38BDF8", "Working 4"),
        ("#EF4444" if tone == "light" else "#FB7185", "Needs you 2"),
        ("#10B981" if tone == "light" else "#34D399", "Done 3"),
    ]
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
    render_topbar(
        canvas,
        p,
        tone,
        dock_active="bottom",
        orient_label="Ultra-Wide",
        daynight_label="Night" if tone == "dark" else "Auto",
    )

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
    dock_chips = [
        ("#2563EB" if tone == "light" else "#38BDF8", "Working 4"),
        ("#EF4444" if tone == "light" else "#FB7185", "Needs you 2"),
        ("#10B981" if tone == "light" else "#34D399", "Done 3"),
    ]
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
    # 优先使用 Dark 模式作为主预览图与默认视觉展示
    render_right_dock_scene(
        "dark",
        [
            REPO_ROOT / "preview.png",
            REPO_ROOT / "layouts" / "studio-3d.png",
            REPO_ROOT / "assets" / "preview-dark.png",
        ],
    )
    render_bottom_wide_scene(
        "dark",
        REPO_ROOT / "assets" / "preview-bottom.png",
    )
    render_right_dock_scene(
        "light",
        [REPO_ROOT / "assets" / "preview-light.png"],
    )

    for fp in (
        REPO_ROOT / "preview.png",
        REPO_ROOT / "layouts" / "studio-3d.png",
        REPO_ROOT / "assets" / "preview-dark.png",
        REPO_ROOT / "assets" / "preview-bottom.png",
        REPO_ROOT / "assets" / "preview-light.png",
    ):
        with Image.open(fp) as im:
            im.load()
            sz_kb = fp.stat().st_size / 1024.0
            print(f"{fp.relative_to(REPO_ROOT)}: {im.size} {im.mode} {sz_kb:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
