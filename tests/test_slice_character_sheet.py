#!/usr/bin/env python3
"""
tests/test_slice_character_sheet.py
验证 tools/bake/slice_character_sheet.py 的 3×2 谷底切分、双保险抠图、
白衬衫防误抠、脚底淡灰影清理、统一缩放与锚点对齐、暗夜矩阵、头像与 QA 拼图及批量 CLI。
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
SCRIPT_PATH = REPO_ROOT / "tools" / "bake" / "slice_character_sheet.py"
sys.path.insert(0, str(REPO_ROOT / "tools" / "bake"))

import slice_character_sheet as scs  # noqa: E402


def _draw_synthetic_person(
    canvas: Image.Image,
    cx: int,
    y_bottom: int,
    pose: str,
    *,
    shirt_white: bool = True,
    with_shadow: bool = False,
    with_noise: bool = False,
    tall_sit: bool = False,
    body_h: int = 330,
) -> dict[str, tuple[int, int]]:
    """
    在 canvas 上绘制合成潮玩人物，返回关键采样坐标（例如胸口白衬衫像素坐标）。
    """
    draw = ImageDraw.Draw(canvas, "RGBA")
    outline = (38, 42, 54, 255)
    hair = (44, 38, 52, 255)
    skin = (248, 212, 188, 255)
    jacket = (68, 108, 146, 255)
    shirt = (255, 255, 255, 255) if shirt_white else (228, 168, 120, 255)
    pants = (48, 58, 86, 255)
    shoe = (40, 44, 58, 255)
    cup_col = (224, 148, 92, 255)

    scale = body_h / 330.0

    def s(val: float) -> int:
        return round(val * scale)

    is_half = pose in ("sit", "back") and not tall_sit

    if is_half:
        head_cy = y_bottom - s(172)
        torso_top = y_bottom - s(112)
        torso_bot = y_bottom
    else:
        head_cy = y_bottom - s(258)
        torso_top = y_bottom - s(198)
        torso_bot = y_bottom - s(92)

    # 脚底极淡灰影（仅非半身时画）
    if with_shadow and not is_half:
        draw.ellipse(
            [cx - s(76), y_bottom - s(12), cx + s(76), y_bottom + s(14)],
            fill=(208, 210, 214, 255),
        )

    # 腿脚
    if not is_half:
        for side in (-1, 1):
            lx = cx + side * s(24)
            draw.rounded_rectangle(
                [lx - s(17), torso_bot - s(6), lx + s(17), y_bottom - s(14)],
                radius=s(8),
                fill=pants,
                outline=outline,
                width=2,
            )
            draw.rounded_rectangle(
                [lx - s(22), y_bottom - s(20), lx + s(22), y_bottom],
                radius=s(7),
                fill=shoe,
                outline=outline,
                width=2,
            )

    # 手臂（不同姿势区分）
    if pose == "wave":
        # 左臂下垂，右臂大幅向上外举
        draw.rounded_rectangle(
            [cx - s(66), torso_top + s(10), cx - s(40), torso_top + s(96)],
            radius=s(11),
            fill=jacket,
            outline=outline,
            width=2,
        )
        draw.polygon(
            [
                (cx + s(40), torso_top + s(28)),
                (cx + s(108), torso_top - s(96)),
                (cx + s(128), torso_top - s(80)),
                (cx + s(56), torso_top + s(48)),
            ],
            fill=jacket,
            outline=outline,
        )
        draw.ellipse(
            [cx + s(104), torso_top - s(112), cx + s(134), torso_top - s(82)],
            fill=skin,
            outline=outline,
            width=2,
        )
    elif pose == "cheer":
        # 双臂高举
        for side in (-1, 1):
            draw.polygon(
                [
                    (cx + side * s(40), torso_top + s(28)),
                    (cx + side * s(92), head_cy - s(76)),
                    (cx + side * s(112), head_cy - s(60)),
                    (cx + side * s(56), torso_top + s(48)),
                ],
                fill=jacket,
                outline=outline,
            )
            draw.ellipse(
                [
                    cx + side * s(92) - s(14),
                    head_cy - s(90),
                    cx + side * s(92) + s(14),
                    head_cy - s(62),
                ],
                fill=skin,
                outline=outline,
                width=2,
            )
    elif pose == "cup":
        # 双臂微收 + 右侧手持马克杯
        draw.rounded_rectangle(
            [cx - s(64), torso_top + s(12), cx - s(38), torso_top + s(94)],
            radius=s(10),
            fill=jacket,
            outline=outline,
            width=2,
        )
        draw.rounded_rectangle(
            [cx + s(38), torso_top + s(14), cx + s(74), torso_top + s(82)],
            radius=s(10),
            fill=jacket,
            outline=outline,
            width=2,
        )
        draw.rounded_rectangle(
            [cx + s(64), torso_top + s(44), cx + s(98), torso_top + s(86)],
            radius=s(5),
            fill=cup_col,
            outline=outline,
            width=2,
        )
    else:
        for side in (-1, 1):
            draw.rounded_rectangle(
                [
                    cx + side * s(52) - s(13),
                    torso_top + s(12),
                    cx + side * s(52) + s(13),
                    torso_top + s(98),
                ],
                radius=s(11),
                fill=jacket,
                outline=outline,
                width=2,
            )

    # 躯干外套
    draw.rounded_rectangle(
        [cx - s(48), torso_top, cx + s(48), torso_bot],
        radius=s(18),
        fill=jacket,
        outline=outline,
        width=3,
    )

    # 胸前大面积封闭纯白衬衫（验证 Flood-Fill 绝不会误抠！）
    shirt_box = [cx - s(22), torso_top + s(12), cx + s(22), torso_top + s(80)]
    if pose != "back":
        draw.rounded_rectangle(shirt_box, radius=s(6), fill=shirt, outline=outline, width=2)

    # 头部
    hr = s(58)
    draw.ellipse(
        [cx - hr, head_cy - hr, cx + hr, head_cy + hr],
        fill=hair if pose == "back" else skin,
        outline=outline,
        width=3,
    )
    if pose != "back":
        # 头发刘海顶盖
        draw.pieslice(
            [cx - hr, head_cy - hr, cx + hr, head_cy + hr],
            start=185,
            end=355,
            fill=hair,
            outline=outline,
            width=2,
        )
        # 眼白 + 瞳孔（同样验证眼白封闭区域不会误抠）
        for side in (-1, 1):
            ex = cx + side * s(20)
            ey = head_cy + s(6)
            draw.ellipse([ex - s(9), ey - s(7), ex + s(9), ey + s(7)], fill=(255, 255, 255, 255), outline=outline, width=2)
            draw.ellipse([ex - s(4), ey - s(4), ex + s(4), ey + s(4)], fill=(26, 22, 32, 255))

    # 孤立噪点（模拟角落水印/文字杂点）
    if with_noise:
        draw.rectangle([cx - s(160), y_bottom - s(260), cx - s(154), y_bottom - s(254)], fill=(120, 120, 130, 255))
        draw.rectangle([cx + s(145), y_bottom - s(30), cx + s(150), y_bottom - s(25)], fill=(90, 95, 110, 255))

    return {
        "shirt_center": (cx, (shirt_box[1] + shirt_box[3]) // 2),
        "head_center": (cx, head_cy),
    }


def _build_synthetic_sheet(
    size: tuple[int, int] = (1536, 1024),
    bg_rgba: tuple[int, int, int, int] = (255, 255, 255, 255),
    *,
    offset_stand_past_third: bool = True,
    with_shadow: bool = True,
    with_noise: bool = True,
    tall_sit: bool = False,
) -> Image.Image:
    w, h = size
    img = Image.new("RGBA", (w, h), bg_rgba)
    # 故意让第 0 列 stand 明显向右偏移并越过 W/3=512，检验谷底切分不会硬切手臂
    # 第 1、2 列也相应微偏，但与相邻人物之间保持清晰空白缝
    if offset_stand_past_third:
        centers_x = [
            round(w * 0.255),  # 392 -> 外缘越过 512 达到 ~545? 用手控制让右边缘 > 512
            round(w * 0.56),   # 860
            round(w * 0.855),  # 1313
        ]
    else:
        centers_x = [round(w / 6), round(w / 2), round(5 * w / 6)]

    # Row 0: stand, sit, back; Row 1: wave, cheer, cup
    y_rows = [round(h * 0.44), round(h * 0.91)]
    # 给第 0 格 stand 加一个右偏外伸的包/手肘，确保右边缘明确越过 w/3=512 检验 valley split
    stand_cx = round(w * 0.295) if offset_stand_past_third else centers_x[0]
    if offset_stand_past_third:
        centers_row0 = [stand_cx, round(w * 0.585), round(w * 0.865)]
        centers_row1 = [round(w * 0.215), round(w * 0.565), round(w * 0.865)]
    else:
        centers_row0 = centers_x
        centers_row1 = centers_x

    # 缩放高度按画布高度自适应
    bh = round(h * 0.32)
    _draw_synthetic_person(img, centers_row0[0], y_rows[0], "stand", with_shadow=with_shadow, with_noise=with_noise, body_h=bh)
    _draw_synthetic_person(img, centers_row0[1], y_rows[0], "sit", with_shadow=False, with_noise=with_noise, tall_sit=tall_sit, body_h=bh)
    _draw_synthetic_person(img, centers_row0[2], y_rows[0], "back", with_shadow=False, with_noise=with_noise, tall_sit=tall_sit, body_h=bh)
    _draw_synthetic_person(img, centers_row1[0], y_rows[1], "wave", with_shadow=with_shadow, with_noise=with_noise, body_h=bh)
    _draw_synthetic_person(img, centers_row1[1], y_rows[1], "cheer", with_shadow=with_shadow, with_noise=with_noise, body_h=bh)
    _draw_synthetic_person(img, centers_row1[2], y_rows[1], "cup", with_shadow=with_shadow, with_noise=with_noise, body_h=bh)
    return img


class SliceCharacterSheetTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = REPO_ROOT / ".tmp_test_slice_character_sheet"
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)
        self.tmp_root.mkdir(parents=True)
        self.out_art = self.tmp_root / "art"
        self.out_faces = self.tmp_root / "faces"

    def tearDown(self) -> None:
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)

    def test_opaque_white_sheet_valley_split_and_white_shirt_preserved(self) -> None:
        sheet = _build_synthetic_sheet(
            (1536, 1024),
            bg_rgba=(255, 255, 255, 255),
            offset_stand_past_third=True,
            with_shadow=True,
            with_noise=True,
        )
        sheet_path = self.tmp_root / "sheet_white.png"
        sheet.save(sheet_path, "PNG")
        qa_path = self.tmp_root / "qa_0.png"

        report = scs.process_sheet(
            sheet_path=sheet_path,
            char_id="0",
            out_art=self.out_art,
            subdir="people-3d",
            out_faces=self.out_faces,
            face_bg="#F4E4C8",
            qa_out=qa_path,
        )

        self.assertEqual(report["mode"], "opaque")
        # 谷底切线 x1 必须自动右移避开 x=512 附近向右偏移的 stand 人物
        self.assertGreater(report["splits"]["x"][1], 512)
        self.assertLess(report["splits"]["x"][1], 697)  # W/3 + 12% = 696.3

        # 检查全部 6 个姿势输出尺寸、模式、脚底锚点与暗夜变换
        for pose in scs.POSES:
            lp = self.out_art / "light" / "people-3d" / f"0-{pose}.png"
            dp = self.out_art / "dark" / "people-3d" / f"0-{pose}.png"
            self.assertTrue(lp.exists(), f"missing {lp}")
            self.assertTrue(dp.exists(), f"missing {dp}")
            with Image.open(lp) as im_l, Image.open(dp) as im_d:
                self.assertEqual(im_l.size, (228, 368))
                self.assertEqual(im_d.size, (228, 368))
                self.assertEqual(im_l.mode, "RGBA")
                self.assertEqual(im_d.mode, "RGBA")
                # dark 与 light Alpha 完全一致
                self.assertEqual(im_l.getchannel("A").tobytes(), im_d.getchannel("A").tobytes())

            expected_y = scs.TARGET_Y_FEET[pose]
            actual_y = report["poses"][pose]["y_feet"]
            self.assertAlmostEqual(actual_y, expected_y, delta=1, msg=f"{pose} y_feet mismatch")

        # 确认站姿脚底淡灰影和角落噪点确实被清理
        self.assertGreater(report["poses"]["stand"]["shadow_cleaned_px"], 0)
        self.assertGreater(report["poses"]["stand"]["removed_noise_px"], 0)

        # 确认 stand 高度在目标 260px 附近且宽度不超过 206px
        stand_bbox = report["poses"]["stand"]["bbox"]
        stand_w = stand_bbox[2] - stand_bbox[0]
        stand_h = stand_bbox[3] - stand_bbox[1]
        self.assertLessEqual(stand_w, 206)
        self.assertAlmostEqual(stand_h, 260, delta=12)
        # 确认 JSON 包含 pose_scale 和 head_w_ratio
        self.assertEqual(report["poses"]["stand"]["head_w_ratio"], 1.0)
        self.assertAlmostEqual(report["poses"]["stand"]["pose_scale"], report["scale"], places=5)

        # 确认 wave 举手偏右时脚底中心仍对齐在 TARGET_CX=108 附近
        with Image.open(self.out_art / "light" / "people-3d" / "0-wave.png") as wave_img:
            wave_feet_cx = scs._weighted_x_center(
                wave_img.crop(tuple(report["poses"]["wave"]["bbox"])), 0.86, 1.0
            ) + report["poses"]["wave"]["bbox"][0]
        self.assertAlmostEqual(wave_feet_cx, scs.TARGET_CX, delta=4.0)

        # 核心断言：胸前封闭纯白衬衫区域绝未被误抠，且 dark 模式下纯白已被温和压低
        with (
            Image.open(self.out_art / "light" / "people-3d" / "0-stand.png") as stand_l,
            Image.open(self.out_art / "dark" / "people-3d" / "0-stand.png") as stand_d,
        ):
            sb = report["poses"]["stand"]["bbox"]
            shirt_sample_x = round((sb[0] + sb[2]) / 2)
            shirt_sample_y = sb[1] + round((sb[3] - sb[1]) * 0.50)
            px_l = stand_l.getpixel((shirt_sample_x, shirt_sample_y))
            px_d = stand_d.getpixel((shirt_sample_x, shirt_sample_y))
        self.assertEqual(px_l[3], 255, f"白衬衫被误抠! pixel={px_l}")
        self.assertGreater(px_l[0], 245)
        self.assertGreater(px_l[1], 245)
        self.assertGreater(px_l[2], 245)
        # dark_palette_hex: (255,255,255) -> (220, 221, 244)
        self.assertEqual(px_d[:3], (220, 221, 244))
        self.assertEqual(px_d[3], 255)

        # 头像规格校验：128×128 RGBA，四角透明，圆角内莫兰迪底色 #F4E4C8
        face_path = self.out_faces / "0.png"
        self.assertTrue(face_path.exists())
        with Image.open(face_path) as face:
            self.assertEqual(face.size, (128, 128))
            self.assertEqual(face.mode, "RGBA")
            self.assertEqual(face.getpixel((0, 0))[3], 0)
            self.assertEqual(face.getpixel((127, 0))[3], 0)
            self.assertEqual(face.getpixel((0, 127))[3], 0)
            self.assertEqual(face.getpixel((127, 127))[3], 0)
            self.assertEqual(face.getpixel((20, 12)), (244, 228, 200, 255))
            # 中央应为不透明头像肤色/面部像素
            center_px = face.getpixel((64, 68))
        self.assertEqual(center_px[3], 255)
        self.assertNotEqual(center_px[:3], (244, 228, 200))

        # QA 拼图校验
        self.assertTrue(qa_path.exists())
        with Image.open(qa_path) as qa:
            self.assertGreater(qa.width, 1400)
            self.assertGreater(qa.height, 800)

    def test_transparent_sheet_and_batch_cli(self) -> None:
        raw_dir = self.tmp_root / "raw"
        qa_dir = self.tmp_root / "qa"
        raw_dir.mkdir(parents=True)

        # 10: 原生透明底 1536×1024
        trans_sheet = _build_synthetic_sheet(
            (1536, 1024),
            bg_rgba=(0, 0, 0, 0),
            offset_stand_past_third=False,
            with_shadow=False,
            with_noise=True,
        )
        trans_sheet.save(raw_dir / "sheet_10.png", "PNG")

        # 11: 浅灰底 #F0F2F5 非默认分辨率 1200×800
        gray_sheet = _build_synthetic_sheet(
            (1200, 800),
            bg_rgba=(240, 242, 245, 255),
            offset_stand_past_third=False,
            with_shadow=True,
            with_noise=True,
        )
        gray_sheet.save(raw_dir / "sheet_11.png", "PNG")

        cast_path = self.tmp_root / "cast_v2.json"
        cast_data = [
            {"id": 10, "faceBg": "#DCE6F0"},
            {"id": 11, "faceBg": "#F4E0D8"},
            {"id": 12, "faceBg": "#E2EBDB"},  # 故意缺失文件，验证跳过而不崩溃
        ]
        cast_path.write_text(json.dumps(cast_data, ensure_ascii=False), encoding="utf-8")

        proc = subprocess.run(
            [
                sys.executable,
                str(SCRIPT_PATH),
                "--cast", str(cast_path),
                "--raw-dir", str(raw_dir),
                "--out-art", str(self.out_art),
                "--out-faces", str(self.out_faces),
                "--qa-out", str(qa_dir),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=f"stderr={proc.stderr}")
        self.assertNotIn("DeprecationWarning", proc.stderr)

        summary = json.loads(proc.stdout)
        self.assertEqual(summary["mode"], "batch")
        self.assertEqual(summary["processed"], 2)
        self.assertEqual(summary["missing"], ["12"])

        by_id = {item["id"]: item for item in summary["items"]}
        self.assertEqual(by_id["10"]["mode"], "transparent")
        self.assertGreater(by_id["10"]["poses"]["stand"]["removed_noise_px"], 0)
        self.assertEqual(by_id["11"]["mode"], "opaque")
        self.assertEqual(by_id["11"]["sheet_size"], [1200, 800])

        self.assertTrue((self.out_faces / "10.png").exists())
        self.assertTrue((self.out_faces / "11.png").exists())
        self.assertTrue((qa_dir / "qa_10.png").exists())
        self.assertTrue((qa_dir / "qa_11.png").exists())
        with Image.open(self.out_faces / "10.png") as face10:
            self.assertEqual(face10.getpixel((20, 12)), (220, 230, 240, 255))

    def test_tall_sit_and_back_fallback_no_head_crop(self) -> None:
        sheet = _build_synthetic_sheet(
            (1536, 1024),
            bg_rgba=(255, 255, 255, 255),
            offset_stand_past_third=False,
            with_shadow=False,
            with_noise=False,
            tall_sit=True,
        )
        sheet_path = self.tmp_root / "sheet_tall_sit.png"
        sheet.save(sheet_path, "PNG")

        report = scs.process_sheet(
            sheet_path=sheet_path,
            char_id="tall",
            out_art=self.out_art,
            subdir="people-3d",
            out_faces=self.out_faces,
        )
        stand_top = report["poses"]["stand"]["bbox"][1]
        for pose in ("sit", "back"):
            info = report["poses"][pose]
            self.assertEqual(info["anchor_mode"], "head_drop_21")
            self.assertGreaterEqual(info["bbox"][1], 0)
            self.assertGreaterEqual(info["bbox"][1] - stand_top, 18)
            self.assertLessEqual(info["bbox"][1] - stand_top, 24)
            self.assertIn("sit_back_tall_fallback_head_drop", info["warnings"])

    def test_sit_back_cup_head_width_auto_calibration(self) -> None:
        # 构造一张 1536×1024 纯白表：站姿 body_h=300，而 sit/back/cup 被 AI 放大 1.25× (body_h=375)
        w, h = 1536, 1024
        sheet = Image.new("RGBA", (w, h), (255, 255, 255, 255))
        cx_cols = [round(w / 6), round(w / 2), round(5 * w / 6)]
        y_rows = [round(h * 0.44), round(h * 0.92)]
        bh_stand = 300
        bh_sit_big = round(bh_stand * 1.25)  # 375

        _draw_synthetic_person(sheet, cx_cols[0], y_rows[0], "stand", body_h=bh_stand)
        _draw_synthetic_person(sheet, cx_cols[1], y_rows[0], "sit", body_h=bh_sit_big)
        _draw_synthetic_person(sheet, cx_cols[2], y_rows[0], "back", body_h=bh_sit_big)
        _draw_synthetic_person(sheet, cx_cols[0], y_rows[1], "wave", body_h=bh_stand)
        _draw_synthetic_person(sheet, cx_cols[1], y_rows[1], "cheer", body_h=bh_stand)
        _draw_synthetic_person(sheet, cx_cols[2], y_rows[1], "cup", body_h=bh_sit_big)

        sheet_path = self.tmp_root / "sheet_big_sit.png"
        sheet.save(sheet_path, "PNG")

        report = scs.process_sheet(
            sheet_path=sheet_path,
            char_id="bigsit",
            out_art=self.out_art,
            subdir="people-3d",
            out_faces=self.out_faces,
        )

        stand_scale = report["poses"]["stand"]["pose_scale"]
        self.assertAlmostEqual(report["poses"]["stand"]["head_w_ratio"], 1.0, places=4)
        self.assertAlmostEqual(report["poses"]["wave"]["head_w_ratio"], 1.0, places=4)
        self.assertAlmostEqual(report["poses"]["cheer"]["head_w_ratio"], 1.0, places=4)

        stand_bbox = report["poses"]["stand"]["bbox"]
        stand_h = stand_bbox[3] - stand_bbox[1]
        self.assertAlmostEqual(stand_h, 260, delta=6)

        # 测量最终输出精灵上站姿的渲染头宽
        with Image.open(self.out_art / "light" / "people-3d" / "bigsit-stand.png") as im_stand:
            stand_crop = im_stand.crop(tuple(stand_bbox))
            stand_rendered_hw = scs._estimate_head_width(stand_crop, 0.0, 0.30)

        for pose in ("sit", "back", "cup"):
            pinfo = report["poses"][pose]
            # 理论校正系数 1 / 1.25 = 0.80
            self.assertGreaterEqual(pinfo["head_w_ratio"], 0.75, msg=f"{pose}: {pinfo}")
            self.assertLessEqual(pinfo["head_w_ratio"], 0.85, msg=f"{pose}: {pinfo}")
            self.assertAlmostEqual(pinfo["pose_scale"], stand_scale * pinfo["head_w_ratio"], places=4)
            with Image.open(self.out_art / "light" / "people-3d" / f"bigsit-{pose}.png") as im_p:
                p_crop = im_p.crop(tuple(pinfo["bbox"]))
                rendered_hw = scs._estimate_head_width(p_crop, 0.0, 0.38)
            self.assertAlmostEqual(rendered_hw, stand_rendered_hw, delta=6.0, msg=f"{pose} rendered head width mismatch")

    def test_color_decontamination_no_bright_fringe(self) -> None:
        # 构造白底深蓝方块，边缘一圈为模拟抗锯齿的浅灰蓝混色（距白 ~34，落入 feather 过渡带）
        cell = Image.new("RGBA", (120, 120), (255, 255, 255, 255))
        draw = ImageDraw.Draw(cell)
        # 外过渡环：0.13 权重深蓝 (20, 40, 90) + 0.87 白 (255, 255, 255) ≈ (224, 227, 234)
        # 欧氏距离 sqrt(31^2 + 28^2 + 21^2) = 46.7 -> 用更近一点 (232, 235, 241) 距离 ≈ 33.5 落于 [26, 44]
        draw.rectangle([29, 29, 90, 90], fill=(232, 235, 241, 255))
        draw.rectangle([30, 30, 89, 89], fill=(20, 40, 90, 255))

        cropped, _ = scs.matte_cell(
            cell,
            is_transparent=False,
            global_bg_rgb=(255, 255, 255),
            tol=26,
            feather=18,
            clean_shadow=False,
        )
        # 过渡边缘像素位于裁剪后最外圈 (0, 30)
        edge_px = cropped.getpixel((0, cropped.height // 2))
        self.assertGreater(edge_px[3], 0)
        self.assertLess(edge_px[3], 255)
        # 去白边后红通道应明显低于未去溢色的 232
        self.assertLess(edge_px[0], 190)

    def test_cli_single_mode_and_invalid_args(self) -> None:
        bad = subprocess.run(
            [sys.executable, str(SCRIPT_PATH)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(bad.returncode, 2)

        sheet_path = self.tmp_root / "single.png"
        _build_synthetic_sheet((1536, 1024), bg_rgba=(255, 255, 255, 255)).save(sheet_path, "PNG")
        proc = subprocess.run(
            [
                sys.executable,
                str(SCRIPT_PATH),
                "--sheet", str(sheet_path),
                "--id", "99",
                "--face-bg", "#E8ECEF",
                "--out-art", str(self.out_art),
                "--out-faces", str(self.out_faces),
                "--face-radius", "26",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        data = json.loads(proc.stdout)
        self.assertEqual(data["id"], "99")
        self.assertEqual(set(data["poses"].keys()), set(scs.POSES))


if __name__ == "__main__":
    unittest.main()
