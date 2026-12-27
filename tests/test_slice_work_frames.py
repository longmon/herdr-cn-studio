#!/usr/bin/env python3
"""
tests/test_slice_work_frames.py
验证 tools/bake/slice_work_frames.py 的 2×2 谷底切分、双保险去底、
ref stand 头宽对齐、A/B 缩放一致、头部像素级刚性配准、dark 变换、批量 CLI 与 280ms 实景 GIF 验收图。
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
SCRIPT_PATH = REPO_ROOT / "tools" / "bake" / "slice_work_frames.py"
sys.path.insert(0, str(REPO_ROOT / "tools" / "bake"))

import slice_character_sheet as scs  # noqa: E402
import slice_work_frames as swf  # noqa: E402


def _draw_seated_worker(
    canvas: Image.Image,
    cx: int,
    head_cy: int,
    pose: str,
    *,
    scale: float = 1.0,
    dx_head: int = 0,
    dy_head: int = 0,
) -> None:
    """
    在 canvas 上绘制端坐敲键盘的合成角色（带胸前封闭纯白衬衫以验证防误抠）。
    pose: "sit-a" | "sit-b" | "back-a" | "back-b"
    """
    draw = ImageDraw.Draw(canvas, "RGBA")
    outline = (36, 40, 52, 255)
    hair = (46, 38, 56, 255)
    skin = (248, 212, 188, 255)
    coat = (76, 114, 152, 255)
    shirt = (255, 255, 255, 255)
    pants = (48, 58, 86, 255)
    shoe = (38, 42, 54, 255)

    def s(v: float) -> int:
        return round(v * scale)

    is_back = pose.startswith("back")
    is_a = pose.endswith("-a")

    hx = cx + dx_head
    hy = head_cy + dy_head
    torso_top = hy + s(58)
    torso_bot = torso_top + s(106)
    leg_bot = torso_bot + s(96)

    # 双腿（自然垂放坐办公椅）
    for side in (-1, 1):
        lx = cx + side * s(26)
        draw.rounded_rectangle(
            [lx - s(16), torso_bot - s(10), lx + s(16), leg_bot - s(12)],
            radius=s(8),
            fill=pants,
            outline=outline,
            width=2,
        )
        draw.rounded_rectangle(
            [lx - s(20), leg_bot - s(18), lx + s(20), leg_bot],
            radius=s(6),
            fill=shoe,
            outline=outline,
            width=2,
        )

    # 躯干外套
    draw.rounded_rectangle(
        [cx - s(52), torso_top, cx + s(52), torso_bot],
        radius=s(18),
        fill=coat,
        outline=outline,
        width=3,
    )
    if not is_back:
        # 胸前大面积封闭纯白衬衫
        draw.rounded_rectangle(
            [cx - s(22), torso_top + s(14), cx + s(22), torso_top + s(82)],
            radius=s(6),
            fill=shirt,
            outline=outline,
            width=2,
        )

    # 敲键盘双手（A/B 帧有明显位置差，头身腿保持锁死）
    left_raise = -s(26) if is_a else s(6)
    right_raise = s(6) if is_a else -s(26)
    # 左臂 + 左手
    draw.rounded_rectangle(
        [cx - s(76), torso_top + s(32) + left_raise, cx - s(36), torso_top + s(78) + left_raise],
        radius=s(11),
        fill=coat,
        outline=outline,
        width=2,
    )
    draw.ellipse(
        [cx - s(72), torso_top + s(66) + left_raise, cx - s(40), torso_top + s(96) + left_raise],
        fill=skin,
        outline=outline,
        width=2,
    )
    # 右臂 + 右手
    draw.rounded_rectangle(
        [cx + s(36), torso_top + s(32) + right_raise, cx + s(76), torso_top + s(78) + right_raise],
        radius=s(11),
        fill=coat,
        outline=outline,
        width=2,
    )
    draw.ellipse(
        [cx + s(40), torso_top + s(66) + right_raise, cx + s(72), torso_top + s(96) + right_raise],
        fill=skin,
        outline=outline,
        width=2,
    )

    # 头部
    hr = s(58)
    draw.ellipse(
        [hx - hr, hy - hr, hx + hr, hy + hr],
        fill=hair if is_back else skin,
        outline=outline,
        width=3,
    )
    if not is_back:
        draw.pieslice(
            [hx - hr, hy - hr, hx + hr, hy + hr],
            start=185,
            end=355,
            fill=hair,
            outline=outline,
            width=2,
        )
        for side in (-1, 1):
            ex = hx + side * s(20)
            ey = hy + s(8)
            draw.ellipse([ex - s(9), ey - s(7), ex + s(9), ey + s(7)], fill=(255, 255, 255, 255), outline=outline, width=2)
            draw.ellipse([ex - s(4), ey - s(4), ex + s(4), ey + s(4)], fill=(26, 22, 32, 255))
    else:
        # 背面发际线 + 发旋细节点缀
        draw.arc([hx - s(24), hy - s(20), hx + s(24), hy + s(16)], start=200, end=340, fill=(92, 82, 108, 255), width=3)


def _build_ref_stand(path: Path) -> None:
    """生成一张 228×368 合成参考 stand.png（top_y=48, head_w≈95）。"""
    canvas = Image.new("RGBA", (228, 368), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas, "RGBA")
    # 头：x=[61..155] (宽 95), y=[48..142]
    draw.ellipse([61, 48, 155, 142], fill=(248, 212, 188, 255), outline=(36, 40, 52, 255), width=2)
    draw.pieslice([61, 48, 155, 142], start=185, end=355, fill=(46, 38, 56, 255))
    # 躯干与腿到 y=308
    draw.rounded_rectangle([72, 140, 144, 226], radius=12, fill=(76, 114, 152, 255))
    draw.rectangle([78, 224, 102, 307], fill=(48, 58, 86, 255))
    draw.rectangle([114, 224, 138, 307], fill=(48, 58, 86, 255))
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path, "PNG")


class SliceWorkFramesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_root = REPO_ROOT / ".tmp_test_slice_work_frames"
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)
        self.tmp_root.mkdir(parents=True)
        self.out_art = self.tmp_root / "art"

    def tearDown(self) -> None:
        if self.tmp_root.exists():
            shutil.rmtree(self.tmp_root)

    def test_rigid_head_registration_direct_offset(self) -> None:
        # 构造基准 A 和故意平移 dx=+5, dy=-4 且双手大幅变化但头部完全一致的 B
        a = Image.new("RGBA", (150, 260), (0, 0, 0, 0))
        b = Image.new("RGBA", (150, 260), (0, 0, 0, 0))
        # A 头部中心在 (75, 48)，B 头部故意相对 tight bbox 偏移 dx=+5, dy=-4 => (80, 44)
        _draw_seated_worker(a, 75, 58, "sit-a", scale=0.82, dx_head=0, dy_head=0)
        _draw_seated_worker(b, 75, 58, "sit-b", scale=0.82, dx_head=5, dy_head=-4)

        # 用固定非零四角的透明外框避免 _place_resized_frame 的质心预对齐抵消测试偏移
        da = ImageDraw.Draw(a)
        db = ImageDraw.Draw(b)
        da.rectangle([2, 2, 14, 14], fill=(0, 0, 0, 12))  # 不干扰 α>96 的头宽/质心
        db.rectangle([2, 2, 14, 14], fill=(0, 0, 0, 12))
        # 让两个输入拥有相同初始 bbox 偏移，仅真实头部偏 (+5, -4)
        # 注意 _weighted_x_center 使用 alpha>96，所以直接用两个画布分别固定头部居中测试偏移恢复：
        res_a = Image.new("RGBA", (180, 270), (0, 0, 0, 0))
        res_b = Image.new("RGBA", (180, 270), (0, 0, 0, 0))
        res_a.paste(a, (15, 6))
        # 在 B 上整体把像素偏移 (+5, -4)，再在边缘放一个足够重但处于底部的对称锚点使 base_bx/by 相近
        _draw_seated_worker(res_b, 90 + 5, 64 - 4, "sit-b", scale=0.82)
        # 验证：配准后头部差异必须大幅小于配准前，且最终头心与 A 误差 <= 1px
        ca, cb, info = swf.register_head_pair(res_a, res_b, anchor_top_y=54, reg_range=14)
        cx_a = scs._weighted_x_center(ca, 0.14, 0.30)
        cx_b = scs._weighted_x_center(cb, 0.14, 0.30)
        self.assertLessEqual(abs(cx_a - cx_b), 1.0)
        self.assertLess(info["head_mad"], 1.5)
        self.assertGreater(info["hand_motion_score"], info["head_mad"] * 3.0)

        # 再严格验证已知平移 dx=+5, dy=-4 时 reg_shift 精确等于 [-5, 4]（误差 <= 1px）
        canvas_base_a = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
        canvas_base_b = Image.new("RGBA", (scs.SPRITE_W, scs.SPRITE_H), (0, 0, 0, 0))
        _draw_seated_worker(canvas_base_a, 108, 100, "sit-a", scale=0.82)
        _draw_seated_worker(canvas_base_b, 108 + 5, 100 - 4, "sit-b", scale=0.82)
        buf_a = canvas_base_a.tobytes()
        buf_b = canvas_base_b.tobytes()
        best_sad = float("inf")
        best_shift = (0, 0)
        for dy in range(-10, 11):
            for dx in range(-10, 11):
                sad, _, _ = swf._region_sad_and_mad(
                    buf_a, buf_b, scs.SPRITE_W, scs.SPRITE_H, 50, 48, 168, 150, dx, dy
                )
                if sad < best_sad:
                    best_sad = sad
                    best_shift = (dx, dy)
        self.assertLessEqual(abs(best_shift[0] - (-5)), 1)
        self.assertLessEqual(abs(best_shift[1] - 4), 1)

    def test_2x2_sheet_end_to_end_outputs_and_gif(self) -> None:
        ref_stand = self.out_art / "light" / "people-3d-v2" / "0-stand.png"
        _build_ref_stand(ref_stand)

        w, h = 1024, 1024
        sheet = Image.new("RGBA", (w, h), (255, 255, 255, 255))
        cx_l, cx_r = 256, 768
        hy_t, hy_b = 110, 620
        # 故意让 sit-b 相对格心偏移 dx=+5, dy=-4，且头部大小统一略大于 ref (1.15×) 测试头宽缩放
        _draw_seated_worker(sheet, cx_l, hy_t, "sit-a", scale=0.95)
        _draw_seated_worker(sheet, cx_r + 5, hy_t - 4, "sit-b", scale=0.95)
        _draw_seated_worker(sheet, cx_l, hy_b, "back-a", scale=0.95)
        _draw_seated_worker(sheet, cx_r - 3, hy_b + 3, "back-b", scale=0.95)

        sheet_path = self.tmp_root / "work_0.png"
        sheet.save(sheet_path, "PNG")
        gif_path = self.tmp_root / "work_qa_0.gif"

        report = swf.process_work_sheet(
            sheet_path=sheet_path,
            char_id="0",
            out_art=self.out_art,
            subdir="people-3d-v2",
            ref_stand=ref_stand,
            gif_out=gif_path,
        )

        self.assertTrue(report["ref_stand_found"])
        self.assertEqual(report["mode"], "opaque")
        self.assertEqual(report["anchor_top_y"], report["stand_top_y"] + 6)

        # 验证 8 张输出 PNG 尺寸、模式、dark alpha 一致
        for pose in swf.WORK_POSES:
            lp = self.out_art / "light" / "people-3d-v2" / f"0-{pose}.png"
            dp = self.out_art / "dark" / "people-3d-v2" / f"0-{pose}.png"
            self.assertTrue(lp.exists(), f"missing {lp}")
            self.assertTrue(dp.exists(), f"missing {dp}")
            with Image.open(lp) as il, Image.open(dp) as id_:
                self.assertEqual(il.size, (228, 368))
                self.assertEqual(id_.size, (228, 368))
                self.assertEqual(il.mode, "RGBA")
                self.assertEqual(id_.mode, "RGBA")
                self.assertEqual(il.getchannel("A").tobytes(), id_.getchannel("A").tobytes())

        # 核心断言：白衬衫未被误抠（胸口中央不透明且纯白）
        with Image.open(self.out_art / "light" / "people-3d-v2" / "0-sit-a.png") as sit_a:
            sb = report["poses"]["sit-a"]["bbox"]
            shirt_px = sit_a.getpixel((round((sb[0] + sb[2]) / 2), sb[1] + round((sb[3] - sb[1]) * 0.45)))
            self.assertEqual(shirt_px[3], 255)
            self.assertGreater(shirt_px[0], 240)

        # 核心断言：头宽已精准对齐 ref_stand，头部稳定且手部有明显运动
        for group in ("sit", "back"):
            pinfo = report["pairs"][group]
            self.assertLess(pinfo["head_mad"], 5.0, f"{group}: {pinfo}")
            self.assertGreater(pinfo["hand_motion_score"], pinfo["head_mad"] * 6.0, f"{group}: {pinfo}")

        # 验证坐姿渲染头宽接近 ref_stand 头宽
        with Image.open(self.out_art / "light" / "people-3d-v2" / "0-sit-a.png") as sit_a:
            sb = report["poses"]["sit-a"]["bbox"]
            rendered_hw = scs._estimate_head_width(sit_a.crop(tuple(sb)), 0.0, 0.38)
        self.assertAlmostEqual(rendered_hw, report["target_head_w"], delta=6.0)

        # 验证动态验收 GIF 合法、2 帧、280ms、loop=0
        self.assertTrue(gif_path.exists())
        with Image.open(gif_path) as gif:
            self.assertEqual(gif.format, "GIF")
            self.assertEqual(getattr(gif, "n_frames", 1), 2)
            self.assertEqual(gif.info.get("duration"), 280)
            self.assertEqual(gif.info.get("loop"), 0)

    def test_batch_cli_mode(self) -> None:
        raw_dir = self.tmp_root / "raw"
        gif_dir = self.tmp_root / "gifs"
        raw_dir.mkdir(parents=True)
        _build_ref_stand(self.out_art / "light" / "people-3d-v2" / "3-stand.png")

        sheet = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        _draw_seated_worker(sheet, 256, 110, "sit-a", scale=0.88)
        _draw_seated_worker(sheet, 768, 110, "sit-b", scale=0.88)
        _draw_seated_worker(sheet, 256, 620, "back-a", scale=0.88)
        _draw_seated_worker(sheet, 768, 620, "back-b", scale=0.88)
        sheet.save(raw_dir / "work_3.png", "PNG")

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
        self.assertEqual(data["items"][0]["id"], "3")
        self.assertEqual(data["items"][0]["mode"], "transparent")
        self.assertTrue((gif_dir / "work_qa_3.gif").exists())


if __name__ == "__main__":
    unittest.main()
