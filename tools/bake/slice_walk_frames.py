#!/usr/bin/env python3
"""
tools/bake/slice_walk_frames.py
Herdr 现代研发室 3×2 四方向（下/右/左镜像/上）行走帧切图、等高对齐与 4 向循环 GIF 验收管线。

仅依赖 Python 3.14 标准库与 Pillow（复用 slice_character_sheet.py 与 slice_work_frames.py），
零 numpy/cv2/rembg 外部依赖。

输入映射（横版 3×2，推荐 1536×1024）:
  Col 0 (正面朝下): Row 0 = walk-down-a,  Row 1 = walk-down-b
  Col 1 (侧面朝右): Row 0 = walk-right-a, Row 1 = walk-right-b
  Col 2 (背面朝上): Row 0 = walk-up-a,    Row 1 = walk-up-b
  左向自动由对齐精校后的 right 水平镜像生成: walk-left-a, walk-left-b

输出:
  {out_art}/light/{subdir}/{id}-walk-{down,right,left,up}-{a,b}.png (8 张 228×368 RGBA)
  {out_art}/dark/{subdir}/{id}-walk-{down,right,left,up}-{a,b}.png  (8 张 228×368 RGBA)
  可选 --gif-out: 上排亮棋盘格 × 4 向、下排暗底 #181C26 × 4 向的 4 帧 220ms/帧 循环验收 GIF

注: 默认关闭脚底淡灰影清理（保护无投影走路图中的白袜与浅色鞋履），仅传入 --clean-shadow 时开启。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import slice_character_sheet as scs  # noqa: E402
import slice_work_frames as swf  # noqa: E402

DEFAULT_OUT_ART = REPO_ROOT / "mods" / "studio-office" / "art"
DEFAULT_SUBDIR = "people-3d-v2"
DEFAULT_GIF_DURATION_MS = 220
DEFAULT_REG_DX_RANGE = 14

# 无 ref stand 时的兜底参考（来自实测 people-3d-v2/0-stand.png）
FALLBACK_STAND_H = 260
FALLBACK_STAND_TOP_Y = 48
FALLBACK_HEAD_W = 95.0
DEFAULT_Y_FEET = 308

WALK_MIN_H = 236
WALK_MAX_H = 278
WALK_MAX_W = 206

# 3×2 固定列→方向映射: (col_idx, direction)
INPUT_GRID_COLS: tuple[str, str, str] = ("down", "right", "up")
OUTPUT_DIRS: tuple[str, str, str, str] = ("down", "right", "left", "up")
DIR_LABELS: dict[str, str] = {
    "down": "Down",
    "right": "Right",
    "left": "Left (mirror)",
    "up": "Up",
}


# ---------------------------------------------------------------------------
# 1. 参考 stand.png 测量
# ---------------------------------------------------------------------------

def measure_stand_reference(ref_path: Path | None) -> dict[str, Any]:
    """
    读取参考 stand.png 的真实高度、头宽（0%~30% P85）、头顶 y 与脚底 y。
    若不存在则回退默认值（260px / 95.0px / top=48 / y_feet=308）。
    """
    if ref_path is not None and ref_path.exists():
        with Image.open(ref_path) as im:
            rgba = im.convert("RGBA")
            alpha = rgba.getchannel("A")
            bbox = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
            if bbox is not None:
                crop = rgba.crop(bbox)
                stand_h = max(1, bbox[3] - bbox[1])
                hw = scs._estimate_head_width(crop, 0.0, 0.30)
                y_feet = bbox[3] if 298 <= bbox[3] <= 316 else DEFAULT_Y_FEET
                return {
                    "found": True,
                    "stand_h": stand_h,
                    "stand_top_y": bbox[1],
                    "target_head_w": hw if hw > 12.0 else FALLBACK_HEAD_W,
                    "y_feet": y_feet,
                    "raw_y_feet": bbox[3],
                }
    return {
        "found": False,
        "stand_h": FALLBACK_STAND_H,
        "stand_top_y": FALLBACK_STAND_TOP_Y,
        "target_head_w": FALLBACK_HEAD_W,
        "y_feet": DEFAULT_Y_FEET,
        "raw_y_feet": DEFAULT_Y_FEET,
    }


# ---------------------------------------------------------------------------
# 2. 成对尺度计算、脚底/头心对齐、水平微精校与水平镜像
# ---------------------------------------------------------------------------

def _tight_alpha_bottom(img: Image.Image, thresh: int = 8) -> int:
    alpha = img.getchannel("A")
    bbox = alpha.point(lambda v: 255 if v > thresh else 0).getbbox()
    return bbox[3] if bbox is not None else img.height


def _band_mad(
    buf_a: bytes,
    buf_b: bytes,
    w: int,
    h: int,
    bbox_a: tuple[int, int, int, int],
    y0_frac: float,
    y1_frac: float,
    pad_x: int = 18,
    alpha_weight: float = 1.0,
) -> float:
    ax0, ay0, ax1, ay1 = bbox_a
    ah = max(1, ay1 - ay0)
    y0 = max(0, ay0 + round(ah * y0_frac))
    y1 = min(h, ay0 + round(ah * y1_frac))
    x0 = max(0, ax0 - pad_x)
    x1 = min(w, ax1 + pad_x)
    if y1 <= y0 or x1 <= x0:
        return 0.0
    _, mad, _ = swf._region_sad_and_mad(
        buf_a, buf_b, w, h, x0, y0, x1, y1, dx=0, dy=0, step=1, alpha_weight=alpha_weight
    )
    return round(mad, 3)


def _align_resized_pair(
    res_a: Image.Image,
    res_b: Image.Image,
    y_feet: int,
    pair_scale: float,
    scale_reason: str,
    hw_a: float,
    hw_b: float,
    reg_dx_range: int = DEFAULT_REG_DX_RANGE,
    check_height_range: bool = True,
) -> tuple[Image.Image, Image.Image, dict[str, Any]]:
    """
    将已按统一 scale 缩放的 A/B 两帧做头部中心对齐 cx=108、脚底精准落 y_feet，
    并执行 dx ∈ [-reg_dx_range, reg_dx_range] 水平刚性微精校（锁死 dy=0）。
    """
    sw_a, sh_a = res_a.size
    sw_b, sh_b = res_b.size
    warnings: list[str] = []

    head_cx_a_local = scs._weighted_x_center(res_a, 0.0, 0.32)
    head_cx_b_local = scs._weighted_x_center(res_b, 0.0, 0.32)
    bot_a = _tight_alpha_bottom(res_a, thresh=8)
    bot_b = _tight_alpha_bottom(res_b, thresh=8)

    ax = max(0, min(scs.SPRITE_W - sw_a, round(scs.TARGET_CX - head_cx_a_local)))
    ay = max(0, min(scs.SPRITE_H - sh_a, y_feet - bot_a))
    base_bx = round(scs.TARGET_CX - head_cx_b_local)
    by = max(0, min(scs.SPRITE_H - sh_b, y_feet - bot_b))

    canvas_a = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    swf._paste_with_clip(canvas_a, res_a, ax, ay)

    init_bx_clamped = max(0, min(scs.SPRITE_W - sw_b, base_bx))
    canvas_b_init = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    swf._paste_with_clip(canvas_b_init, res_b, init_bx_clamped, by)

    alpha_a = canvas_a.getchannel("A")
    bbox_a = alpha_a.point(lambda v: 255 if v > 8 else 0).getbbox()
    if bbox_a is None:
        raise ValueError("行走基准帧 A 缩放后为空")

    ax0, ay0, ax1, ay1 = bbox_a
    ah = max(1, ay1 - ay0)
    hx0 = max(0, ax0 - 4)
    hx1 = min(scs.SPRITE_W, ax1 + 4)
    hy0 = max(0, ay0 - 2)
    hy1 = min(scs.SPRITE_H, ay0 + max(20, round(ah * 0.32)))

    buf_a = canvas_a.tobytes()
    buf_b0 = canvas_b_init.tobytes()

    best_sad = float("inf")
    best_dx = 0
    for dx in range(-reg_dx_range, reg_dx_range + 1):
        sad, _, _ = swf._region_sad_and_mad(
            buf_a, buf_b0, scs.SPRITE_W, scs.SPRITE_H, hx0, hy0, hx1, hy1, dx, 0, step=1, alpha_weight=1.5
        )
        if sad < best_sad - 1e-6 or (abs(sad - best_sad) <= 1e-6 and abs(dx) < abs(best_dx)):
            best_sad = sad
            best_dx = dx

    raw_bx = init_bx_clamped + best_dx
    final_bx = max(0, min(scs.SPRITE_W - sw_b, raw_bx))
    if final_bx != raw_bx:
        warnings.append(f"frame_b_x_clamped:{raw_bx}->{final_bx}")

    canvas_b = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    swf._paste_with_clip(canvas_b, res_b, final_bx, by)

    buf_b = canvas_b.tobytes()
    final_head_mad = _band_mad(buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, bbox_a, 0.0, 0.32, pad_x=6, alpha_weight=1.5)
    arm_motion = _band_mad(buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, bbox_a, 0.38, 0.62, pad_x=22)
    leg_motion = _band_mad(buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, bbox_a, 0.55, 1.00, pad_x=24)
    stride_motion = round(0.65 * leg_motion + 0.35 * arm_motion, 3)

    bbox_a_out, cov_a, y_feet_a = scs._compute_alpha_metrics(canvas_a)
    bbox_b_out, cov_b, y_feet_b = scs._compute_alpha_metrics(canvas_b)

    final_cx_a = ax + head_cx_a_local
    final_cx_b = final_bx + head_cx_b_local
    head_cx_diff = round(abs(final_cx_a - final_cx_b), 2)

    h_a = (bbox_a_out[3] - bbox_a_out[1]) if bbox_a_out else 0
    h_b = (bbox_b_out[3] - bbox_b_out[1]) if bbox_b_out else 0
    h_avg = round((h_a + h_b) / 2.0, 1)

    if check_height_range and (h_a < WALK_MIN_H or h_a > WALK_MAX_H or h_b < WALK_MIN_H or h_b > WALK_MAX_H):
        warnings.append(f"height_out_of_range:[{h_a},{h_b}]")
    if head_cx_diff > 6.0:
        warnings.append(f"head_cx_drift:{head_cx_diff}")
    if reg_dx_range > 0 and abs(best_dx) >= reg_dx_range:
        warnings.append(f"reg_dx_hit_limit:{best_dx}")
    if stride_motion < 2.5:
        warnings.append(f"low_stride_motion:{stride_motion}")

    metrics: dict[str, Any] = {
        "scale": round(pair_scale, 5),
        "scale_reason": scale_reason,
        "head_w_a": round(hw_a, 1),
        "head_w_b": round(hw_b, 1),
        "reg_dx": best_dx,
        "head_mad": final_head_mad,
        "head_cx_a": round(final_cx_a, 2),
        "head_cx_b": round(final_cx_b, 2),
        "head_cx_diff": head_cx_diff,
        "arm_motion_score": arm_motion,
        "leg_motion_score": leg_motion,
        "stride_motion_score": stride_motion,
        "height": h_avg,
        "y_feet": y_feet_a if y_feet_a == y_feet_b else [y_feet_a, y_feet_b],
        "poses": {
            "a": {"bbox": bbox_a_out, "y_feet": y_feet_a, "coverage": cov_a, "height": h_a},
            "b": {"bbox": bbox_b_out, "y_feet": y_feet_b, "coverage": cov_b, "height": h_b},
        },
        "warnings": warnings,
    }
    return canvas_a, canvas_b, metrics


def align_walk_pair_by_head(
    crop_a: Image.Image,
    crop_b: Image.Image,
    ref_info: dict[str, Any],
    reg_dx_range: int = DEFAULT_REG_DX_RANGE,
) -> tuple[Image.Image, Image.Image, dict[str, Any]]:
    """
    正面（down）与背面（up）成对缩放：以头宽均值对齐 stand 头宽，
    并施加高度 [236, 278]、宽度 <= 206 及顶边留白护栏。
    """
    y_feet = int(ref_info["y_feet"])
    target_head_w = float(ref_info["target_head_w"])
    stand_h = int(ref_info["stand_h"])

    hw_a = scs._estimate_head_width(crop_a, 0.0, 0.30)
    hw_b = scs._estimate_head_width(crop_b, 0.0, 0.30)
    hw_mean = (hw_a + hw_b) / 2.0

    max_bh = max(crop_a.height, crop_b.height)
    min_bh = min(crop_a.height, crop_b.height)
    max_bw = max(crop_a.width, crop_b.width)

    if hw_mean > 12.0:
        pair_scale = target_head_w / hw_mean
        scale_reason = "head_width_match_stand"
    else:
        pair_scale = float(stand_h) / max(1, max_bh)
        scale_reason = "height_fallback_stand"

    if max_bh * pair_scale > WALK_MAX_H:
        pair_scale = float(WALK_MAX_H) / max_bh
        scale_reason = "height_max_278_guard"
    elif min_bh * pair_scale < WALK_MIN_H:
        cand = float(WALK_MIN_H) / max(1, min_bh)
        pair_scale = min(cand, float(WALK_MAX_H) / max_bh)
        scale_reason = "height_min_236_guard"

    if max_bw * pair_scale > WALK_MAX_W:
        pair_scale = float(WALK_MAX_W) / max_bw
        scale_reason = "width_max_206_guard"

    max_allowed_h = y_feet - 6
    if max_bh * pair_scale > max_allowed_h:
        pair_scale = float(max_allowed_h) / max_bh
        scale_reason = "top_margin_guard"

    sw_a, sh_a = max(1, round(crop_a.width * pair_scale)), max(1, round(crop_a.height * pair_scale))
    sw_b, sh_b = max(1, round(crop_b.width * pair_scale)), max(1, round(crop_b.height * pair_scale))
    res_a = crop_a.resize((sw_a, sh_a), Image.Resampling.LANCZOS)
    res_b = crop_b.resize((sw_b, sh_b), Image.Resampling.LANCZOS)

    return _align_resized_pair(
        res_a, res_b, y_feet, pair_scale, scale_reason, hw_a, hw_b, reg_dx_range=reg_dx_range
    )


def align_side_pair_to_height(
    crop_a: Image.Image,
    crop_b: Image.Image,
    target_h: float,
    ref_info: dict[str, Any],
    reg_dx_range: int = DEFAULT_REG_DX_RANGE,
) -> tuple[Image.Image, Image.Image, dict[str, Any]]:
    """
    侧面朝右（right）成对缩放：按身高精确对齐 down 的渲染身高，
    防止正转侧行走时突然变矮/变高；并附加宽度与头宽异常安全护栏。
    """
    y_feet = int(ref_info["y_feet"])
    target_head_w = float(ref_info["target_head_w"])
    extra_warnings: list[str] = []

    hw_a = scs._estimate_head_width(crop_a, 0.0, 0.30)
    hw_b = scs._estimate_head_width(crop_b, 0.0, 0.30)
    hw_mean = (hw_a + hw_b) / 2.0

    raw_h_mean = (crop_a.height + crop_b.height) / 2.0
    max_bh = max(crop_a.height, crop_b.height)
    max_bw = max(crop_a.width, crop_b.width)

    pair_scale = float(target_h) / max(1.0, raw_h_mean)
    scale_reason = "height_match_down"

    # 头宽畸变安全护栏（正常侧脸约为正面 0.86~0.94×，超出 1.25× 才限幅，1.18× 仅告警）
    if target_head_w > 12.0 and hw_mean > 12.0:
        scaled_hw = hw_mean * pair_scale
        if scaled_hw > target_head_w * 1.25:
            pair_scale = (target_head_w * 1.25) / hw_mean
            scale_reason = "side_head_max_guard"
            extra_warnings.append(f"side_head_scaled_clamped:{scaled_hw:.1f}")
        elif scaled_hw > target_head_w * 1.18:
            extra_warnings.append(f"side_head_slightly_wide:{scaled_hw:.1f}")

    if max_bw * pair_scale > WALK_MAX_W:
        pair_scale = float(WALK_MAX_W) / max_bw
        scale_reason = "width_max_206_guard"

    max_allowed_h = y_feet - 6
    if max_bh * pair_scale > max_allowed_h:
        pair_scale = float(max_allowed_h) / max_bh
        scale_reason = "top_margin_guard"

    sw_a, sh_a = max(1, round(crop_a.width * pair_scale)), max(1, round(crop_a.height * pair_scale))
    sw_b, sh_b = max(1, round(crop_b.width * pair_scale)), max(1, round(crop_b.height * pair_scale))
    res_a = crop_a.resize((sw_a, sh_a), Image.Resampling.LANCZOS)
    res_b = crop_b.resize((sw_b, sh_b), Image.Resampling.LANCZOS)

    canvas_a, canvas_b, metrics = _align_resized_pair(
        res_a,
        res_b,
        y_feet,
        pair_scale,
        scale_reason,
        hw_a,
        hw_b,
        reg_dx_range=reg_dx_range,
        check_height_range=False,
    )
    if extra_warnings:
        metrics["warnings"] = extra_warnings + metrics["warnings"]
    return canvas_a, canvas_b, metrics


def mirror_right_to_left(
    right_a: Image.Image,
    right_b: Image.Image,
    right_metrics: dict[str, Any],
    y_feet: int,
) -> tuple[Image.Image, Image.Image, dict[str, Any]]:
    """
    整张水平镜像 walk-right-a / walk-right-b，并应用完全相同的水平平移 shift_x
    使翻转后的两帧均值头心精准落于 TARGET_CX=108，同时 100% 锁死两帧相对对齐精度。
    """
    flip_a = right_a.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    flip_b = right_b.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    bbox_fa = flip_a.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    bbox_fb = flip_b.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    if bbox_fa is None or bbox_fb is None:
        raise ValueError("walk-right 为空，无法镜像生成 walk-left")

    # 整画布 W=228 水平翻转后原 x 映射至 (W - 1) - x
    flip_cx_a_raw = (scs.SPRITE_W - 1) - float(right_metrics["head_cx_a"])
    flip_cx_b_raw = (scs.SPRITE_W - 1) - float(right_metrics["head_cx_b"])
    mean_flip_cx = (flip_cx_a_raw + flip_cx_b_raw) / 2.0
    shift_x = round(scs.TARGET_CX - mean_flip_cx)

    # 若共同平移导致合集 bbox 触边，则统一钳制 shift_x（绝不破坏 A/B 相对位置）
    min_x0 = min(bbox_fa[0], bbox_fb[0])
    max_x1 = max(bbox_fa[2], bbox_fb[2])
    min_shift = -min_x0
    max_shift = scs.SPRITE_W - max_x1
    warnings: list[str] = []
    if min_shift <= max_shift:
        clamped_shift = max(min_shift, min(max_shift, shift_x))
        if clamped_shift != shift_x:
            warnings.append(f"mirror_x_clamped:{shift_x}->{clamped_shift}")
            shift_x = clamped_shift

    canvas_a = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    canvas_b = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
    swf._paste_with_clip(canvas_a, flip_a, shift_x, 0)
    swf._paste_with_clip(canvas_b, flip_b, shift_x, 0)

    bbox_a_out, cov_a, y_feet_a = scs._compute_alpha_metrics(canvas_a)
    bbox_b_out, cov_b, y_feet_b = scs._compute_alpha_metrics(canvas_b)
    h_a = (bbox_a_out[3] - bbox_a_out[1]) if bbox_a_out else 0
    h_b = (bbox_b_out[3] - bbox_b_out[1]) if bbox_b_out else 0
    h_avg = round((h_a + h_b) / 2.0, 1)

    final_cx_a = round(flip_cx_a_raw + shift_x, 2)
    final_cx_b = round(flip_cx_b_raw + shift_x, 2)
    head_cx_diff = round(abs(final_cx_a - final_cx_b), 2)
    if head_cx_diff > 6.0:
        warnings.append(f"head_cx_drift:{head_cx_diff}")

    metrics: dict[str, Any] = {
        "mirrored_from": "right",
        "mirror_shift_x": shift_x,
        "scale": right_metrics["scale"],
        "scale_reason": "mirror_from_right",
        "head_w_a": right_metrics["head_w_a"],
        "head_w_b": right_metrics["head_w_b"],
        "reg_dx": -int(right_metrics["reg_dx"]),
        "head_mad": right_metrics["head_mad"],
        "head_cx_a": final_cx_a,
        "head_cx_b": final_cx_b,
        "head_cx_diff": head_cx_diff,
        "arm_motion_score": right_metrics["arm_motion_score"],
        "leg_motion_score": right_metrics["leg_motion_score"],
        "stride_motion_score": right_metrics["stride_motion_score"],
        "height": h_avg,
        "y_feet": y_feet_a if y_feet_a == y_feet_b else [y_feet_a, y_feet_b],
        "poses": {
            "a": {"bbox": bbox_a_out, "y_feet": y_feet_a, "coverage": cov_a, "height": h_a},
            "b": {"bbox": bbox_b_out, "y_feet": y_feet_b, "coverage": cov_b, "height": h_b},
        },
        "warnings": warnings,
    }
    return canvas_a, canvas_b, metrics


# ---------------------------------------------------------------------------
# 3. 四方向 4 帧循环验收 GIF（上排亮棋盘格 + 下排暗底 #181C26）
# ---------------------------------------------------------------------------

def build_walk4_qa_gif(
    char_id: str,
    light_sprites: dict[str, Image.Image],
    dark_sprites: dict[str, Image.Image],
    dir_metrics: dict[str, Any],
    ref_info: dict[str, Any],
    gif_out: Path,
    duration_ms: int = DEFAULT_GIF_DURATION_MS,
) -> None:
    """
    生成 4 帧 220ms/帧 无限循环四向验收 GIF:
      Frame 0: a (0px)
      Frame 1: a (-3px)
      Frame 2: b (0px)
      Frame 3: b (-3px)
    横向 4 列: Down, Right, Left (mirror), Up
    上排: 亮棋盘格底（绿头顶线 / 红脚底线 / 蓝中心线）
    下排: 暗色 #181C26 深底（同参考虚线）
    """
    pad = 16
    gap = 12
    title_h = 34
    label_h = 22
    row_gap = 28
    footer_h = 26

    row_w = len(OUTPUT_DIRS) * scs.SPRITE_W + (len(OUTPUT_DIRS) - 1) * gap
    canvas_w = pad * 2 + row_w
    canvas_h = pad + title_h + label_h + scs.SPRITE_H + row_gap + label_h + scs.SPRITE_H + footer_h + pad

    y_feet = int(ref_info["y_feet"])
    stand_top_y = int(ref_info["stand_top_y"])
    font = ImageFont.load_default()
    schedule = (("a", 0), ("a", -3), ("b", 0), ("b", -3))

    frames_rgba: list[Image.Image] = []
    for idx, (phase, bob) in enumerate(schedule):
        frame = Image.new("RGBA", (canvas_w, canvas_h), (246, 248, 251, 255))
        draw = ImageDraw.Draw(frame, "RGBA")

        title = (
            f"WALK-4DIR QA id={char_id}  frame={idx + 1}/4 ({phase.upper()}, bob={bob}px, {duration_ms}ms)  "
            f"y_feet={y_feet}  stand_h={ref_info['stand_h']}"
        )
        draw.text((pad, pad + 8), title, fill=(32, 38, 48, 255), font=font)

        row0_y = pad + title_h + label_h
        row1_y = row0_y + scs.SPRITE_H + row_gap + label_h

        # 下排深色面板背景
        draw.rounded_rectangle(
            [pad - 6, row1_y - label_h - 6, canvas_w - pad + 6, row1_y + scs.SPRITE_H + 8],
            radius=10,
            fill=(24, 28, 38, 255),
        )

        for col_idx, dname in enumerate(OUTPUT_DIRS):
            gx = pad + col_idx * (scs.SPRITE_W + gap)
            key = f"{dname}-{phase}"
            dm = dir_metrics[dname]

            # 上排亮棋盘格
            tag_l = f"L:{DIR_LABELS[dname]}  h={dm['height']}  s={dm['scale']:.3f}"
            draw.text((gx + 2, row0_y - 16), tag_l, fill=(52, 60, 74, 255), font=font)

            tile_l = scs._make_checkerboard(scs.SPRITE_W, scs.SPRITE_H, tile=16)
            tl_d = ImageDraw.Draw(tile_l, "RGBA")
            scs._draw_dashed_hline(tl_d, 0, scs.SPRITE_W - 1, stand_top_y, (38, 178, 92, 200))
            scs._draw_dashed_hline(tl_d, 0, scs.SPRITE_W - 1, y_feet, (228, 72, 72, 210))
            scs._draw_dashed_vline(tl_d, scs.TARGET_CX, 0, scs.SPRITE_H - 1, (72, 128, 228, 120))
            spr_l = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
            swf._paste_with_clip(spr_l, light_sprites[key], 0, bob)
            tile_l = Image.alpha_composite(tile_l, spr_l)
            frame.paste(tile_l, (gx, row0_y))
            draw.rectangle([gx, row0_y, gx + scs.SPRITE_W - 1, row0_y + scs.SPRITE_H - 1], outline=(182, 190, 204, 255), width=1)

            # 下排暗底 #181C26
            tag_d = f"D:{dname}-{phase}  dx={dm['reg_dx']}  st={dm['stride_motion_score']:.1f}"
            draw.text((gx + 2, row1_y - 16), tag_d, fill=(210, 216, 230, 255), font=font)

            tile_d = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (24, 28, 38, 255))
            td_d = ImageDraw.Draw(tile_d, "RGBA")
            scs._draw_dashed_hline(td_d, 0, scs.SPRITE_W - 1, stand_top_y, (78, 210, 124, 170))
            scs._draw_dashed_hline(td_d, 0, scs.SPRITE_W - 1, y_feet, (255, 118, 118, 180))
            scs._draw_dashed_vline(td_d, scs.TARGET_CX, 0, scs.SPRITE_H - 1, (118, 168, 255, 110))
            spr_d = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
            swf._paste_with_clip(spr_d, dark_sprites[key], 0, bob)
            tile_d = Image.alpha_composite(tile_d, spr_d)
            frame.paste(tile_d, (gx, row1_y))
            draw.rectangle([gx, row1_y, gx + scs.SPRITE_W - 1, row1_y + scs.SPRITE_H - 1], outline=(58, 66, 84, 255), width=1)

        footer = (
            f"green=stand_top({stand_top_y})  red=y_feet({y_feet})  blue=cx({scs.TARGET_CX})  "
            f"down_cx_diff={dir_metrics['down']['head_cx_diff']}  right_h={dir_metrics['right']['height']}  "
            f"left_h={dir_metrics['left']['height']}  up_h={dir_metrics['up']['height']}"
        )
        draw.text((pad, row1_y + scs.SPRITE_H + 12), footer, fill=(84, 92, 108, 255), font=font)
        frames_rgba.append(frame)

    gif_out.parent.mkdir(parents=True, exist_ok=True)
    pal_frames = swf._quantize_gif_frames(frames_rgba)
    pal_frames[0].save(
        gif_out,
        format="GIF",
        save_all=True,
        append_images=pal_frames[1:],
        duration=duration_ms,
        loop=0,
        optimize=False,
    )


# ---------------------------------------------------------------------------
# 4. 单角色与批量处理入口
# ---------------------------------------------------------------------------

def process_walk_sheet(
    sheet_path: Path,
    char_id: str,
    out_art: Path,
    subdir: str = DEFAULT_SUBDIR,
    ref_stand: Path | None = None,
    tol: int = scs.DEFAULT_TOL,
    feather: int = scs.DEFAULT_FEATHER,
    min_comp_ratio: float = scs.DEFAULT_MIN_COMP_RATIO,
    clean_shadow: bool = False,
    reg_dx_range: int = DEFAULT_REG_DX_RANGE,
    gif_out: Path | None = None,
    gif_duration_ms: int = DEFAULT_GIF_DURATION_MS,
) -> dict[str, Any]:
    """
    执行单张 3×2 四向行走表切图、抠图、等高对齐、水平镜像与 16 PNG 输出。
    默认关闭 clean_shadow 以保护白袜与浅色鞋履。
    """
    with Image.open(sheet_path) as raw_im:
        sheet = raw_im.convert("RGBA")
    w, h = sheet.size

    is_transparent, global_bg_rgb = scs.detect_background_mode(sheet)
    x_splits, y_splits = scs.compute_grid_splits(sheet, is_transparent, global_bg_rgb)

    cropped_map: dict[str, Image.Image] = {}
    cell_meta: dict[str, Any] = {}
    for row_idx, phase in enumerate(("a", "b")):
        for col_idx, dname in enumerate(INPUT_GRID_COLS):
            key = f"{dname}-{phase}"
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
            cropped_map[key] = cropped
            cell_meta[key] = meta

    effective_ref = ref_stand if ref_stand is not None else (out_art / "light" / subdir / f"{char_id}-stand.png")
    ref_info = measure_stand_reference(effective_ref)
    y_feet = int(ref_info["y_feet"])

    global_warnings: list[str] = []
    if not ref_info["found"]:
        global_warnings.append(f"ref_stand_missing_used_default:{effective_ref}")

    light_sprites: dict[str, Image.Image] = {}
    dark_sprites: dict[str, Image.Image] = {}
    dir_metrics: dict[str, Any] = {}

    # 1) down（正面）与 up（背面）按 stand 头宽成对对齐
    down_a, down_b, down_m = align_walk_pair_by_head(
        cropped_map["down-a"], cropped_map["down-b"], ref_info=ref_info, reg_dx_range=reg_dx_range
    )
    light_sprites["down-a"], light_sprites["down-b"] = down_a, down_b
    dir_metrics["down"] = down_m

    up_a, up_b, up_m = align_walk_pair_by_head(
        cropped_map["up-a"], cropped_map["up-b"], ref_info=ref_info, reg_dx_range=reg_dx_range
    )
    light_sprites["up-a"], light_sprites["up-b"] = up_a, up_b
    dir_metrics["up"] = up_m

    # 2) right（右侧身）按身高精确对齐 down 渲染身高，保证转侧身不变矮/变高
    right_a, right_b, right_m = align_side_pair_to_height(
        cropped_map["right-a"],
        cropped_map["right-b"],
        target_h=float(down_m["height"]),
        ref_info=ref_info,
        reg_dx_range=reg_dx_range,
    )
    light_sprites["right-a"], light_sprites["right-b"] = right_a, right_b
    dir_metrics["right"] = right_m

    # 3) left（左侧身）由对齐精校后的 right 水平镜像并按翻转头心居中生成
    left_a, left_b, left_m = mirror_right_to_left(right_a, right_b, right_m, y_feet=y_feet)
    light_sprites["left-a"], light_sprites["left-b"] = left_a, left_b
    dir_metrics["left"] = left_m

    # 写入 light / dark 共 16 张 228×368 RGBA PNG
    light_dir = out_art / "light" / subdir
    dark_dir = out_art / "dark" / subdir
    light_dir.mkdir(parents=True, exist_ok=True)
    dark_dir.mkdir(parents=True, exist_ok=True)

    for dname in OUTPUT_DIRS:
        dm = dir_metrics[dname]
        for wtxt in dm["warnings"]:
            global_warnings.append(f"{dname}:{wtxt}")
        for phase in ("a", "b"):
            key = f"{dname}-{phase}"
            spr_l = light_sprites[key]
            spr_d = scs.apply_dark_theme(spr_l)
            dark_sprites[key] = spr_d
            spr_l.save(light_dir / f"{char_id}-walk-{key}.png", "PNG")
            spr_d.save(dark_dir / f"{char_id}-walk-{key}.png", "PNG")
            if key in cell_meta:
                dm["poses"][phase]["shadow_cleaned_px"] = cell_meta[key]["shadow_cleaned_px"]
                dm["poses"][phase]["removed_noise_px"] = cell_meta[key]["removed_noise_px"]

    if gif_out is not None:
        build_walk4_qa_gif(
            char_id=char_id,
            light_sprites=light_sprites,
            dark_sprites=dark_sprites,
            dir_metrics=dir_metrics,
            ref_info=ref_info,
            gif_out=gif_out,
            duration_ms=gif_duration_ms,
        )

    return {
        "id": char_id,
        "walk_sheet": str(sheet_path),
        "sheet_size": [w, h],
        "mode": "transparent" if is_transparent else "opaque",
        "clean_shadow": clean_shadow,
        "splits": {"x": x_splits, "y": y_splits},
        "ref_stand": str(effective_ref),
        "ref_stand_found": ref_info["found"],
        "target_head_w": round(ref_info["target_head_w"], 1),
        "stand_h": ref_info["stand_h"],
        "y_feet_target": y_feet,
        "directions": dir_metrics,
        "gif_path": str(gif_out) if gif_out is not None else None,
        "warnings": global_warnings,
    }


def _discover_walk_sheets(raw_dir: Path) -> list[tuple[str, Path]]:
    """
    批量扫描 walk4_{id}.png 与 walk_{id}.png；
    若同一 id 两者同时存在，优先使用 walk4_{id}.png。
    """
    pat = re.compile(r"^(walk4|walk)_(.+)\.png$", re.IGNORECASE)
    picked: dict[str, tuple[int, Path]] = {}
    for fp in raw_dir.iterdir():
        if not fp.is_file():
            continue
        m = pat.match(fp.name)
        if not m:
            continue
        prefix = m.group(1).lower()
        cid = m.group(2)
        prio = 2 if prefix == "walk4" else 1
        old = picked.get(cid)
        if old is None or prio > old[0]:
            picked[cid] = (prio, fp)

    items = [(cid, val[1]) for cid, val in picked.items()]

    def _sort_key(item: tuple[str, Path]) -> tuple[int, int, str]:
        cid = item[0]
        if cid.isdigit():
            return (0, int(cid), cid)
        return (1, 0, cid)

    items.sort(key=_sort_key)
    return items


def _resolve_batch_gif_path(gif_out: Path | None, char_id: str, total: int) -> Path | None:
    if gif_out is None:
        return None
    if total == 1 and gif_out.suffix.lower() == ".gif":
        return gif_out
    if gif_out.suffix.lower() == ".gif":
        return gif_out.with_name(f"{gif_out.stem}_{char_id}.gif")
    return gif_out / f"walk_qa_{char_id}.gif"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Herdr 3×2 四方向行走双帧切图、等高对齐与循环 GIF 验收管线")
    # 单张模式
    p.add_argument("--walk-sheet", type=str, default=None, help="输入 3×2 四向行走表 PNG 路径")
    p.add_argument("--id", type=str, default=None, help="角色 ID")
    p.add_argument("--ref-stand", type=str, default=None, help="参考 stand.png 路径")
    # 批量模式
    p.add_argument("--raw-dir", type=str, default=None, help="批量扫描 walk4_{id}.png / walk_{id}.png 的目录")
    p.add_argument("--ref-dir", type=str, default=None, help="批量模式下参考 {id}-stand.png 所在目录")
    # 输出
    p.add_argument("--out-art", type=str, default=str(DEFAULT_OUT_ART), help="精灵输出根目录")
    p.add_argument("--subdir", type=str, default=DEFAULT_SUBDIR, help="light/dark 下子目录（默认 people-3d-v2）")
    p.add_argument("--gif-out", type=str, default=None, help="动态验收 GIF 输出路径（或批量目录）")
    p.add_argument("--gif-duration", type=int, default=DEFAULT_GIF_DURATION_MS, help="GIF 每帧时长 ms（默认 220）")
    # 算法参数
    p.add_argument("--tol", type=int, default=scs.DEFAULT_TOL, help="背景 Flood-Fill 主容差（默认 26）")
    p.add_argument("--feather", type=int, default=scs.DEFAULT_FEATHER, help="边缘平滑过渡容差（默认 18）")
    p.add_argument("--reg-dx-range", type=int, default=DEFAULT_REG_DX_RANGE, help="头部水平刚性精校半径（默认 14）")
    p.add_argument("--min-component-ratio", type=float, default=scs.DEFAULT_MIN_COMP_RATIO, help="最大连通分量保留比例（默认 0.015）")
    p.add_argument("--clean-shadow", action="store_true", default=False, help="开启脚底极淡灰影清理（默认关闭以保护白袜与浅色鞋履）")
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
        jobs = _discover_walk_sheets(raw_dir)
        if not jobs:
            print(f"错误: 在 {raw_dir} 中未找到 walk4_*.png 或 walk_*.png", file=sys.stderr)
            return 1
        ref_dir = Path(args.ref_dir) if args.ref_dir else (out_art / "light" / args.subdir)
        items: list[dict[str, Any]] = []
        for cid, fp in jobs:
            res = process_walk_sheet(
                sheet_path=fp,
                char_id=cid,
                out_art=out_art,
                subdir=args.subdir,
                ref_stand=ref_dir / f"{cid}-stand.png",
                tol=args.tol,
                feather=args.feather,
                min_comp_ratio=args.min_component_ratio,
                clean_shadow=args.clean_shadow,
                reg_dx_range=args.reg_dx_range,
                gif_out=_resolve_batch_gif_path(gif_out, cid, len(jobs)),
                gif_duration_ms=args.gif_duration,
            )
            items.append(res)
        print(json.dumps({"mode": "batch", "processed": len(items), "items": items}, ensure_ascii=False, indent=2))
        return 0

    if not args.walk_sheet or args.id is None:
        print("错误: 单张模式需要 --walk-sheet 和 --id（或使用 --raw-dir 批量模式）", file=sys.stderr)
        return 2

    ref_stand = Path(args.ref_stand) if args.ref_stand else None
    report = process_walk_sheet(
        sheet_path=Path(args.walk_sheet),
        char_id=str(args.id),
        out_art=out_art,
        subdir=args.subdir,
        ref_stand=ref_stand,
        tol=args.tol,
        feather=args.feather,
        min_comp_ratio=args.min_component_ratio,
        clean_shadow=args.clean_shadow,
        reg_dx_range=args.reg_dx_range,
        gif_out=gif_out,
        gif_duration_ms=args.gif_duration,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
