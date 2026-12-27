#!/usr/bin/env python3
"""
tests/test_slice_walk_frames.py
验证 tools/bake/slice_walk_frames.py 的 3×2 四方向行走切图、默认关闭淡影清理保护白袜、
正面/背面头宽对齐、右侧身等高对齐、左侧身自动水平镜像、16 张 PNG 输出、4 向循环 GIF 与批量 CLI。
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPT_PATH = REPO_ROOT / "tools" / "bake" / "slice_walk_frames.py"
sys.path.insert(0, str(REPO_ROOT / "tools" / "bake"))

import slice_walk_frames as swalk  # noqa: E402


def _draw_walk4_figure(
    canvas: Image.Image,
    cx: int,
    y_bottom: int,
    direction: str,
    phase: str,
    *,
    body_h: int = 330,
    with_sock_crease: bool = False,
    with_ground_shadow: bool = False,
) -> None:
    """
    在 canvas 上绘制 3×2 四向行走合成人物:
      direction: "down" | "right" | "up"
      phase:     "a" | "b"
    """
    draw = ImageDraw.Draw(canvas, "RGBA")
    outline = (36, 40, 52, 255)
    hair = (44, 38, 54, 255)
    skin = (248, 212, 188, 255)
    coat = (76, 114, 152, 255)
    shirt = (255, 255, 255, 255)
    pants = (48, 58, 86, 255)
    sock_crease = (214, 216, 220, 255)  # 模拟白袜上的极浅灰折痕
    shoe_dark = (42, 46, 60, 255)
    marker_red = (232, 62, 62, 255)  # 仅在 right 朝右一侧绘制鲜红标记，验证翻转

    sc = body_h / 330.0

    def s(val: float) -> int:
        return round(val * sc)

    head_cy = y_bottom - s(258)
    torso_top = y_bottom - s(198)
    torso_bot = y_bottom - s(92)
    sign = 1 if phase == "a" else -1

    if with_ground_shadow:
        draw.ellipse(
            [cx - s(72), y_bottom - s(10), cx + s(72), y_bottom + s(12)],
            fill=(206, 208, 212, 255),
        )

    if direction == "right":
        # 侧身朝右：前后跨步明显，头宽略窄于正面（约 0.90×），前方有鲜红鞋尖与红点鼻头
        front_dx = sign * s(48)
        back_dx = -sign * s(48)
        for leg_dx, is_front in ((back_dx, False), (front_dx, True)):
            col_p = (40, 48, 72, 255) if not is_front else pants
            draw.polygon(
                [
                    (cx - s(10), torso_bot - s(8)),
                    (cx + s(10), torso_bot - s(8)),
                    (cx + leg_dx + s(14), y_bottom - s(14)),
                    (cx + leg_dx - s(14), y_bottom - s(14)),
                ],
                fill=col_p,
                outline=outline,
            )
            draw.rounded_rectangle(
                [cx + leg_dx - s(14), y_bottom - s(20), cx + leg_dx + s(32), y_bottom],
                radius=s(7),
                fill=shoe_dark,
                outline=outline,
                width=2,
            )
            if is_front:
                # 鲜红朝右鞋尖
                draw.rectangle(
                    [cx + leg_dx + s(16), y_bottom - s(18), cx + leg_dx + s(30), y_bottom - s(4)],
                    fill=marker_red,
                )

        # 侧身摆臂
        arm_dx = -sign * s(36)
        draw.polygon(
            [
                (cx - s(8), torso_top + s(20)),
                (cx + arm_dx + s(14), torso_top + s(88)),
                (cx + arm_dx - s(10), torso_top + s(94)),
                (cx - s(18), torso_top + s(32)),
            ],
            fill=coat,
            outline=outline,
        )
        draw.ellipse(
            [cx + arm_dx - s(12), torso_top + s(82), cx + arm_dx + s(16), torso_top + s(108)],
            fill=skin,
            outline=outline,
            width=2,
        )

        # 侧身躯干 + 背后小深蓝背包（位于左侧，镜像后应跑到右侧）
        draw.rounded_rectangle(
            [cx - s(48), torso_top + s(14), cx - s(22), torso_bot - s(12)],
            radius=s(8),
            fill=(56, 72, 108, 255),
            outline=outline,
            width=2,
        )
        draw.rounded_rectangle(
            [cx - s(32), torso_top, cx + s(34), torso_bot],
            radius=s(16),
            fill=coat,
            outline=outline,
            width=3,
        )

        # 侧脸头部（宽 = 0.90 × 正面 58）
        rx, ry = s(52), s(58)
        draw.ellipse([cx - rx, head_cy - ry, cx + rx, head_cy + ry], fill=skin, outline=outline, width=3)
        draw.pieslice([cx - rx, head_cy - ry, cx + rx, head_cy + ry], start=130, end=330, fill=hair, outline=outline, width=2)
        # 鲜红朝右标记（前脸红鼻头/腮红点）
        draw.ellipse([cx + s(34), head_cy + s(4), cx + s(50), head_cy + s(20)], fill=marker_red)
        draw.ellipse([cx + s(18), head_cy - s(8), cx + s(30), head_cy + s(4)], fill=(26, 22, 32, 255))
        return

    # 正面（down）与背面（up）
    left_dx = sign * s(36)
    right_dx = -sign * s(36)
    for leg_dx in (left_dx, right_dx):
        hip_x = cx + (s(14) if leg_dx > 0 else -s(14))
        foot_x = cx + leg_dx
        draw.polygon(
            [
                (hip_x - s(14), torso_bot - s(6)),
                (hip_x + s(14), torso_bot - s(6)),
                (foot_x + s(15), y_bottom - s(30)),
                (foot_x - s(15), y_bottom - s(30)),
            ],
            fill=pants,
            outline=outline,
        )
        # 白袜脚踝段 + 无深色底边隔离的淡灰折痕（若误开 clean_shadow 会被啃食）
        draw.rectangle(
            [foot_x - s(16), y_bottom - s(32), foot_x + s(16), y_bottom - s(14)],
            fill=sock_crease if with_sock_crease else (246, 246, 248, 255),
        )
        draw.rounded_rectangle(
            [foot_x - s(22), y_bottom - s(16), foot_x + s(22), y_bottom],
            radius=s(6),
            fill=shoe_dark,
            outline=outline,
            width=2,
        )

    # 反相摆臂
    l_arm_dx = -sign * s(28)
    r_arm_dx = sign * s(28)
    draw.polygon(
        [
            (cx - s(46), torso_top + s(18)),
            (cx - s(76) + l_arm_dx, torso_top + s(86)),
            (cx - s(54) + l_arm_dx, torso_top + s(94)),
            (cx - s(34), torso_top + s(36)),
        ],
        fill=coat,
        outline=outline,
    )
    draw.ellipse([cx - s(78) + l_arm_dx, torso_top + s(82), cx - s(52) + l_arm_dx, torso_top + s(106)], fill=skin, outline=outline, width=2)
    draw.polygon(
        [
            (cx + s(46), torso_top + s(18)),
            (cx + s(76) + r_arm_dx, torso_top + s(86)),
            (cx + s(54) + r_arm_dx, torso_top + s(94)),
            (cx + s(34), torso_top + s(36)),
        ],
        fill=coat,
        outline=outline,
    )
    draw.ellipse([cx + s(52) + r_arm_dx, torso_top + s(82), cx + s(78) + r_arm_dx, torso_top + s(106)], fill=skin, outline=outline, width=2)

    draw.rounded_rectangle([cx - s(48), torso_top, cx + s(48), torso_bot], radius=s(18), fill=coat, outline=outline, width=3)
    if direction == "down":
        draw.rounded_rectangle([cx - s(22), torso_top + s(12), cx + s(22), torso_top + s(80)], radius=s(6), fill=shirt, outline=outline, width=2)

    hr = s(58)
    if direction == "up":
        draw.ellipse([cx - hr, head_cy - hr, cx + hr, head_cy + hr], fill=hair, outline=outline, width=3)
    else:
        draw.ellipse([cx - hr, head_cy - hr, cx + hr, head_cy + hr], fill=skin, outline=outline, width=3)
        draw.pieslice([cx - hr, head_cy - hr, cx + hr, head_cy + hr], start=185, end=355, fill=hair, outline=outline, width=2)
        for side in (-1, 1):
            ex = cx + side * s(20)
            ey = head_cy + s(6)
            draw.ellipse([ex - s(9), ey - s(7), ex + s(9), ey + s(7)], fill=(255, 255, 255, 255), outline=outline, width=2)
            draw.ellipse([ex - s(4), ey - s(4), ex + s(4), ey + s(4)], fill=(26, 22, 32, 255))


def _build_walk4_sheet(
    size: tuple[int, int] = (1536, 1024),
    bg_rgba: tuple[int, int, int, int] = (255, 255, 255, 255),
    *,
    with_sock_crease: bool = True,
    with_ground_shadow: bool = False,
) -> Image.Image:
    w, h = size
    sheet = Image.new("RGBA", (w, h), bg_rgba)
    col_x = [round(w / 6), round(w / 2), round(5 * w / 6)]
    row_y = [round(h * 0.45), round(h * 0.92)]
    bh_front = round(h * 0.34)
    bh_side = round(h * 0.30)  # 故意让侧面原始身高略矮于正面，检验身高对齐 down

    for r_idx, phase in enumerate(("a", "b")):
        _draw_walk4_figure(sheet, col_x[0], row_y[r_idx], "down", phase, body_h=bh_front, with_sock_crease=with_sock_crease, with_ground_shadow=with_ground_shadow)
        _draw_walk4_figure(sheet, col_x[1], row_y[r_idx], "right", phase, body_h=bh_side, with_sock_crease=with_sock_crease, with_ground_shadow=with_ground_shadow)
        _draw_walk4_figure(sheet, col_x[2], row_y[r_idx], "up", phase, body_h=bh_front, with_sock_crease=with_sock_crease, with_ground_shadow=with_ground_shadow)
    return sheet


def _build_ref_stand(path: Path) -> None:
    canvas = Image.new("RGBA", (228, 368), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, "RGBA")
    draw.ellipse([61, 48, 155, 142], fill=(248, 212, 188, 255), outline=(36, 40, 52, 255), width=2)
    draw.pieslice([61, 48, 155, 142], start=185, end=355, fill=(44, 38, 54, 255))
    draw.rounded_rectangle([72, 140, 144, 226], radius=12, fill=(76, 114, 152, 255))
    draw.rectangle([78, 224, 102, 307], fill=(48, 58, 86, 255))
    draw.rectangle([114, 224, 138, 307], fill=(48, 58, 86, 255))
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path, "PNG")


def _red_marker_mean_x(img: Image.Image) -> float:
    raw = img.tobytes()
    w, h = img.size
    xs: list[int] = []
    for y in range(h):
        roff = y * w * 4
        for x in range(w):
            i = roff + x * 4
            if raw[i + 3] > 200 and raw[i] > 200 and raw[i + 1] < 100 and raw[i + 2] < 100:
                xs.append(x)
    return sum(xs) / max(1, len(xs))


class SliceWalkFramesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = REPO_ROOT / ".tmp_test_slice_walk_frames"
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)
        self.tmp_root.mkdir(parents=True)
        self.out_art = self.tmp_root / "art"

    def tearDown(self) -> None:
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)

    def test_3x2_four_direction_sheet_white_socks_mirror_and_gif(self) -> None:
        ref_stand = self.out_art / "light" / "people-3d-v2" / "0-stand.png"
        _build_ref_stand(ref_stand)

        sheet = _build_walk4_sheet((1536, 1024), (255, 255, 255, 255), with_sock_crease=True)
        sheet_path = self.tmp_root / "walk4_0.png"
        sheet.save(sheet_path, "PNG")
        gif_path = self.tmp_root / "walk_qa_0.gif"

        report = swalk.process_walk_sheet(
            sheet_path=sheet_path,
            char_id="0",
            out_art=self.out_art,
            subdir="people-3d-v2",
            ref_stand=ref_stand,
            gif_out=gif_path,
        )

        self.assertEqual(report["mode"], "opaque")
        self.assertFalse(report["clean_shadow"])
        self.assertTrue(report["ref_stand_found"])

        # 验证全部 16 张 228×368 RGBA PNG，且 dark alpha 完全一致
        for dname in swalk.OUTPUT_DIRS:
            dm = report["directions"][dname]
            self.assertGreater(dm["stride_motion_score"], 10.0, f"{dname}: {dm}")
            self.assertLessEqual(dm["head_cx_diff"], 2.0, f"{dname}: {dm}")
            for phase in ("a", "b"):
                lp = self.out_art / "light" / "people-3d-v2" / f"0-walk-{dname}-{phase}.png"
                dp = self.out_art / "dark" / "people-3d-v2" / f"0-walk-{dname}-{phase}.png"
                self.assertTrue(lp.exists(), f"missing {lp}")
                self.assertTrue(dp.exists(), f"missing {dp}")
                with Image.open(lp) as il, Image.open(dp) as id_:
                    self.assertEqual(il.size, (228, 368))
                    self.assertEqual(id_.size, (228, 368))
                    self.assertEqual(il.mode, "RGBA")
                    self.assertEqual(id_.mode, "RGBA")
                    self.assertEqual(il.getchannel("A").tobytes(), id_.getchannel("A").tobytes())
                self.assertEqual(dm["poses"][phase]["y_feet"], 308)
                if dname != "left":
                    self.assertEqual(dm["poses"][phase]["shadow_cleaned_px"], 0)

        # 四向等高：right / left 渲染身高严格对齐 down 渲染身高（误差 <= 2px）
        down_h = report["directions"]["down"]["height"]
        right_h = report["directions"]["right"]["height"]
        left_h = report["directions"]["left"]["height"]
        self.assertAlmostEqual(right_h, down_h, delta=2.0)
        self.assertAlmostEqual(left_h, down_h, delta=2.0)
        self.assertEqual(report["directions"]["left"]["mirrored_from"], "right")
        # 镜像严禁放大头心漂移：left head_cx_diff 必须 <= right head_cx_diff + 0.5
        self.assertLessEqual(
            report["directions"]["left"]["head_cx_diff"],
            report["directions"]["right"]["head_cx_diff"] + 0.5,
        )

        # 验证白衬衫与淡灰折痕白袜 100% 完好未误啃
        with Image.open(self.out_art / "light" / "people-3d-v2" / "0-walk-down-a.png") as da:
            sb = report["directions"]["down"]["poses"]["a"]["bbox"]
            shirt_px = da.getpixel((108, sb[1] + round((sb[3] - sb[1]) * 0.50)))
            self.assertEqual(shirt_px[3], 255)
            self.assertGreater(shirt_px[0], 245)
            # 采样脚踝淡灰折痕白袜像素（y=292 左右应有大量 RGB≈214..220 且 α=255 像素）
            sock_hits = 0
            for x in range(sb[0], sb[2]):
                px = da.getpixel((x, 290))
                if px[3] == 255 and 200 <= px[0] <= 230 and 200 <= px[1] <= 230 and 200 <= px[2] <= 235:
                    sock_hits += 1
            self.assertGreater(sock_hits, 8)

        # 验证水平镜像方向正确（right 鲜红标记在 cx=108 右侧，left 在左侧且对称）
        with (
            Image.open(self.out_art / "light" / "people-3d-v2" / "0-walk-right-a.png") as ra,
            Image.open(self.out_art / "light" / "people-3d-v2" / "0-walk-left-a.png") as la,
        ):
            rx = _red_marker_mean_x(ra)
            lx = _red_marker_mean_x(la)
        self.assertGreater(rx, 118.0)
        self.assertLess(lx, 98.0)
        self.assertAlmostEqual((rx - 108.0), (108.0 - lx), delta=4.0)

        # 验证 4 向 4 帧循环验收 GIF 合法（上排亮棋盘格 + 下排暗底 #181C26）
        self.assertTrue(gif_path.exists())
        with Image.open(gif_path) as gif:
            self.assertEqual(gif.format, "GIF")
            self.assertEqual(getattr(gif, "n_frames", 1), 4)
            self.assertEqual(gif.info.get("duration"), 220)
            self.assertEqual(gif.info.get("loop"), 0)
            self.assertGreater(gif.width, 900)
            self.assertGreater(gif.height, 800)

    def test_batch_cli_prefers_walk4_and_transparent_sheet(self) -> None:
        raw_dir = self.tmp_root / "raw"
        gif_dir = self.tmp_root / "gifs"
        raw_dir.mkdir(parents=True)
        _build_ref_stand(self.out_art / "light" / "people-3d-v2" / "5-stand.png")

        # 故意同时放旧命名的 walk_5.png（白底）和新命名的 walk4_5.png（透明底），验证优先选用 walk4_5.png
        _build_walk4_sheet((1536, 1024), (255, 255, 255, 255)).save(raw_dir / "walk_5.png", "PNG")
        _build_walk4_sheet((1536, 1024), (0, 0, 0, 0)).save(raw_dir / "walk4_5.png", "PNG")

        proc = subprocess.run(
            [
                sys.executable,
                str(SCRIPT_PATH),
                "--raw-dir", str(raw_dir),
                "--out-art", str(self.out_art),
                "--gif-out", str(gif_dir),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=f"stderr={proc.stderr}")
        self.assertNotIn("DeprecationWarning", proc.stderr)
        data = json.loads(proc.stdout)
        self.assertEqual(data["mode"], "batch")
        self.assertEqual(data["processed"], 1)
        item = data["items"][0]
        self.assertEqual(item["id"], "5")
        self.assertTrue(item["walk_sheet"].endswith("walk4_5.png"))
        self.assertEqual(item["mode"], "transparent")
        self.assertFalse(item["clean_shadow"])
        self.assertTrue((gif_dir / "walk_qa_5.gif").exists())

    def test_clean_shadow_flag_and_side_height_match(self) -> None:
        ref_stand = self.out_art / "light" / "people-3d-v2" / "7-stand.png"
        _build_ref_stand(ref_stand)

        sheet = _build_walk4_sheet((1536, 1024), (255, 255, 255, 255), with_sock_crease=False, with_ground_shadow=True)
        sheet_path = self.tmp_root / "walk4_7.png"
        sheet.save(sheet_path, "PNG")

        proc = subprocess.run(
            [
                sys.executable,
                str(SCRIPT_PATH),
                "--walk-sheet", str(sheet_path),
                "--id", "7",
                "--out-art", str(self.out_art),
                "--clean-shadow",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        rep = json.loads(proc.stdout)
        self.assertTrue(rep["clean_shadow"])
        self.assertGreater(rep["directions"]["down"]["poses"]["a"]["shadow_cleaned_px"], 0)
        self.assertEqual(rep["directions"]["right"]["scale_reason"], "height_match_down")

    def test_mirror_preserves_high_ponytail_alignment_and_reg_dx_14(self) -> None:
        # 模拟 #04 唐糖等高马尾/宽发角色：B 帧马尾水平甩宽 26px 拉偏顶部质心，但圆头与五官位置不变
        self.assertEqual(swalk.DEFAULT_REG_DX_RANGE, 14)
        right_a = Image.new("RGBA", (228, 368), (0, 0, 0, 0))
        right_b = Image.new("RGBA", (228, 368), (0, 0, 0, 0))
        da, db = ImageDraw.Draw(right_a), ImageDraw.Draw(right_b)
        for d, tail_len, leg_dx in ((da, 18, -16), (db, 48, 16)):
            # 同一位置圆头（中心 108）
            d.ellipse([66, 48, 150, 134], fill=(248, 212, 188, 255), outline=(36, 40, 52, 255), width=2)
            # 左侧高马尾甩动导致顶部 0%~32% 质心大幅左偏（超过旧版 reg_dx_range=8 上限）
            d.rounded_rectangle([68 - tail_len, 58, 76, 108], radius=8, fill=(44, 38, 54, 255))
            # 躯干与腿脚到 y=308
            d.rounded_rectangle([84, 132, 132, 224], radius=12, fill=(76, 114, 152, 255))
            d.rectangle([94 + leg_dx, 222, 116 + leg_dx, 307], fill=(48, 58, 86, 255))

        crop_a = right_a.crop(right_a.getchannel("A").getbbox())
        crop_b = right_b.crop(right_b.getchannel("A").getbbox())
        ref_info = {"found": True, "stand_h": 260, "stand_top_y": 48, "target_head_w": 92.0, "y_feet": 308}

        ra, rb, rm = swalk.align_side_pair_to_height(crop_a, crop_b, target_h=260.0, ref_info=ref_info)
        la, lb, lm = swalk.mirror_right_to_left(ra, rb, rm, y_feet=308)

        # 验证 reg_dx 成功对齐（未撞上限 14），且镜像完全锁定相对配准、无额外漂移
        self.assertLess(abs(rm["reg_dx"]), 14)
        self.assertLessEqual(lm["head_cx_diff"], rm["head_cx_diff"] + 0.5)
        self.assertEqual(la.size, (228, 368))
        self.assertEqual(lb.size, (228, 368))
        self.assertEqual(lm["poses"]["a"]["y_feet"], 308)
        self.assertEqual(lm["poses"]["b"]["y_feet"], 308)
        # 验证均值头心稳稳对齐在 TARGET_CX=108 附近
        mean_cx_l = (lm["head_cx_a"] + lm["head_cx_b"]) / 2.0
        self.assertAlmostEqual(mean_cx_l, 108.0, delta=1.5)
        # 验证两帧相对头像素位置在翻转前后零畸变：head_mad 完全一致
        self.assertEqual(lm["head_mad"], rm["head_mad"])


if __name__ == "__main__":
    unittest.main()
