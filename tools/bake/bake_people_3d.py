#!/usr/bin/env python3
"""
tools/bake/bake_people_3d.py
Herdr 中国研发团队 3D 软陶盲盒 / 现代微缩人物建模与 Cycles/OIDN 离线精灵渲染管线

用法（在 macOS 宿主环境需绕过 Seatbelt 沙盒以规避 Metal 枚举异常）:
  /Applications/Blender.app/Contents/MacOS/Blender --factory-startup --background \
    --python tools/bake/bake_people_3d.py -- --ids 0,1,2,4,5,6

  /Applications/Blender.app/Contents/MacOS/Blender --factory-startup --background \
    --python tools/bake/bake_people_3d.py -- --all

输出:
  mods/studio-office/art/light/people-3d/{0..23}-{stand,sit,back,wave,cheer,cup}.png  (228×368 RGBA)
  mods/studio-office/art/dark/people-3d/{0..23}-{stand,sit,back,wave,cheer,cup}.png   (228×368 RGBA)
  mods/studio-bar/faces-3d/{0..23}.png                                                (128×128 RGBA)
"""

import argparse
import json
import math
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
ROSTER_PATH = SCRIPT_DIR / "roster.mjs"
DEFAULT_OFFICE_ART = REPO_ROOT / "mods" / "studio-office" / "art"
DEFAULT_FACES_DIR = REPO_ROOT / "mods" / "studio-bar" / "faces-3d"

POSES = ("stand", "sit", "back", "wave", "cheer", "cup")

# 严格对齐 scene-data.js: people = [-27, -76, 30, 16] => W=57, H=92
# 1 BU = 10 SVG world px; 角色局部坐标 1 unit * 0.64 / 10 = 0.064 BU
K = 0.064
CANVAS_W = 5.7
CANVAS_H = 9.2
CANVAS_CX = 0.15  # (-27 + 30) / 2 / 10
CANVAS_CZ = 3.00  # -(-76 + 16) / 2 / 10
CAM_PITCH_DEG = 10.0  # 微微 10° 俯拍增强 2.5D 立体体积感


# ---------------------------------------------------------------------------
# 色彩与 roster.mjs 解析（纯标准库，零外部依赖）
# ---------------------------------------------------------------------------

def hex_to_rgb(h: str):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba_lin(h: str, alpha: float = 1.0):
    r, g, b = hex_to_rgb(h)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def mix_hex(ha: str, hb: str, t: float) -> str:
    a = hex_to_rgb(ha)
    b = hex_to_rgb(hb)
    res = [max(0, min(255, round((a[i] + (b[i] - a[i]) * t) * 255))) for i in range(3)]
    return f"#{res[0]:02X}{res[1]:02X}{res[2]:02X}"


def shift_lum_hex(h: str, factor: float) -> str:
    r, g, b = hex_to_rgb(h)
    res = [max(0, min(255, round(c * factor * 255))) for c in (r, g, b)]
    return f"#{res[0]:02X}{res[1]:02X}{res[2]:02X}"


def dark_palette_hex(h: str) -> str:
    """温和夜景适配矩阵：压低高光刺眼度并保持暖萌皮肤与服装辨识度。"""
    r, g, b = hex_to_rgb(h)
    nr = max(0.0, min(1.0, 0.84 * r + 0.022))
    ng = max(0.0, min(1.0, 0.84 * g + 0.026))
    nb = max(0.0, min(1.0, 0.92 * b + 0.036))
    return f"#{round(nr*255):02X}{round(ng*255):02X}{round(nb*255):02X}"


def _js_obj_block_to_dict(src: str, var_name: str):
    m = re.search(rf"export const {var_name}\s*=\s*\{{(.*?)\n\}};", src, re.S)
    if not m:
        raise RuntimeError(f"无法在 roster.mjs 找到 {var_name}")
    block = m.group(1)
    # 剥离 JS 行注释
    block = re.sub(r"//.*", "", block)
    # 给 key 加双引号
    block = re.sub(r"([{\s,])([a-zA-Z_][a-zA-Z0-9_]*)\s*:", r'\1"\2":', block)
    # 移除尾随逗号（包含最外层块末尾的逗号）
    block = re.sub(r",\s*([}\]])", r"\1", block).strip().rstrip(",")
    return json.loads("{" + block + "}")


def load_roster():
    src = ROSTER_PATH.read_text(encoding="utf-8")
    skin_tones = _js_obj_block_to_dict(src, "SKIN_TONES")
    hair_colors = _js_obj_block_to_dict(src, "HAIR_COLORS")
    pant_shoe = _js_obj_block_to_dict(src, "PANT_SHOE")
    m = re.search(r"export const ROSTER\s*=\s*\[(.*?)\n\];", src, re.S)
    if not m:
        raise RuntimeError("无法在 roster.mjs 找到 ROSTER")
    arr = m.group(1)
    arr = re.sub(r"//.*", "", arr)
    arr = re.sub(r"([{\s,])([a-zA-Z_][a-zA-Z0-9_]*)\s*:", r'\1"\2":', arr)
    arr = re.sub(r",\s*([}\]])", r"\1", arr).strip().rstrip(",")
    roster = json.loads("[" + arr + "]")
    return roster, skin_tones, hair_colors, pant_shoe


# ---------------------------------------------------------------------------
# 材质系统（Principled BSDF — Blender 5.2 规范输入名）
# ---------------------------------------------------------------------------

def _theme_hex(h: str, theme: str) -> str:
    return dark_palette_hex(h) if theme == "dark" else h


def make_mat_clay(name, hex_col, roughness=0.74, spec=0.12, sss=0.0, coat=0.0,
                  coat_rough=0.1, metallic=0.0, bump_scale=42.0, bump_strength=0.020,
                  theme="light"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba_lin(_theme_hex(hex_col, theme))
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Specular IOR Level"].default_value = spec
    if sss > 0.0:
        bsdf.inputs["Subsurface Weight"].default_value = sss
        bsdf.inputs["Subsurface Scale"].default_value = 0.14
        bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.48, 0.30)
    if coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if bump_strength > 0.0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = bump_scale
        noise.inputs["Detail"].default_value = 4.0
        noise.inputs["Roughness"].default_value = 0.65
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.02
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_skin_with_blush(name, skin_dict, theme="light", head_center=(0, 0, 0),
                             show_blush=True):
    """程序化双颊柔雾腮红 + 丝缎软陶微 SSS 肤色，零接缝超自然！"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    base_col = hex_to_rgba_lin(_theme_hex(skin_dict["base"], theme))
    blush_col = hex_to_rgba_lin(_theme_hex(skin_dict["blush"], theme))

    bsdf.inputs["Roughness"].default_value = 0.64 if theme == "light" else 0.66
    bsdf.inputs["Specular IOR Level"].default_value = 0.10
    bsdf.inputs["Subsurface Weight"].default_value = 0.14 if theme == "light" else 0.12
    bsdf.inputs["Subsurface Scale"].default_value = 0.14
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.28)
    bsdf.inputs["Coat Weight"].default_value = 0.0
    bsdf.inputs["Coat Roughness"].default_value = 0.50

    if show_blush:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        # 在头部局部坐标下计算左右双颊椭圆距离: 中心 (±0.77, -0.82, -0.35)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])

        def _cheek_mask(cx, cy, cz, rx, ry, rz):
            sub_x = nt.nodes.new("ShaderNodeMath")
            sub_x.operation = "SUBTRACT"
            sub_x.inputs[1].default_value = cx
            nt.links.new(sep.outputs["X"], sub_x.inputs[0])
            div_x = nt.nodes.new("ShaderNodeMath")
            div_x.operation = "DIVIDE"
            div_x.inputs[1].default_value = rx
            nt.links.new(sub_x.outputs[0], div_x.inputs[0])
            sq_x = nt.nodes.new("ShaderNodeMath")
            sq_x.operation = "MULTIPLY"
            nt.links.new(div_x.outputs[0], sq_x.inputs[0])
            nt.links.new(div_x.outputs[0], sq_x.inputs[1])

            sub_z = nt.nodes.new("ShaderNodeMath")
            sub_z.operation = "SUBTRACT"
            sub_z.inputs[1].default_value = cz
            nt.links.new(sep.outputs["Z"], sub_z.inputs[0])
            div_z = nt.nodes.new("ShaderNodeMath")
            div_z.operation = "DIVIDE"
            div_z.inputs[1].default_value = rz
            nt.links.new(sub_z.outputs[0], div_z.inputs[0])
            sq_z = nt.nodes.new("ShaderNodeMath")
            sq_z.operation = "MULTIPLY"
            nt.links.new(div_z.outputs[0], sq_z.inputs[0])
            nt.links.new(div_z.outputs[0], sq_z.inputs[1])

            add_xz = nt.nodes.new("ShaderNodeMath")
            add_xz.operation = "ADD"
            nt.links.new(sq_x.outputs[0], add_xz.inputs[0])
            nt.links.new(sq_z.outputs[0], add_xz.inputs[1])

            # 仅限前脸 (Y < -0.15)
            lt_y = nt.nodes.new("ShaderNodeMath")
            lt_y.operation = "LESS_THAN"
            lt_y.inputs[1].default_value = cy
            nt.links.new(sep.outputs["Y"], lt_y.inputs[0])

            # 平滑衰减 map range: 0 -> 1, 1 -> 0
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.interpolation_type = "SMOOTHSTEP"
            mr.clamp = True
            mr.inputs["From Min"].default_value = 0.02
            mr.inputs["From Max"].default_value = 1.12
            mr.inputs["To Min"].default_value = 0.56 if theme == "light" else 0.48
            mr.inputs["To Max"].default_value = 0.0
            nt.links.new(add_xz.outputs[0], mr.inputs["Value"])

            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            nt.links.new(mr.outputs["Result"], mul.inputs[0])
            nt.links.new(lt_y.outputs[0], mul.inputs[1])
            return mul

        m_l = _cheek_mask(-0.76, -0.25, -0.32, 0.36, 1.0, 0.26)
        m_r = _cheek_mask(0.76, -0.25, -0.32, 0.36, 1.0, 0.26)
        m_max = nt.nodes.new("ShaderNodeMath")
        m_max.operation = "MAXIMUM"
        nt.links.new(m_l.outputs[0], m_max.inputs[0])
        nt.links.new(m_r.outputs[0], m_max.inputs[1])

        mix_c = nt.nodes.new("ShaderNodeMix")
        mix_c.data_type = "RGBA"
        mix_c.inputs["A"].default_value = base_col
        mix_c.inputs["B"].default_value = blush_col
        nt.links.new(m_max.outputs[0], mix_c.inputs["Factor"])
        nt.links.new(mix_c.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = base_col

    # 极其细腻的软陶微肌理
    tc2 = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 95.0
    noise.inputs["Detail"].default_value = 3.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.012
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(tc2.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_plaid(name, base_hex, theme="light"):
    """程序化无缝格纹针织衬衫材质。"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    deep_hex = shift_lum_hex(base_hex, 0.70)
    light_hex = mix_hex(base_hex, "#FFFFFF", 0.36)
    c_base = hex_to_rgba_lin(_theme_hex(base_hex, theme))
    c_deep = hex_to_rgba_lin(_theme_hex(deep_hex, theme))
    c_light = hex_to_rgba_lin(_theme_hex(light_hex, theme))

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])

    def _stripe(val_sock, period, width):
        wave = nt.nodes.new("ShaderNodeMath")
        wave.operation = "PINGPONG"
        wave.inputs[1].default_value = period
        nt.links.new(val_sock, wave.inputs[0])
        lt = nt.nodes.new("ShaderNodeMath")
        lt.operation = "LESS_THAN"
        lt.inputs[1].default_value = width
        nt.links.new(wave.outputs[0], lt.inputs[0])
        return lt

    sx = _stripe(sep.outputs["X"], 0.36, 0.085)
    sz = _stripe(sep.outputs["Z"], 0.36, 0.085)
    s_add = nt.nodes.new("ShaderNodeMath")
    s_add.operation = "ADD"
    s_add.use_clamp = True
    nt.links.new(sx.outputs[0], s_add.inputs[0])
    nt.links.new(sz.outputs[0], s_add.inputs[1])

    s_mul = nt.nodes.new("ShaderNodeMath")
    s_mul.operation = "MULTIPLY"
    nt.links.new(sx.outputs[0], s_mul.inputs[0])
    nt.links.new(sz.outputs[0], s_mul.inputs[1])

    mix1 = nt.nodes.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    mix1.inputs["A"].default_value = c_base
    mix1.inputs["B"].default_value = c_deep
    nt.links.new(s_add.outputs[0], mix1.inputs["Factor"])

    # 细亮线交叉
    thin_x = _stripe(sep.outputs["X"], 0.72, 0.025)
    mix2 = nt.nodes.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    mix2.inputs["B"].default_value = c_light
    nt.links.new(mix1.outputs["Result"], mix2.inputs["A"])
    nt.links.new(thin_x.outputs[0], mix2.inputs["Factor"])

    # 交叉格加深
    mix3 = nt.nodes.new("ShaderNodeMix")
    mix3.data_type = "RGBA"
    mix3.inputs["B"].default_value = hex_to_rgba_lin(_theme_hex(shift_lum_hex(base_hex, 0.56), theme))
    nt.links.new(mix2.outputs["Result"], mix3.inputs["A"])
    nt.links.new(s_mul.outputs[0], mix3.inputs["Factor"])

    nt.links.new(mix3.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.84
    bsdf.inputs["Specular IOR Level"].default_value = 0.10

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 120.0
    noise.inputs["Detail"].default_value = 3.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.035
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_eye(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba_lin("#1A151E")
    bsdf.inputs["Roughness"].default_value = 0.04
    bsdf.inputs["Specular IOR Level"].default_value = 0.90
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.02
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_emissive_white(name, strength=0.42):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.05
    bsdf.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_glass(name, tint_hex="#FFFFFF", alpha=0.22, rough=0.06, theme="light"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba_lin(_theme_hex(tint_hex, theme))
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["IOR"].default_value = 1.48
    bsdf.inputs["Transmission Weight"].default_value = 0.85
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Coat Weight"].default_value = 0.8
    bsdf.inputs["Coat Roughness"].default_value = 0.04
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_hair(name, hair_dict, theme="light"):
    """高级丝绒哑光软陶头发材质：彻底消除油亮塑料白光斑，只靠漫反射柔和过渡体现立体体积！"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    base_h = hair_dict["base"]
    if theme == "dark":
        # 暗色下稍微抬升深发色避免死黑成块，突出发型轮廓层次
        r, g, b = hex_to_rgb(base_h)
        col = (srgb_to_linear(min(1.0, r * 0.92 + 0.055)),
               srgb_to_linear(min(1.0, g * 0.94 + 0.062)),
               srgb_to_linear(min(1.0, b * 1.02 + 0.088)), 1.0)
    else:
        col = hex_to_rgba_lin(base_h)
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Roughness"].default_value = 0.80
    bsdf.inputs["Specular IOR Level"].default_value = 0.07
    bsdf.inputs["Coat Weight"].default_value = 0.0
    bsdf.inputs["Coat Roughness"].default_value = 0.60

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (18.0, 18.0, 3.5)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 8.0
    noise.inputs["Detail"].default_value = 3.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.025
    bump.inputs["Distance"].default_value = 0.012
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_mat_card_bg(name, hex_col):
    """头像圆角 3D 底座卡片材质：准确还原莫兰迪柔和色值，杜绝过曝发白！"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    hi = mix_hex(hex_col, "#FFFFFF", 0.14)
    lo = shift_lum_hex(hex_col, 0.88)

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -2.3
    mr.inputs["From Max"].default_value = 2.3
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 1.0
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = hex_to_rgba_lin(lo)
    mix.inputs["B"].default_value = hex_to_rgba_lin(hi)
    nt.links.new(mr.outputs["Result"], mix.inputs["Factor"])

    # 主色轻微受光接住头部柔和 3D 阴影 + 自发光精确保持原莫兰迪色板不爆白
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.72
    bsdf.inputs["Roughness"].default_value = 0.95
    bsdf.inputs["Specular IOR Level"].default_value = 0.04
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# ---------------------------------------------------------------------------
# 基础几何构造助手（纯 bmesh / curve 数据 API，快且稳定）
# ---------------------------------------------------------------------------

def link_obj(col, obj, parent=None):
    col.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def set_smooth(mesh):
    n = len(mesh.polygons)
    if n:
        mesh.polygons.foreach_set("use_smooth", [True] * n)
    mesh.update()


def add_subsurf(obj, levels=2):
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    return mod


def make_ellipsoid(name, col, parent, mat, loc=(0, 0, 0), scale=(1, 1, 1),
                   rot=(0, 0, 0), segs=24, rings=16, subsurf=0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    obj.data.materials.append(mat)
    if subsurf > 0:
        add_subsurf(obj, subsurf)
    return link_obj(col, obj, parent)


def make_cylinder(name, col, parent, mat, radius_bottom=1.0, radius_top=1.0,
                  depth=2.0, loc=(0, 0, 0), rot=(0, 0, 0), segs=24, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=depth,
    )
    if bevel > 0.0:
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.45]
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=3, affect="EDGES", clamp_overlap=True)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    return link_obj(col, obj, parent)


def make_rounded_box(name, col, parent, mat, size=(1, 1, 1), bevel=0.1,
                     segs=3, loc=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    return link_obj(col, obj, parent)


def make_torus(name, col, parent, mat, major_r=1.0, minor_r=0.2,
               major_segs=28, minor_segs=14, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    bm = bmesh.new()
    verts_grid = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_r + minor_r * cp
            ring.append(bm.verts.new((r * ct, r * st, minor_r * sp)))
        verts_grid.append(ring)
    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((verts_grid[i][j], verts_grid[ni][j], verts_grid[ni][nj], verts_grid[i][nj]))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    obj.data.materials.append(mat)
    return link_obj(col, obj, parent)


def make_tube_curve(name, col, parent, mat, points, radii=None, bevel_depth=0.1,
                    res_u=14, bevel_res=6, closed=False, smooth_bezier=True):
    cdata = bpy.data.curves.new(name, type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = res_u
    cdata.bevel_depth = bevel_depth
    cdata.bevel_resolution = bevel_res
    cdata.use_fill_caps = True

    if smooth_bezier:
        spline = cdata.splines.new("NURBS")
        spline.points.add(len(points) - 1)
        for idx, p in enumerate(points):
            spline.points[idx].co = (p[0], p[1], p[2], 1.0)
            if radii is not None:
                spline.points[idx].radius = radii[idx]
        spline.use_endpoint_u = not closed
        spline.use_cyclic_u = closed
        spline.order_u = min(4, len(points))
    else:
        spline = cdata.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for idx, p in enumerate(points):
            spline.points[idx].co = (p[0], p[1], p[2], 1.0)
            if radii is not None:
                spline.points[idx].radius = radii[idx]
        spline.use_cyclic_u = closed

    obj = bpy.data.objects.new(name, cdata)
    obj.data.materials.append(mat)
    return link_obj(col, obj, parent)


def make_loft_mesh(name, col, parent, mat, rings, cap_bottom=True, cap_top=True, subsurf=1):
    """依据一串椭圆/自定义顶点环构建圆滑 Loft 网格。"""
    bm = bmesh.new()
    v_rings = []
    for ring in rings:
        v_rings.append([bm.verts.new(p) for p in ring])
    n = len(v_rings[0])
    for i in range(len(v_rings) - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        for j in range(n):
            nj = (j + 1) % n
            bm.faces.new((r0[j], r0[nj], r1[nj], r1[j]))
    if cap_bottom:
        c0 = sum((v.co for v in v_rings[0]), Vector((0, 0, 0))) / n
        cv0 = bm.verts.new(c0)
        for j in range(n):
            nj = (j + 1) % n
            bm.faces.new((v_rings[0][nj], v_rings[0][j], cv0))
    if cap_top:
        c1 = sum((v.co for v in v_rings[-1]), Vector((0, 0, 0))) / n
        cv1 = bm.verts.new(c1)
        for j in range(n):
            nj = (j + 1) % n
            bm.faces.new((v_rings[-1][j], v_rings[-1][nj], cv1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    if subsurf > 0:
        add_subsurf(obj, subsurf)
    return link_obj(col, obj, parent)


def make_hair_strand(name, col, parent, mat, spine_pts, rx_list, ry_list, segs=12,
                     subsurf=1, twist_z=0.0):
    """沿着中心样条构建扁圆水滴状 3D 雕塑发簇（起端丰满，尾端顺滑尖收）。"""
    rings = []
    n_pts = len(spine_pts)
    for i in range(n_pts):
        p = Vector(spine_pts[i])
        if i == 0:
            t = (Vector(spine_pts[1]) - p).normalized()
        elif i == n_pts - 1:
            t = (p - Vector(spine_pts[-2])).normalized()
        else:
            t = (Vector(spine_pts[i + 1]) - Vector(spine_pts[i - 1])).normalized()
        ref = Vector((0, 1, 0)) if abs(t.y) < 0.85 else Vector((1, 0, 0))
        u = t.cross(ref).normalized()
        v = u.cross(t).normalized()
        ang_off = twist_z * (i / max(1, n_pts - 1))
        rx, ry = rx_list[i], ry_list[i]
        ring = []
        for j in range(segs):
            a = 2.0 * math.pi * j / segs + ang_off
            ring.append(p + u * (math.cos(a) * rx) + v * (math.sin(a) * ry))
        rings.append(ring)
    return make_loft_mesh(name, col, parent, mat, rings, cap_bottom=True, cap_top=True, subsurf=subsurf)


def make_head_surface_point(x: float, z_rel: float, rx=1.24, ry=1.08, rz=1.14, offset=0.0):
    """返回标准娃娃头模前脸 (y < 0) 精确表面坐标。"""
    u = max(-0.96, min(0.96, x / rx))
    w = max(-0.96, min(0.96, z_rel / rz))
    rad = max(0.02, 1.0 - u * u - w * w)
    # 配合下颌轻微圆嘟嘟收窄形变
    cheek_mul = 1.0 + (0.045 if z_rel < 0 else -0.02) * max(0.0, 1.0 - abs(z_rel) / rz)
    y = -ry * math.sqrt(rad) * cheek_mul - offset
    return Vector((x, y, z_rel))


# ---------------------------------------------------------------------------
# 精致盲盒头部雕塑（含脸型、耳廓、五官、眼镜、8 种真 3D 发型）
# ---------------------------------------------------------------------------

def build_head_mesh(name, col, parent, mat, loc):
    """塑形 Pop Mart 感软陶 Q 版娃娃头模：饱满微宽双颊、轻收圆下巴、柔润前额。"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=22, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # 基础比例: 宽 1.24, 前后深 1.08, 高 1.14
        # 双颊略丰满（下半脸略宽且微前鼓，极具可爱盲盒娃娃神韵！）
        cheek_band = math.exp(-((z + 0.25) / 0.45) ** 2)
        chin_taper = 1.0 - 0.08 * max(0.0, -z - 0.35) ** 1.4
        sx = 1.24 * (1.0 + 0.055 * cheek_band) * chin_taper
        sy = 1.08 * (1.0 + (0.045 if y < 0 else -0.02) * cheek_band)
        sz = 1.14
        v.co.x = x * sx
        v.co.y = y * sy
        v.co.z = z * sz
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.data.materials.append(mat)
    add_subsurf(obj, 1)
    return link_obj(col, obj, parent)


def build_ears(col, parent, skin_mat, blush_ear_mat, head_z):
    for side in (-1, 1):
        ear = make_ellipsoid(
            f"Ear_{side}", col, parent, skin_mat,
            loc=(side * 1.24, 0.02, head_z - 0.06),
            scale=(0.20, 0.13, 0.25),
            rot=(0.0, side * -0.14, 0.0),
            segs=16, rings=12,
        )
        # 内耳廓淡淡暖粉窝
        make_ellipsoid(
            f"InnerEar_{side}", col, parent, blush_ear_mat,
            loc=(side * 1.25, -0.075, head_z - 0.06),
            scale=(0.11, 0.06, 0.14),
            rot=(0.0, side * -0.14, 0.0),
            segs=12, rings=8,
        )


def build_face_features(col, parent, person, skin_dict, hair_dict, theme, head_z, open_mouth):
    eye_mat = make_mat_eye("MatEye")
    hi_mat = make_mat_emissive_white("MatEyeHi", strength=0.80 if theme == "light" else 0.95)
    brow_hex = mix_hex(hair_dict["base"], "#3A3138", 0.16)
    brow_mat = make_mat_clay("MatBrow", brow_hex, roughness=0.58, spec=0.22, theme=theme)
    mouth_mat = make_mat_clay("MatMouth", skin_dict["mouth"], roughness=0.45, spec=0.28, theme=theme)
    # 软陶微凸小鼻点：仅混极淡暖桃色，乖巧灵动绝不显老！
    nose_hex = mix_hex(skin_dict["base"], skin_dict["blush"], 0.14)
    nose_mat = make_mat_clay("MatNose", nose_hex, roughness=0.52, sss=0.20, theme=theme)

    # 双眼（盲盒 Q 版灵魂大眼珠：更大、略靠下、双高光清亮！）
    for side in (-1, 1):
        ex = side * 0.47
        ez_rel = -0.02
        p = make_head_surface_point(ex, ez_rel, offset=-0.028)
        eye_pos = (p.x, p.y, head_z + p.z)
        yaw = side * 0.34
        make_ellipsoid(
            f"Eye_{side}", col, parent, eye_mat,
            loc=eye_pos,
            scale=(0.168, 0.105, 0.215),
            rot=(0.06, 0.0, yaw),
            segs=22, rings=16,
        )
        # 主清透高光点（左上）
        p_hi1 = make_head_surface_point(ex - 0.056, ez_rel + 0.088, offset=0.062)
        make_ellipsoid(
            f"EyeHi1_{side}", col, parent, hi_mat,
            loc=(p_hi1.x, p_hi1.y, head_z + p_hi1.z),
            scale=(0.060, 0.032, 0.064),
            segs=12, rings=8,
        )
        # 次微弱高光点（右下）
        p_hi2 = make_head_surface_point(ex + 0.058, ez_rel - 0.072, offset=0.060)
        make_ellipsoid(
            f"EyeHi2_{side}", col, parent, hi_mat,
            loc=(p_hi2.x, p_hi2.y, head_z + p_hi2.z),
            scale=(0.028, 0.018, 0.028),
            segs=10, rings=8,
        )

    # 超精致微扁小鼻点（软陶轻点一笔，绝不突兀！）
    p_nose = make_head_surface_point(0.0, -0.22, offset=0.008)
    make_ellipsoid(
        "Nose", col, parent, nose_mat,
        loc=(0.0, p_nose.y, head_z + p_nose.z),
        scale=(0.052, 0.028, 0.034),
        segs=14, rings=10,
    )

    # 眉毛（温和舒展不挑眉/不八字）
    for side in (-1, 1):
        xs = [side * 0.28, side * 0.47, side * 0.65]
        if person["brow"] == "straight":
            zs = [0.295, 0.312, 0.305]
            b_rad = 0.035
        else:
            zs = [0.285, 0.345, 0.295]
            b_rad = 0.030
        pts = []
        for x, zr in zip(xs, zs):
            sp = make_head_surface_point(x, zr, offset=0.024)
            pts.append((sp.x, sp.y, head_z + sp.z))
        make_tube_curve(f"Brow_{side}", col, parent, brow_mat, pts, bevel_depth=b_rad, res_u=12)

    # 嘴唇
    if open_mouth:
        # 开心元气张嘴笑（圆润 D 型暖棕深口腔 + 可爱粉嫩小舌头）
        p_m = make_head_surface_point(0.0, -0.45, offset=0.010)
        mouth_cav = make_mat_clay("MatMouthIn", "#7A2E2B", roughness=0.58, spec=0.14, theme=theme)
        tongue_mat = make_mat_clay("MatTongue", "#F29494", roughness=0.45, sss=0.25, theme=theme)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1.0)
        for v in bm.verts:
            if v.co.z > 0.05:
                v.co.z = 0.05
            v.co.x *= 0.22
            v.co.y *= 0.10
            v.co.z *= 0.23
        mesh = bpy.data.meshes.new("OpenMouth")
        bm.to_mesh(mesh)
        bm.free()
        set_smooth(mesh)
        m_obj = bpy.data.objects.new("OpenMouth", mesh)
        m_obj.location = (0.0, p_m.y + 0.014, head_z + p_m.z + 0.04)
        m_obj.data.materials.append(mouth_cav)
        link_obj(col, m_obj, parent)
        pts_lip = []
        for lx, lz in [(-0.22, -0.41), (0.0, -0.415), (0.22, -0.41)]:
            sp = make_head_surface_point(lx, lz, offset=0.025)
            pts_lip.append((sp.x, sp.y, head_z + sp.z))
        make_tube_curve("SmileUpper", col, parent, mouth_mat, pts_lip, bevel_depth=0.019, res_u=12)
        make_ellipsoid(
            "Tongue", col, parent, tongue_mat,
            loc=(0.0, p_m.y - 0.022, head_z + p_m.z - 0.09),
            scale=(0.135, 0.064, 0.075),
            segs=14, rings=10,
        )
    else:
        # 温柔微笑弧
        pts_s = []
        for lx, lz in [(-0.19, -0.42), (-0.08, -0.49), (0.0, -0.50), (0.08, -0.49), (0.19, -0.42)]:
            sp = make_head_surface_point(lx, lz, offset=0.026)
            pts_s.append((sp.x, sp.y, head_z + sp.z))
        make_tube_curve("Smile", col, parent, mouth_mat, pts_s, bevel_depth=0.025, res_u=14)


def build_glasses(col, parent, gtype, head_z, theme):
    if gtype == "none":
        return
    # 极致通透镜片：无折射雾面，绝不遮蔽黑亮灵动眼神！
    lens_mat = bpy.data.materials.new("MatLensClear")
    lens_mat.use_nodes = True
    nt = lens_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.97, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.04
    bsdf.inputs["Specular IOR Level"].default_value = 0.35
    bsdf.inputs["Transmission Weight"].default_value = 0.0
    bsdf.inputs["Alpha"].default_value = 0.045

    ey_z = head_z - 0.02
    ey_y = -1.09

    if gtype == "black-square":
        f_mat = make_mat_clay("MatFrame", "#24222C", roughness=0.22, spec=0.62, coat=0.55, coat_rough=0.12, theme=theme)
        for side in (-1, 1):
            cx = side * 0.47
            pts = [
                (cx - 0.30, ey_y + 0.05, ey_z + 0.22),
                (cx + 0.30, ey_y + 0.05, ey_z + 0.22),
                (cx + 0.30, ey_y + 0.05, ey_z - 0.21),
                (cx - 0.30, ey_y + 0.05, ey_z - 0.21),
            ]
            curved = [(px, ey_y + 0.10 * (abs(px) / 0.8), pz) for px, py, pz in pts]
            make_tube_curve(f"GlassFrame_{side}", col, parent, f_mat, curved,
                            bevel_depth=0.036, res_u=10, closed=True, smooth_bezier=True)
            make_ellipsoid(
                f"Lens_{side}", col, parent, lens_mat,
                loc=(cx, ey_y + 0.075, ey_z),
                scale=(0.27, 0.012, 0.19),
                rot=(0.0, 0.0, side * 0.18),
                segs=16, rings=10,
            )
            make_tube_curve(
                f"Temple_{side}", col, parent, f_mat,
                [(cx + side * 0.30, ey_y + 0.10, ey_z + 0.08),
                 (side * 1.18, -0.50, ey_z + 0.04),
                 (side * 1.24, 0.08, ey_z - 0.01)],
                bevel_depth=0.028, res_u=10,
            )
        make_tube_curve("Bridge", col, parent, f_mat,
                        [(-0.17, ey_y + 0.01, ey_z + 0.05), (0.0, ey_y - 0.02, ey_z + 0.08), (0.17, ey_y + 0.01, ey_z + 0.05)],
                        bevel_depth=0.030, res_u=8)

    elif gtype == "gold-round":
        f_mat = make_mat_clay("MatFrameGold", "#D3A855", roughness=0.22, metallic=0.88, spec=0.82, theme=theme)
        for side in (-1, 1):
            cx = side * 0.47
            make_torus(
                f"GoldRim_{side}", col, parent, f_mat,
                major_r=0.315, minor_r=0.032,
                loc=(cx, ey_y + 0.04, ey_z),
                rot=(math.radians(90), 0.0, side * 0.16),
                major_segs=32, minor_segs=12,
            )
            make_ellipsoid(
                f"Lens_{side}", col, parent, lens_mat,
                loc=(cx, ey_y + 0.05, ey_z),
                scale=(0.28, 0.010, 0.28),
                rot=(0.0, 0.0, side * 0.16),
                segs=16, rings=10,
            )
            make_tube_curve(
                f"Temple_{side}", col, parent, f_mat,
                [(cx + side * 0.30, ey_y + 0.09, ey_z + 0.05),
                 (side * 1.18, -0.45, ey_z + 0.02),
                 (side * 1.24, 0.10, ey_z - 0.02)],
                bevel_depth=0.024, res_u=10,
            )
        make_tube_curve("Bridge", col, parent, f_mat,
                        [(-0.16, ey_y + 0.02, ey_z + 0.06), (0.0, ey_y - 0.03, ey_z + 0.11), (0.16, ey_y + 0.02, ey_z + 0.06)],
                        bevel_depth=0.025, res_u=10)

    elif gtype == "half-rim":
        f_mat = make_mat_clay("MatFrameHalf", "#2C303A", roughness=0.22, metallic=0.45, spec=0.70, theme=theme)
        thin_mat = make_mat_clay("MatFrameThin", "#9298A6", roughness=0.28, metallic=0.80, theme=theme)
        for side in (-1, 1):
            cx = side * 0.47
            top_pts = [
                (cx - 0.31, ey_y + 0.08, ey_z - 0.01),
                (cx - 0.26, ey_y + 0.05, ey_z + 0.23),
                (cx, ey_y + 0.02, ey_z + 0.24),
                (cx + 0.26, ey_y + 0.05, ey_z + 0.23),
                (cx + 0.31, ey_y + 0.08, ey_z - 0.01),
            ]
            make_tube_curve(f"HalfTop_{side}", col, parent, f_mat, top_pts, bevel_depth=0.040, res_u=12)
            bot_pts = [
                (cx - 0.30, ey_y + 0.08, ey_z - 0.01),
                (cx - 0.22, ey_y + 0.06, ey_z - 0.21),
                (cx, ey_y + 0.03, ey_z - 0.22),
                (cx + 0.22, ey_y + 0.06, ey_z - 0.21),
                (cx + 0.30, ey_y + 0.08, ey_z - 0.01),
            ]
            make_tube_curve(f"HalfBot_{side}", col, parent, thin_mat, bot_pts, bevel_depth=0.016, res_u=12)
            make_ellipsoid(
                f"Lens_{side}", col, parent, lens_mat,
                loc=(cx, ey_y + 0.07, ey_z),
                scale=(0.28, 0.010, 0.21),
                rot=(0.0, 0.0, side * 0.16),
                segs=16, rings=10,
            )
            make_tube_curve(
                f"Temple_{side}", col, parent, f_mat,
                [(cx + side * 0.30, ey_y + 0.09, ey_z + 0.07),
                 (side * 1.18, -0.46, ey_z + 0.02),
                 (side * 1.24, 0.08, ey_z - 0.02)],
                bevel_depth=0.025, res_u=10,
            )
        make_tube_curve("Bridge", col, parent, thin_mat,
                        [(-0.16, ey_y + 0.02, ey_z + 0.08), (0.0, ey_y - 0.02, ey_z + 0.10), (0.16, ey_y + 0.02, ey_z + 0.08)],
                        bevel_depth=0.024, res_u=8)


# ---------------------------------------------------------------------------
# 8 种超高辨识度真 3D 雕塑发型（正面与 back 背面均立体丰满！）
# ---------------------------------------------------------------------------

def build_hair_cap(name, col, parent, mat, head_z, scale=(1.32, 1.18, 1.23),
                   front_cut_z=0.32, front_tilt=0.32, back_low_z=-0.85, bulge=0.0):
    """构建贴合娃娃头模且前额开口利落的雕塑发帽底壳。"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=24, radius=1.0)
    to_del = []
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # 计算前额发际线开口边界
        if y < -0.10:
            # 越靠前 (y 越小)，发际线开口越高；越靠脸颊两侧，发际线自然下降包边
            edge_cut = front_cut_z + front_tilt * (-y - 0.10) - 0.30 * (x * x)
            if z < edge_cut:
                to_del.append(v)
        elif z < back_low_z:
            to_del.append(v)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    # 轻微立体膨胀和厚化
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        top_puff = 1.0 + bulge * max(0.0, z)
        v.co.x = x * scale[0] * top_puff
        v.co.y = y * scale[1] * top_puff
        v.co.z = z * scale[2] * top_puff
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (0.0, 0.05, head_z + 0.04)
    obj.data.materials.append(mat)
    # 添加 Solidify 给发帽边缘圆润软陶厚度！
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.095
    sol.offset = 0.65
    add_subsurf(obj, 1)
    return link_obj(col, obj, parent)


def make_hair_curtain(name, col, parent, mat, head_z, deg_min=-108, deg_max=108,
                      u_segs=32, v_segs=10, profile=None, wave_amp=0.055, wave_freq=5.0,
                      thickness=0.22, edge_taper=0.14):
    """构建一整块丝滑连续、带柔和黏土雕塑波纹的厚壳发帘（彻底告别香肠条/竖琴弦！）。"""
    # profile: [(z_rel, rx, ry), ...] 从上到下
    if profile is None:
        profile = [(0.35, 1.32, 1.18), (-0.50, 1.44, 1.28), (-1.30, 1.20, 1.08)]
    bm = bmesh.new()
    grid = []
    n_p = len(profile)

    def _interp_prof(t):
        ft = t * (n_p - 1)
        idx = min(n_p - 2, int(ft))
        frac = ft - idx
        z0, rx0, ry0 = profile[idx]
        z1, rx1, ry1 = profile[idx + 1]
        return (z0 + (z1 - z0) * frac, rx0 + (rx1 - rx0) * frac, ry0 + (ry1 - ry0) * frac)

    for vi in range(v_segs + 1):
        t = vi / v_segs
        z_base, rx, ry = _interp_prof(t)
        # 发帘底端微微起伏与两端圆润抬收
        row = []
        for ui in range(u_segs + 1):
            u = ui / u_segs
            deg = deg_min + (deg_max - deg_min) * u
            rad = math.radians(deg)
            sx, sy = math.sin(rad), math.cos(rad)
            # 柔和波浪雕塑起伏（只在侧面和背面中部微微显现，底部平滑收弧）
            end_env = math.sin(u * math.pi)
            wave = wave_amp * math.sin(u * math.pi * wave_freq * 2.0) * math.sin(t * math.pi) * (0.4 + 0.6 * end_env)
            # 两前缘微收向内贴合脸颊
            side_lift = edge_taper * ((1.0 - end_env) ** 1.6) * t
            z = head_z + z_base + side_lift + 0.04 * (math.cos(rad) - 1.0) * t
            x = sx * (rx + wave)
            y = sy * (ry + wave) + 0.06
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for vi in range(v_segs):
        for ui in range(u_segs):
            bm.faces.new((grid[vi][ui], grid[vi][ui + 1], grid[vi + 1][ui + 1], grid[vi + 1][ui]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = thickness
    sol.offset = 0.0
    add_subsurf(obj, 2)
    return link_obj(col, obj, parent)


def make_front_bang_sheet(name, col, parent, mat, head_z, deg_min=-54, deg_max=54,
                          u_segs=28, v_segs=7, top_z=1.18, bot_z=0.34, notch_fn=None,
                          r_scale=(1.33, 1.19), thickness=0.14):
    """构建贴合圆额头的饱满连贯雕塑前刘海片（可选温柔微呼吸缺口，零条形码感！）。"""
    bm = bmesh.new()
    grid = []
    for vi in range(v_segs + 1):
        t = vi / v_segs
        row = []
        for ui in range(u_segs + 1):
            u = ui / u_segs
            deg = deg_min + (deg_max - deg_min) * u  # 0° 为正前 (-Y)
            rad = math.radians(deg)
            cut_z = bot_z + (notch_fn(u) if notch_fn else 0.0)
            z_rel = top_z * (1.0 - t) + cut_z * t
            # 沿前额头壳球面投影外扩一点点
            nz = max(-0.85, min(0.95, z_rel / 1.24))
            lat = math.sqrt(max(0.08, 1.0 - nz * nz))
            # 刘海底部微微蓬松前翘再内扣
            puff = 0.08 * math.sin(t * math.pi)
            wave = 0.024 * math.sin(u * math.pi * 6.0) * t
            x = math.sin(rad) * (r_scale[0] * lat + puff * 0.45 + wave * 0.2)
            y = -math.cos(rad) * (r_scale[1] * lat + puff + wave) + 0.04
            row.append(bm.verts.new((x, y, head_z + z_rel)))
        grid.append(row)
    for vi in range(v_segs):
        for ui in range(u_segs):
            bm.faces.new((grid[vi][ui], grid[vi + 1][ui], grid[vi + 1][ui + 1], grid[vi][ui + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = thickness
    sol.offset = 0.35
    add_subsurf(obj, 2)
    return link_obj(col, obj, parent)


def build_hair(col, parent, person, hair_dict, theme, head_z):
    style = person["hair"]
    h_mat = make_mat_hair("MatHair", hair_dict, theme=theme)
    lan_mat = make_mat_clay("MatHairAcc", person["lanyard"], roughness=0.62, spec=0.14, coat=0.0, theme=theme)
    lan_hi_mat = make_mat_clay("MatHairAccHi", mix_hex(person["lanyard"], "#FFFFFF", 0.35),
                               roughness=0.56, spec=0.16, coat=0.0, theme=theme)

    if style == "buzz":
        # 利落短寸头：贴合圆润，双耳全露，阳光清爽
        build_hair_cap("HairBuzz", col, parent, h_mat, head_z,
                       scale=(1.27, 1.12, 1.16), front_cut_z=0.38, front_tilt=0.14, back_low_z=-0.62)
        return

    if style == "short_fluffy":
        # 微分碎盖：厚实连贯圆润日韩雕塑碎盖发片 + 蓬松饱满后脑发帽（无尖角！）
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.34, 1.21, 1.24), front_cut_z=0.30, front_tilt=0.28, back_low_z=-0.68, bulge=0.05)
        def _fluff_notch(u):
            # 3 个柔和浅圆弧层次口 + 两侧顺势贴合太阳穴
            n1 = 0.09 * math.exp(-((u - 0.28) / 0.060) ** 2)
            n2 = 0.11 * math.exp(-((u - 0.52) / 0.068) ** 2)
            n3 = 0.08 * math.exp(-((u - 0.75) / 0.060) ** 2)
            side = -0.14 * (abs(u - 0.5) * 2.0) ** 2.4
            return n1 + n2 + n3 + side
        make_front_bang_sheet("FluffBangSheet", col, parent, h_mat, head_z,
                              deg_min=-62, deg_max=62, top_z=1.18, bot_z=0.38,
                              notch_fn=_fluff_notch, r_scale=(1.35, 1.21), thickness=0.15)
        # 后脑饱满微翘一体短发尾（取消凸起顶簇，轮廓圆润自然零小角！）
        make_hair_curtain("FluffBack", col, parent, h_mat, head_z,
                          deg_min=-84, deg_max=84, u_segs=24, v_segs=6,
                          profile=[(0.42, 1.28, 1.14), (-0.36, 1.33, 1.20), (-0.86, 1.16, 1.04)],
                          wave_amp=0.036, wave_freq=4.0, thickness=0.18, edge_taper=0.22)
        return

    if style == "side_part":
        # 三七分短发：饱满左三右七顺滑雕塑分缝发冠（完整露出清爽双眉！）
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.33, 1.19, 1.22), front_cut_z=0.30, front_tilt=0.30, back_low_z=-0.70, bulge=0.04)
        def _part_notch(u):
            v_part = 0.22 * math.exp(-((u - 0.32) / 0.085) ** 2)
            sweep = -0.09 * (u - 0.32)
            return v_part + sweep
        make_front_bang_sheet("SidePartSheet", col, parent, h_mat, head_z,
                              deg_min=-62, deg_max=62, top_z=1.18, bot_z=0.38,
                              notch_fn=_part_notch, r_scale=(1.34, 1.20), thickness=0.15)
        make_hair_curtain("SidePartBack", col, parent, h_mat, head_z,
                          deg_min=-84, deg_max=84, u_segs=24, v_segs=6,
                          profile=[(0.44, 1.26, 1.12), (-0.34, 1.30, 1.18), (-0.80, 1.12, 1.00)],
                          wave_amp=0.028, wave_freq=3.0, thickness=0.17, edge_taper=0.20)
        return

    if style == "bob_bangs":
        # 空气刘海波波头：超级丝滑内扣齐下巴一体波波头 + 轻柔微隙空气刘海！
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.35, 1.21, 1.23), front_cut_z=0.30, front_tilt=0.30, back_low_z=-0.88, bulge=0.03)
        def _air_notch(u):
            n1 = 0.10 * math.exp(-((u - 0.30) / 0.052) ** 2)
            n2 = 0.12 * math.exp(-((u - 0.50) / 0.056) ** 2)
            n3 = 0.10 * math.exp(-((u - 0.70) / 0.052) ** 2)
            side = -0.14 * (abs(u - 0.5) * 2.0) ** 2.4
            return n1 + n2 + n3 + side
        make_front_bang_sheet("BobBangSheet", col, parent, h_mat, head_z,
                              deg_min=-62, deg_max=62, top_z=1.18, bot_z=0.36,
                              notch_fn=_air_notch, r_scale=(1.35, 1.21), thickness=0.15)
        make_hair_curtain("BobCurtain", col, parent, h_mat, head_z,
                          deg_min=-106, deg_max=106, u_segs=34, v_segs=10,
                          profile=[
                              (0.48, 1.26, 1.14),
                              (-0.18, 1.46, 1.30),
                              (-0.72, 1.45, 1.28),
                              (-1.18, 1.26, 1.12),
                              (-1.34, 1.06, 0.96),
                          ],
                          wave_amp=0.028, wave_freq=4.0, thickness=0.24, edge_taper=0.12)
        return

    if style == "clip_bob":
        # 发卡短发：偏分顺滑齐耳一体波波 + 清晰可爱的糖果色立体小发卡！
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.34, 1.20, 1.22), front_cut_z=0.30, front_tilt=0.30, back_low_z=-0.84, bulge=0.03)
        def _clip_notch(u):
            v_part = 0.20 * math.exp(-((u - 0.30) / 0.080) ** 2)
            return v_part - 0.06 * (u - 0.30) - 0.12 * (abs(u - 0.5) * 2.0) ** 2.4
        make_front_bang_sheet("ClipBangSheet", col, parent, h_mat, head_z,
                              deg_min=-62, deg_max=62, top_z=1.18, bot_z=0.38,
                              notch_fn=_clip_notch, r_scale=(1.34, 1.20), thickness=0.15)
        make_hair_curtain("ClipCurtain", col, parent, h_mat, head_z,
                          deg_min=-102, deg_max=102, u_segs=32, v_segs=9,
                          profile=[
                              (0.48, 1.25, 1.12),
                              (-0.20, 1.43, 1.27),
                              (-0.66, 1.42, 1.25),
                              (-1.04, 1.22, 1.08),
                          ],
                          wave_amp=0.026, wave_freq=4.0, thickness=0.23, edge_taper=0.12)
        # 左额亮色亚克力糖果小发卡（完整清晰凸显在刘海表面！）
        clip_p = make_head_surface_point(-0.68, 0.62, rx=1.35, ry=1.22, rz=1.22, offset=0.27)
        make_rounded_box(
            "HairClipFront", col, parent, lan_mat,
            size=(0.60, 0.14, 0.22), bevel=0.06, segs=3,
            loc=(clip_p.x, clip_p.y, head_z + clip_p.z),
            rot=(-0.18, -0.34, 0.52),
        )
        make_rounded_box(
            "HairClipStripe", col, parent, lan_hi_mat,
            size=(0.40, 0.15, 0.075), bevel=0.025, segs=2,
            loc=(clip_p.x - 0.01, clip_p.y - 0.018, head_z + clip_p.z + 0.02),
            rot=(-0.18, -0.34, 0.52),
        )
        # 背面右侧小发卡呼应（紧贴发帘外表面清晰可见）
        make_rounded_box(
            "HairClipBack", col, parent, lan_mat,
            size=(0.48, 0.12, 0.18), bevel=0.045, segs=2,
            loc=(0.74, 1.44, head_z - 0.10),
            rot=(0.06, 0.18, -0.50),
        )
        return

    if style == "long_straight":
        # 黑长直：柔顺中分八字刘海 + 贴肩顺滑垂发 + 连续瀑布一体丝绸长发帘！
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.35, 1.21, 1.23), front_cut_z=0.26, front_tilt=0.32, back_low_z=-0.88, bulge=0.03)
        def _mid_part(u):
            return 0.30 * math.exp(-((u - 0.50) / 0.12) ** 2) - 0.20 * (abs(u - 0.5) * 2.0) ** 2.2
        make_front_bang_sheet("LongBangSheet", col, parent, h_mat, head_z,
                              deg_min=-66, deg_max=66, top_z=1.18, bot_z=0.32,
                              notch_fn=_mid_part, r_scale=(1.35, 1.21), thickness=0.14)
    # 两侧贴肩垂顺纤柔发片（稍微收薄柔化自然融进后发帘）
        for side in (-1, 1):
            make_hair_strand(
                f"LongSide_{side}", col, parent, h_mat,
                [(side * 1.14, -0.10, head_z + 0.36),
                 (side * 1.28, -0.14, head_z - 0.62),
                 (side * 1.26, -0.10, head_z - 1.56),
                 (side * 1.18, -0.02, head_z - 2.18)],
                [0.24, 0.26, 0.22, 0.14], [0.18, 0.20, 0.17, 0.10], segs=12,
            )
        make_hair_curtain("LongCurtain", col, parent, h_mat, head_z,
                          deg_min=-96, deg_max=96, u_segs=36, v_segs=12,
                          profile=[
                              (0.50, 1.26, 1.14),
                              (-0.22, 1.44, 1.28),
                              (-0.95, 1.46, 1.30),
                              (-1.68, 1.44, 1.26),
                              (-2.34, 1.28, 1.10),
                          ],
                          wave_amp=0.036, wave_freq=3.5, thickness=0.25, edge_taper=0.16)
        return

    if style == "half_bun":
        # 半扎丸子头：柔顺八字刘海 + 连续一体齐肩披发帘 + 饱满圆润头顶大丸子！
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.34, 1.20, 1.22), front_cut_z=0.28, front_tilt=0.32, back_low_z=-0.90, bulge=0.03)
        def _bun_part(u):
            return 0.26 * math.exp(-((u - 0.50) / 0.11) ** 2) - 0.18 * (abs(u - 0.5) * 2.0) ** 2.2
        make_front_bang_sheet("BunBangSheet", col, parent, h_mat, head_z,
                              deg_min=-64, deg_max=64, top_z=1.18, bot_z=0.34,
                              notch_fn=_bun_part, r_scale=(1.34, 1.20), thickness=0.14)
        make_hair_curtain("BunCurtain", col, parent, h_mat, head_z,
                          deg_min=-98, deg_max=98, u_segs=34, v_segs=10,
                          profile=[
                              (0.48, 1.25, 1.12),
                              (-0.26, 1.43, 1.27),
                              (-0.92, 1.42, 1.25),
                              (-1.54, 1.24, 1.10),
                          ],
                          wave_amp=0.034, wave_freq=3.5, thickness=0.24, edge_taper=0.16)
        make_torus(
            "BunTie", col, parent, lan_mat,
            major_r=0.36, minor_r=0.105,
            loc=(0.0, 0.08, head_z + 1.20),
            major_segs=28, minor_segs=14,
        )
        make_ellipsoid(
            "TopBun", col, parent, h_mat,
            loc=(0.0, 0.10, head_z + 1.50),
            scale=(0.56, 0.52, 0.45),
            segs=24, rings=16, subsurf=1,
        )
        make_torus(
            "BunSwirl", col, parent, h_mat,
            major_r=0.33, minor_r=0.12,
            loc=(0.0, 0.10, head_z + 1.56),
            rot=(0.35, -0.25, 0.0),
            major_segs=24, minor_segs=10,
        )
        return

    if style == "low_ponytail":
        # 低马尾：柔顺中分八字刘海 + 饱满一体后脑发壳 + 发圈 + 丰盈水滴 3D 低马尾！
        build_hair_cap("HairCap", col, parent, h_mat, head_z,
                       scale=(1.33, 1.20, 1.22), front_cut_z=0.28, front_tilt=0.32, back_low_z=-0.88, bulge=0.03)
        def _pony_part(u):
            return 0.26 * math.exp(-((u - 0.50) / 0.11) ** 2) - 0.18 * (abs(u - 0.5) * 2.0) ** 2.2
        make_front_bang_sheet("PonyBangSheet", col, parent, h_mat, head_z,
                              deg_min=-64, deg_max=64, top_z=1.18, bot_z=0.34,
                              notch_fn=_pony_part, r_scale=(1.34, 1.20), thickness=0.14)
        for side in (-1, 1):
            make_hair_strand(
                f"PonyWisp_{side}", col, parent, h_mat,
                [(side * 1.14, -0.56, head_z + 0.16),
                 (side * 1.18, -0.68, head_z - 0.35),
                 (side * 1.06, -0.66, head_z - 0.78)],
                [0.10, 0.09, 0.035], [0.09, 0.08, 0.03], segs=10,
            )
        make_torus(
            "PonyTie", col, parent, lan_mat,
            major_r=0.32, minor_r=0.115,
            loc=(0.0, 1.02, head_z - 0.78),
            rot=(math.radians(64), 0.0, 0.0),
            major_segs=28, minor_segs=14,
        )
        make_hair_strand(
            "PonytailMain", col, parent, h_mat,
            [(0.0, 0.96, head_z - 0.78),
             (0.0, 1.50, head_z - 1.10),
             (0.0, 1.70, head_z - 1.88),
             (0.0, 1.46, head_z - 2.66),
             (0.0, 1.26, head_z - 2.98)],
            [0.34, 0.62, 0.64, 0.38, 0.09],
            [0.28, 0.48, 0.50, 0.30, 0.08],
            segs=18,
        )


# ---------------------------------------------------------------------------
# 躯干、6 款职场穿搭细节、工牌挂绳、四肢与鞋子
# ---------------------------------------------------------------------------

def build_torso(col, parent, person, top_mat, theme):
    """可爱微胖 A 字盲盒小身板（从下摆 z=1.56 到肩颈 z=4.33）。"""
    z_levels = [
        (1.56, 0.86, 0.52),
        (1.74, 1.06, 0.65),
        (2.35, 1.05, 0.68),
        (3.15, 0.99, 0.66),
        (3.80, 0.94, 0.61),
        (4.06, 0.86, 0.56),
        (4.24, 0.68, 0.46),
        (4.34, 0.48, 0.36),
    ]
    segs = 28
    rings = []
    for z, rx, ry in z_levels:
        ring = []
        for j in range(segs):
            a = 2.0 * math.pi * j / segs
            # 微微圆润方形感 (superellipse exponent ~ 0.82) 让肩膀和腰身更可爱挺括！
            ca, sa = math.cos(a), math.sin(a)
            x = math.copysign(abs(ca) ** 0.85, ca) * rx
            y = math.copysign(abs(sa) ** 0.85, sa) * ry
            ring.append((x, y, z))
        rings.append(ring)
    return make_loft_mesh("Torso", col, parent, top_mat, rings, cap_bottom=True, cap_top=True, subsurf=1)


def build_top_details(col, parent, person, top_mat, theme):
    style = person["topStyle"]
    top_hex = person["top"]
    deep_mat = make_mat_clay("MatTopDeep", shift_lum_hex(top_hex, 0.72), roughness=0.82, spec=0.10, theme=theme)
    white_mat = make_mat_clay("MatClothWhite", "#EAE6DE", roughness=0.82, spec=0.10, theme=theme)
    metal_mat = make_mat_clay("MatClothMetal", "#D4D8E0", roughness=0.28, metallic=0.82, spec=0.65, theme=theme)
    rib_mat = make_mat_clay("MatTopRib", shift_lum_hex(top_hex, 0.86), roughness=0.86, spec=0.08, theme=theme)

    # 下摆柔和罗纹环
    make_torus("HemRib", col, parent, rib_mat, major_r=1.0, minor_r=0.10,
               loc=(0.0, 0.0, 1.72), scale=(1.04, 0.65, 1.15), major_segs=28, minor_segs=10)

    if style == "hoodie":
        # 立体连帽圆环领口
        make_torus("HoodCollar", col, parent, deep_mat, major_r=0.58, minor_r=0.17,
                   loc=(0.0, 0.04, 4.24), rot=(0.24, 0.0, 0.0), scale=(1.12, 0.90, 0.82))
        # 背面立体蓬松叠起的小帽兜！
        make_ellipsoid("HoodBack", col, parent, deep_mat,
                       loc=(0.0, 0.56, 3.74), scale=(0.86, 0.36, 0.58),
                       rot=(-0.22, 0.0, 0.0), segs=22, rings=14, subsurf=1)
        # 前胸两条白色帽绳 + 金属小绳头
        for side in (-1, 1):
            make_tube_curve(f"Drawstring_{side}", col, parent, white_mat,
                            [(side * 0.28, -0.58, 4.10),
                             (side * 0.30, -0.68, 3.68),
                             (side * 0.31, -0.71, 3.24)],
                            bevel_depth=0.036, res_u=10)
            make_cylinder(f"Aglet_{side}", col, parent, metal_mat,
                          radius_bottom=0.040, radius_top=0.036, depth=0.14,
                          loc=(side * 0.31, -0.71, 3.16), segs=12)
        # 前腹立体袋鼠口袋（略收窄显干练合身）
        make_rounded_box("KangarooPocket", col, parent, deep_mat,
                         size=(1.00, 0.14, 0.54), bevel=0.06, segs=3,
                         loc=(0.0, -0.65, 2.26), rot=(0.05, 0.0, 0.0))

    elif style == "jacket":
        # 立体小立领 + 金属拉链 + 拉链头 + 胸前白色徽章条
        make_torus("StandCollar", col, parent, deep_mat, major_r=0.56, minor_r=0.13,
                   loc=(0.0, 0.02, 4.26), rot=(0.08, 0.0, 0.0), scale=(1.04, 0.86, 1.0))
        make_tube_curve("Zipper", col, parent, deep_mat,
                        [(0.0, -0.59, 4.18), (0.0, -0.71, 3.00), (0.0, -0.67, 1.72)],
                        bevel_depth=0.040, res_u=10)
        make_rounded_box("ZipPull", col, parent, metal_mat,
                         size=(0.12, 0.08, 0.22), bevel=0.025, loc=(0.0, -0.71, 3.92))
        make_rounded_box("ChestTab", col, parent, white_mat,
                         size=(0.34, 0.06, 0.12), bevel=0.025, loc=(0.45, -0.65, 3.55), rot=(0, 0, -0.18))

    elif style == "cardigan":
        # 干脆清爽 V 领米白内搭片（完全收在 V 领门襟内不外露尖角！）
        make_rounded_box("InnerTee", col, parent, white_mat,
                         size=(0.48, 0.14, 0.72), bevel=0.035, segs=2,
                         loc=(0.0, -0.56, 3.68), rot=(0.14, 0.0, 0.785))
        for side in (-1, 1):
            make_tube_curve(f"CardPlacket_{side}", col, parent, deep_mat,
                            [(side * 0.44, -0.56, 4.20),
                             (side * 0.16, -0.70, 3.30),
                             (side * 0.02, -0.71, 2.86)],
                            bevel_depth=0.068, res_u=10)
        make_tube_curve("CardLine", col, parent, deep_mat,
                        [(0.0, -0.70, 2.86), (0.0, -0.66, 1.72)], bevel_depth=0.036, res_u=8)
        for idx, bz in enumerate((2.64, 2.24, 1.88)):
            make_ellipsoid(f"CardBtn_{idx}", col, parent, deep_mat,
                           loc=(0.14, -0.69, bz), scale=(0.075, 0.045, 0.075), segs=12, rings=8)

    elif style == "plaid":
        # 白色立体翻领 + 门襟 + 纽扣
        for side in (-1, 1):
            make_rounded_box(f"PlaidCollar_{side}", col, parent, white_mat,
                             size=(0.46, 0.14, 0.26), bevel=0.045,
                             loc=(side * 0.30, -0.52, 4.18),
                             rot=(0.30, side * 0.36, side * -0.45))
        make_ellipsoid("PlaidInner", col, parent, white_mat,
                       loc=(0.0, -0.52, 4.02), scale=(0.34, 0.14, 0.24), segs=14, rings=10)
        for idx, bz in enumerate((3.10, 2.46, 1.92)):
            make_ellipsoid(f"PlaidBtn_{idx}", col, parent, white_mat,
                           loc=(0.0, -0.68, bz), scale=(0.065, 0.035, 0.065), segs=12, rings=8)

    elif style == "polo":
        # 双瓣立体翻领 + 前门襟 + 双白扣
        for side in (-1, 1):
            make_rounded_box(f"PoloCollar_{side}", col, parent, deep_mat,
                             size=(0.44, 0.16, 0.24), bevel=0.045,
                             loc=(side * 0.30, -0.51, 4.18),
                             rot=(0.32, side * 0.32, side * -0.42))
        make_rounded_box("PoloPlacket", col, parent, deep_mat,
                         size=(0.20, 0.08, 0.66), bevel=0.03,
                         loc=(0.0, -0.64, 3.74), rot=(0.08, 0.0, 0.0))
        for idx, bz in enumerate((3.84, 3.58)):
            make_ellipsoid(f"PoloBtn_{idx}", col, parent, white_mat,
                           loc=(0.0, -0.69, bz), scale=(0.062, 0.036, 0.062), segs=12, rings=8)

    else:
        # tee 圆润罗纹领圈
        make_torus("TeeCollar", col, parent, deep_mat, major_r=0.52, minor_r=0.095,
                   loc=(0.0, -0.02, 4.24), rot=(0.14, 0.0, 0.0), scale=(1.02, 0.85, 0.90))


def build_lanyard(col, parent, person, theme):
    lan_mat = make_mat_clay("MatLanyard", person["lanyard"], roughness=0.45, spec=0.40, theme=theme)
    white_mat = make_mat_clay("MatBadgeWhite", "#FAF9F6", roughness=0.35, coat=0.35, coat_rough=0.18, theme=theme)
    clip_mat = make_mat_clay("MatBadgeClip", "#C2C8D4", roughness=0.22, metallic=0.90, theme=theme)
    gray_mat = make_mat_clay("MatBadgeGray", "#B4BAC8", roughness=0.55, theme=theme)

    # 后颈挂绳环（back 背面清晰可见）
    make_tube_curve("LanyardBack", col, parent, lan_mat,
                    [(-0.46, 0.16, 4.28), (0.0, 0.56, 4.10), (0.46, 0.16, 4.28)],
                    bevel_depth=0.048, res_u=10)
    # 前胸 V 型挂绳
    for side in (-1, 1):
        make_tube_curve(f"LanyardFront_{side}", col, parent, lan_mat,
                        [(side * 0.44, -0.26, 4.28),
                         (side * 0.34, -0.66, 3.84),
                         (side * 0.06, -0.74, 3.28)],
                        bevel_depth=0.045, res_u=12)
    # 金属挂扣 + 白色竖版立体工牌（带色条与头像点）
    make_rounded_box("BadgeClip", col, parent, clip_mat,
                     size=(0.16, 0.08, 0.15), bevel=0.025, loc=(0.0, -0.75, 3.26))
    make_rounded_box("BadgeCard", col, parent, white_mat,
                     size=(0.48, 0.065, 0.68), bevel=0.032, segs=3,
                     loc=(0.0, -0.75, 2.86), rot=(-0.05, 0.0, 0.0))
    make_rounded_box("BadgeBand", col, parent, lan_mat,
                     size=(0.48, 0.072, 0.16), bevel=0.022, segs=2,
                     loc=(0.0, -0.758, 3.12), rot=(-0.05, 0.0, 0.0))
    make_ellipsoid("BadgeDot", col, parent, gray_mat,
                   loc=(0.0, -0.785, 2.88), scale=(0.09, 0.02, 0.09), segs=12, rings=8)
    make_rounded_box("BadgeLine", col, parent, gray_mat,
                     size=(0.28, 0.02, 0.05), bevel=0.01,
                     loc=(0.0, -0.785, 2.68))


def build_arm(name, col, parent, top_mat, cuff_mat, skin_mat, pts, cuff_at_idx=-1,
              hand_radius=0.31, shoulder_pos=None):
    """带圆润无缝球肩、袖口罗纹环与圆嘟嘟软陶小手的立体手臂（零硬台阶！）。"""
    if shoulder_pos is not None:
        make_ellipsoid(f"{name}_Shoulder", col, parent, top_mat,
                       loc=shoulder_pos, scale=(0.30, 0.30, 0.30),
                       segs=18, rings=12, subsurf=1)
    make_tube_curve(name, col, parent, top_mat, pts, bevel_depth=0.285, res_u=16, bevel_res=8)
    end_p = Vector(pts[cuff_at_idx])
    prev_p = Vector(pts[cuff_at_idx - 1])
    dir_v = (end_p - prev_p).normalized()
    # 袖口小罗纹圈
    rot_q = Vector((0, 0, 1)).rotation_difference(dir_v)
    cuff_pos = end_p - dir_v * 0.06
    make_torus(f"{name}_Cuff", col, parent, cuff_mat, major_r=0.275, minor_r=0.055,
               loc=cuff_pos, rot=rot_q.to_euler(), major_segs=20, minor_segs=10)
    # 软陶小圆手（稍微顺手臂方向延伸）
    hand_pos = end_p + dir_v * 0.22
    make_ellipsoid(f"{name}_Hand", col, parent, skin_mat,
                   loc=hand_pos, scale=(hand_radius, hand_radius * 0.92, hand_radius * 1.02),
                   rot=rot_q.to_euler(), segs=18, rings=12)
    # 可爱小小大拇指萌芽球
    thumb_off = Vector((0.18 if end_p.x < 0 else -0.18, -0.14, 0.08))
    make_ellipsoid(f"{name}_Thumb", col, parent, skin_mat,
                   loc=hand_pos + thumb_off, scale=(0.11, 0.10, 0.13), segs=12, rings=8)


def build_arms_for_pose(col, parent, pose, person, top_mat, skin_mat, theme):
    cuff_mat = make_mat_clay("MatCuff", shift_lum_hex(person["top"], 0.85), roughness=0.84, spec=0.10, theme=theme)

    if pose == "stand":
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.62, 0.0, 3.74), (-0.98, 0.0, 3.60), (-1.18, 0.02, 3.16), (-1.24, -0.02, 2.38)],
                  shoulder_pos=(-0.78, 0.0, 3.72))
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.62, 0.0, 3.74), (0.98, 0.0, 3.60), (1.18, 0.02, 3.16), (1.24, -0.02, 2.38)],
                  shoulder_pos=(0.78, 0.0, 3.72))
    elif pose == "back":
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.62, 0.0, 3.74), (-0.96, -0.02, 3.58), (-1.12, -0.05, 3.20), (-1.08, -0.10, 2.66)],
                  shoulder_pos=(-0.78, 0.0, 3.72))
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.62, 0.0, 3.74), (0.96, -0.02, 3.58), (1.12, -0.05, 3.20), (1.08, -0.10, 2.66)],
                  shoulder_pos=(0.78, 0.0, 3.72))
    elif pose == "sit":
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.62, 0.0, 3.74), (-0.96, -0.08, 3.56), (-1.12, -0.34, 3.14), (-0.64, -0.92, 2.62)],
                  shoulder_pos=(-0.78, 0.0, 3.72))
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.62, 0.0, 3.74), (0.96, -0.08, 3.56), (1.12, -0.34, 3.14), (0.64, -0.92, 2.62)],
                  shoulder_pos=(0.78, 0.0, 3.72))
    elif pose == "wave":
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.62, 0.0, 3.74), (-1.02, 0.0, 3.58), (-1.24, 0.0, 3.16), (-1.40, -0.08, 2.38)],
                  shoulder_pos=(-0.78, 0.0, 3.72))
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.64, -0.02, 3.74), (1.12, -0.10, 3.92), (1.52, -0.22, 4.34), (1.84, -0.32, 5.42)],
                  shoulder_pos=(0.80, -0.02, 3.74))
    elif pose == "cheer":
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.64, -0.02, 3.74), (-1.12, -0.10, 3.96), (-1.52, -0.20, 4.46), (-1.82, -0.28, 5.76)],
                  shoulder_pos=(-0.80, -0.02, 3.74))
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.64, -0.02, 3.74), (1.12, -0.10, 3.96), (1.52, -0.20, 4.46), (1.82, -0.28, 5.76)],
                  shoulder_pos=(0.80, -0.02, 3.74))
    elif pose == "cup":
        build_arm("ArmR", col, parent, top_mat, cuff_mat, skin_mat,
                  [(0.62, 0.0, 3.74), (0.98, 0.0, 3.58), (1.18, 0.0, 3.18), (1.20, -0.06, 2.40)],
                  shoulder_pos=(0.78, 0.0, 3.72))
        build_arm("ArmL", col, parent, top_mat, cuff_mat, skin_mat,
                  [(-0.62, 0.0, 3.74), (-0.98, -0.12, 3.56), (-1.22, -0.38, 3.26), (-0.72, -1.04, 2.98)],
                  shoulder_pos=(-0.78, 0.0, 3.72))


def build_cup(col, parent, person, theme):
    """4 种精致真 3D 饮品杯，略微放大清晰陈列于左手前方。"""
    kind = person["cup"]
    cup_grp = bpy.data.objects.new("CupGrp", None)
    cup_grp.location = (-0.28, -1.22, 3.16)
    cup_grp.scale = (1.14, 1.14, 1.14)
    link_obj(col, cup_grp, parent)
    cx, cy, cz = 0.0, 0.0, 0.0
    parent = cup_grp
    lan_mat = make_mat_clay("MatCupAccent", person["lanyard"], roughness=0.32, spec=0.55, coat=0.4, theme=theme)
    white_mat = make_mat_clay("MatCupWhite", "#FAF7F2", roughness=0.20, spec=0.65, coat=0.72, coat_rough=0.10, theme=theme)

    if kind == "thermos":
        steel_mat = make_mat_clay("MatSteel", "#DCE2EC", roughness=0.24, metallic=0.82, spec=0.85, theme=theme)
        lid_mat = make_mat_clay("MatLid", "#333946", roughness=0.42, spec=0.45, theme=theme)
        make_cylinder("ThermosBody", col, parent, steel_mat,
                      radius_bottom=0.33, radius_top=0.33, depth=0.92,
                      loc=(cx, cy, cz), segs=24, bevel=0.05)
        make_cylinder("ThermosLid", col, parent, lid_mat,
                      radius_bottom=0.34, radius_top=0.32, depth=0.22,
                      loc=(cx, cy, cz + 0.48), segs=24, bevel=0.04)
        make_torus("ThermosRing", col, parent, lan_mat,
                   major_r=0.33, minor_r=0.028, loc=(cx, cy, cz + 0.35), major_segs=24, minor_segs=10)

    elif kind == "milktea":
        cup_glass = make_mat_glass("MatMilkCup", "#F5EEE4", alpha=0.36, rough=0.08, theme=theme)
        tea_mat = make_mat_clay("MatMilkTea", "#E2B98A", roughness=0.32, spec=0.45, sss=0.15, theme=theme)
        boba_mat = make_mat_clay("MatBoba", "#341E18", roughness=0.14, spec=0.75, coat=0.9, coat_rough=0.08, theme=theme)
        # 透明杯身
        make_cylinder("MilkCup", col, parent, cup_glass,
                      radius_bottom=0.28, radius_top=0.35, depth=0.82,
                      loc=(cx, cy, cz), segs=24, bevel=0.02)
        # 温润奶茶液芯
        make_cylinder("MilkLiquid", col, parent, tea_mat,
                      radius_bottom=0.25, radius_top=0.31, depth=0.68,
                      loc=(cx, cy, cz - 0.04), segs=24)
        # 顶部透明穹顶盖 + 边环
        make_ellipsoid("MilkDome", col, parent, cup_glass,
                       loc=(cx, cy, cz + 0.40), scale=(0.355, 0.355, 0.25), segs=22, rings=12)
        make_torus("MilkRim", col, parent, white_mat, major_r=0.355, minor_r=0.032,
                   loc=(cx, cy, cz + 0.41), major_segs=24, minor_segs=10)
        # 杯底黑亮珍珠颗粒
        for idx, (ox, oy, oz) in enumerate([
            (-0.14, -0.22, -0.28), (0.0, -0.24, -0.30), (0.14, -0.21, -0.27),
            (-0.08, -0.18, -0.16), (0.08, -0.19, -0.15), (0.18, -0.05, -0.29),
            (-0.19, -0.06, -0.28),
        ]):
            make_ellipsoid(f"Boba_{idx}", col, parent, boba_mat,
                           loc=(cx + ox, cy + oy, cz + oz), scale=(0.072, 0.072, 0.070), segs=12, rings=8)
        # 粗彩色吸管
        make_cylinder("MilkStraw", col, parent, lan_mat,
                      radius_bottom=0.055, radius_top=0.055, depth=0.72,
                      loc=(cx + 0.08, cy, cz + 0.62), rot=(0.0, 0.28, 0.0), segs=14)

    elif kind == "greentea":
        glass_mat = make_mat_glass("MatTeaGlass", "#EBF7F1", alpha=0.34, rough=0.05, theme=theme)
        tea_mat = make_mat_glass("MatGreenTea", "#BBD98C", alpha=0.78, rough=0.08, theme=theme)
        leaf_mat = make_mat_clay("MatTeaLeaf", "#487442", roughness=0.55, theme=theme)
        make_cylinder("TeaGlass", col, parent, glass_mat,
                      radius_bottom=0.32, radius_top=0.34, depth=0.78,
                      loc=(cx, cy, cz), segs=24, bevel=0.04)
        make_cylinder("TeaLiquid", col, parent, tea_mat,
                      radius_bottom=0.28, radius_top=0.29, depth=0.58,
                      loc=(cx, cy, cz - 0.06), segs=24)
        # 玻璃杯耳
        make_torus("TeaHandle", col, parent, glass_mat, major_r=0.20, minor_r=0.048,
                   loc=(cx + 0.34, cy, cz + 0.02), rot=(math.radians(90), 0.0, 0.0),
                   major_segs=20, minor_segs=10)
        # 嫩绿茶叶
        for idx, (ox, oy, oz, ang) in enumerate([
            (-0.10, -0.16, -0.24, 0.4), (0.08, -0.18, -0.26, -0.5), (0.0, -0.10, -0.18, 0.2)
        ]):
            make_ellipsoid(f"TeaLeaf_{idx}", col, parent, leaf_mat,
                           loc=(cx + ox, cy + oy, cz + oz), scale=(0.11, 0.05, 0.032),
                           rot=(0.3, ang, 0.5), segs=10, rings=8)

    else:
        # mug 白瓷马克杯 + 彩色环带 + 深棕咖啡液面 + 柔和 C 型把手
        coffee_mat = make_mat_clay("MatCoffee", "#5A3328", roughness=0.14, spec=0.70, coat=0.8, coat_rough=0.06, theme=theme)
        make_cylinder("MugBody", col, parent, white_mat,
                      radius_bottom=0.35, radius_top=0.37, depth=0.76,
                      loc=(cx, cy, cz), segs=26, bevel=0.05)
        make_cylinder("MugBand", col, parent, lan_mat,
                      radius_bottom=0.365, radius_top=0.372, depth=0.20,
                      loc=(cx, cy, cz - 0.02), segs=26)
        make_ellipsoid("MugCoffee", col, parent, coffee_mat,
                       loc=(cx, cy, cz + 0.34), scale=(0.31, 0.31, 0.04), segs=20, rings=10)
        make_torus("MugHandle", col, parent, white_mat, major_r=0.21, minor_r=0.058,
                   loc=(cx + 0.37, cy, cz + 0.02), rot=(math.radians(90), 0.0, 0.0),
                   major_segs=22, minor_segs=10)


def build_legs_and_shoes(col, parent, pose, person, pant_shoe_map, theme):
    if pose in ("sit", "back"):
        return
    pants_mat = make_mat_clay("MatPants", person["pants"], roughness=0.78, spec=0.22, bump_strength=0.028, theme=theme)
    shoe_hex = pant_shoe_map.get(person["pants"], "#262A36")
    shoe_mat = make_mat_clay("MatShoe", shoe_hex, roughness=0.45, spec=0.38, theme=theme)
    sole_mat = make_mat_clay("MatSole", "#ECEAE6", roughness=0.65, spec=0.25, theme=theme)

    if pose == "cup":
        # 沙发坐姿短屈腿 + 立体小鞋（下移后画布底边安全留余量）
        for side in (-1, 1):
            lx = side * 0.42
            make_tube_curve(f"Leg_{side}", col, parent, pants_mat,
                            [(lx, -0.02, 1.88), (lx, -0.45, 1.56), (lx, -0.62, 0.86)],
                            bevel_depth=0.32, res_u=12, bevel_res=8)
            make_ellipsoid(f"Shoe_{side}", col, parent, shoe_mat,
                           loc=(lx * 1.06, -0.84, 0.72), scale=(0.38, 0.50, 0.25),
                           segs=20, rings=12, subsurf=1)
            make_ellipsoid(f"Sole_{side}", col, parent, sole_mat,
                           loc=(lx * 1.06, -0.84, 0.56), scale=(0.39, 0.51, 0.09),
                           segs=20, rings=10)
    else:
        # 站姿直腿，鞋底严格平踩在 z = 0.0 锚线！
        for side in (-1, 1):
            lx = side * 0.42
            make_tube_curve(f"Leg_{side}", col, parent, pants_mat,
                            [(lx, 0.0, 1.84), (lx, -0.02, 1.04), (lx, -0.04, 0.34)],
                            bevel_depth=0.325, res_u=12, bevel_res=8)
            # 略带外八字俏皮感的圆润潮玩小鞋
            make_ellipsoid(f"Shoe_{side}", col, parent, shoe_mat,
                           loc=(lx * 1.08, -0.20, 0.24), scale=(0.38, 0.52, 0.24),
                           rot=(0.0, 0.0, side * -0.10), segs=20, rings=12, subsurf=1)
            # 浅白橡胶鞋底（底面严格 ≈ z = 0.0！）
            make_ellipsoid(f"Sole_{side}", col, parent, sole_mat,
                           loc=(lx * 1.08, -0.20, 0.09), scale=(0.40, 0.54, 0.09),
                           rot=(0.0, 0.0, side * -0.10), segs=20, rings=10)


# ---------------------------------------------------------------------------
# 组装完整角色
# ---------------------------------------------------------------------------

def clear_collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    for obj in list(col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    # 清理孤立数据防止内存膨胀
    for block in (bpy.data.meshes, bpy.data.curves, bpy.data.materials):
        for item in list(block):
            if item.users == 0:
                block.remove(item)
    return col


def build_character(person, skin_tones, hair_colors, pant_shoe_map, pose, theme):
    col = clear_collection("CharCol")
    root = bpy.data.objects.new("CharRoot", None)
    col.objects.link(root)

    skin_dict = skin_tones[person["skin"]]
    hair_dict = hair_colors[person["hairColor"]]
    head_z = 5.312

    skin_mat = make_mat_skin_with_blush("MatSkinFace", skin_dict, theme=theme, show_blush=(pose != "back"))
    body_skin_mat = make_mat_clay("MatSkinBody", skin_dict["base"], roughness=0.64, spec=0.10, sss=0.14, theme=theme)
    ear_blush_mat = make_mat_clay("MatEarBlush", mix_hex(skin_dict["base"], skin_dict["blush"], 0.42),
                                  roughness=0.64, spec=0.10, sss=0.14, theme=theme)
    if person["topStyle"] == "plaid":
        top_mat = make_mat_plaid("MatTop", person["top"], theme=theme)
    else:
        top_mat = make_mat_clay("MatTop", person["top"], roughness=0.82, spec=0.10, bump_scale=88.0,
                                bump_strength=0.022, theme=theme)

    # 腿脚（sit/back 跳过）
    build_legs_and_shoes(col, root, pose, person, pant_shoe_map, theme)
    # 躯干 & 穿搭细节 & 工牌挂绳
    build_torso(col, root, person, top_mat, theme)
    build_top_details(col, root, person, top_mat, theme)
    build_lanyard(col, root, person, theme)
    # 脖子
    make_cylinder("Neck", col, root, body_skin_mat,
                  radius_bottom=0.38, radius_top=0.34, depth=0.60,
                  loc=(0.0, 0.0, 4.38), segs=20)
    # 手臂 + 饮品杯
    build_arms_for_pose(col, root, pose, person, top_mat, body_skin_mat, theme)
    if pose == "cup":
        build_cup(col, root, person, theme)
    # 头部（独立空物体以便材质 Object 坐标以头心为原点！）
    head_grp = bpy.data.objects.new("HeadGrp", None)
    head_grp.location = (0.0, 0.0, 0.0)
    link_obj(col, head_grp, root)
    head_obj = build_head_mesh("Head", col, head_grp, skin_mat, (0.0, 0.0, head_z))
    build_ears(col, head_grp, body_skin_mat, ear_blush_mat, head_z)

    # 让五官与腮红共享精确头心坐标
    face_open = pose in ("wave", "cheer")
    if pose != "back":
        build_face_features(col, head_grp, person, skin_dict, hair_dict, theme, head_z, face_open)
        build_glasses(col, head_grp, person["glasses"], head_z, theme)
    build_hair(col, head_grp, person, hair_dict, theme, head_z)

    # 姿势变换
    if pose == "back":
        # 天然真 3D 背面，沿 Z 轴干净旋转 180°！
        root.rotation_euler = (0.0, 0.0, math.pi)
    elif pose == "cup":
        # 严格对齐 scene-data.js: cup 坐姿头心下移 16 世界像素 = 1.6 BU (57.7% 高度)
        root.location = (0.0, 0.0, -1.60)
    else:
        root.location = (0.0, 0.0, 0.0)

    return col, root


def add_face_bg_card(col, face_bg_hex, center_z):
    """为头像模式添加 3D 圆角柔光卡片底板（透明四角，精准莫兰迪底色不发白！）。"""
    card_mat = make_mat_card_bg("MatFaceBgCard", face_bg_hex)
    card = make_rounded_box(
        "FaceBgCard", col, None, card_mat,
        size=(4.56, 0.16, 4.56),
        bevel=0.96,
        segs=7,
        loc=(0.0, 1.95, center_z),
    )
    bm = bmesh.new()
    bm.from_mesh(card.data)
    for v in bm.verts:
        if abs(v.co.y) > 0.04:
            v.co.y = math.copysign(0.08, v.co.y)
    bm.to_mesh(card.data)
    bm.free()
    set_smooth(card.data)
    return card


# ---------------------------------------------------------------------------
# 影棚灯光、相机与 Cycles 渲染设置
# ---------------------------------------------------------------------------

def setup_render_engine(samples=32):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 6

    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 65

    # Standard 色彩管理最通透还原 roster 柔和暖萌色板，AgX 略压灰但更柔；先用 AgX Medium High 或 Base 调亮
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = -0.18
    scene.view_settings.gamma = 1.0


def setup_lighting(theme):
    col = clear_collection("LightCol")
    scene = bpy.context.scene

    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("StudioWorld")
        scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg is None:
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputWorld")
        bg = nt.nodes.new("ShaderNodeBackground")
        nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    def _area(name, loc, target, energy, color, size):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        ldata.spread = math.radians(105)
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        col.objects.link(lobj)
        return lobj

    target = (0.0, 0.0, 4.0)
    if theme == "light":
        # 亮色哑光软陶影棚：巨幅低角度柔光箱 + 温和环境光，彻底杜绝头顶/额头任何纯白高光斑！
        bg.inputs["Color"].default_value = (0.94, 0.96, 0.99, 1.0)
        bg.inputs["Strength"].default_value = 0.68
        _area("KeySoft", (-7.6, -9.8, 5.8), target, 245.0, (1.0, 0.97, 0.93), 12.0)
        _area("FillSoft", (8.2, -8.8, 4.2), target, 155.0, (0.92, 0.96, 1.0), 12.0)
        _area("BackGentle", (0.0, 8.8, 4.0), (0.0, 0.0, 4.2), 95.0, (1.0, 1.0, 1.0), 11.0)
        scene.view_settings.exposure = -0.10
    else:
        # 暗色夜景哑光影棚：温和深雾蓝灰环境光 + 暖脸柔光（保持健康暖润肤色不发紫灰，0 油光斑！）
        bg.inputs["Color"].default_value = (0.24, 0.26, 0.35, 1.0)
        bg.inputs["Strength"].default_value = 0.48
        _area("KeySoft", (-7.6, -9.2, 5.4), target, 230.0, (1.0, 0.95, 0.92), 12.0)
        _area("FillWarm", (8.2, -8.6, 4.0), target, 175.0, (1.0, 0.91, 0.81), 12.0)
        _area("RimSoftL", (-7.6, 6.6, 4.4), (0.0, 0.0, 4.3), 115.0, (0.76, 0.86, 1.0), 9.0)
        _area("RimSoftR", (7.8, 6.4, 4.4), (0.0, 0.0, 4.3), 110.0, (1.0, 0.92, 0.84), 9.0)
        scene.view_settings.exposure = -0.10


def setup_camera(mode="sprite", face_center_z=5.32, ortho_scale_face=4.06):
    scene = bpy.context.scene
    col = clear_collection("CamCol")
    cdata = bpy.data.cameras.new("Cam")
    cdata.type = "ORTHO"
    cdata.sensor_fit = "VERTICAL"
    cdata.clip_start = 0.1
    cdata.clip_end = 100.0
    cobj = bpy.data.objects.new("Cam", cdata)
    col.objects.link(cobj)
    scene.camera = cobj

    if mode == "sprite":
        pitch = math.radians(CAM_PITCH_DEG)
        # 精确补偿 cos(10°) 使 y=0 处 z=0 脚底/z=5.312 头心/z=6.76 头顶严格落位！
        cdata.ortho_scale = CANVAS_H * math.cos(pitch)
        target = Vector((CANVAS_CX, 0.0, CANVAS_CZ))
        dist = 22.0
        cobj.location = target + Vector((0.0, -dist * math.cos(pitch), dist * math.sin(pitch)))
        direction = target - cobj.location
        cobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.resolution_x = 228
        scene.render.resolution_y = 368
        scene.render.resolution_percentage = 100
    else:
        pitch = math.radians(4.0)
        cdata.ortho_scale = ortho_scale_face
        target = Vector((0.0, 0.0, face_center_z))
        dist = 18.0
        cobj.location = target + Vector((0.0, -dist * math.cos(pitch), dist * math.sin(pitch)))
        direction = target - cobj.location
        cobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.resolution_x = 128
        scene.render.resolution_y = 128
        scene.render.resolution_percentage = 100


# ---------------------------------------------------------------------------
# 主渲染入口
# ---------------------------------------------------------------------------

def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--ids", type=str, default="", help="逗号分隔的角色 ID，例如 0,1,2,4,5,6")
    p.add_argument("--all", action="store_true", help="渲染全部 24 人")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--themes", type=str, default="light,dark")
    p.add_argument("--skip-faces", action="store_true")
    p.add_argument("--only-faces", action="store_true")
    p.add_argument("--out-office", type=str, default=str(DEFAULT_OFFICE_ART))
    p.add_argument("--out-faces", type=str, default=str(DEFAULT_FACES_DIR))
    return p.parse_args(argv)


def main():
    t0 = time.time()
    args = parse_args()
    roster, skin_tones, hair_colors, pant_shoe_map = load_roster()

    if args.all:
        ids = [p["id"] for p in roster]
    elif args.ids:
        ids = [int(x.strip()) for x in args.ids.split(",") if x.strip()]
    else:
        ids = [0, 1, 2, 4, 5, 6]

    themes = [t.strip() for t in args.themes.split(",") if t.strip() in ("light", "dark")]
    out_office = Path(args.out_office)
    out_faces = Path(args.out_faces)
    for th in themes:
        (out_office / th / "people-3d").mkdir(parents=True, exist_ok=True)
    if not args.skip_faces:
        out_faces.mkdir(parents=True, exist_ok=True)

    # 清空默认场景
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_render_engine(samples=args.samples)

    total = 0
    if not args.only_faces:
        setup_camera(mode="sprite")
        for theme in themes:
            setup_lighting(theme)
            for pid in ids:
                person = roster[pid]
                for pose in POSES:
                    build_character(person, skin_tones, hair_colors, pant_shoe_map, pose, theme)
                    out_path = out_office / theme / "people-3d" / f"{pid}-{pose}.png"
                    bpy.context.scene.render.filepath = str(out_path)
                    bpy.ops.render.render(write_still=True)
                    total += 1
                print(f"[{theme}] 完成 {pid:02d} {person['name']} (6 姿势) 累计={total} 耗时={time.time()-t0:.1f}s", flush=True)

    if not args.skip_faces:
        setup_lighting("light")
        face_jobs = []
        for pid in ids:
            person = roster[pid]
            is_bun = person["hair"] == "half_bun"
            face_cz = 5.34 if is_bun else 5.10
            ortho_face = 4.62 if is_bun else 4.38
            setup_camera(mode="face", face_center_z=face_cz, ortho_scale_face=ortho_face)
            # 纯透明渲染 3D 人物特写（彻底移除易过曝的 3D 背景卡片网格！）
            build_character(person, skin_tones, hair_colors, pant_shoe_map, "stand", "light")
            out_path = out_faces / f"{pid}.png"
            bpy.context.scene.render.filepath = str(out_path)
            bpy.ops.render.render(write_still=True)
            face_jobs.append({"path": str(out_path), "bg": person["faceBg"]})
            total += 1
        # 用系统 python3/Pillow 4× 超采样合成 100% 精准均匀莫兰迪圆角卡片（r=26/128，四角透明）
        comp_code = r'''
import json, sys
from PIL import Image, ImageDraw
jobs = json.loads(sys.argv[1])
sz = 128
scale = 4
mask_hi = Image.new("L", (sz * scale, sz * scale), 0)
ImageDraw.Draw(mask_hi).rounded_rectangle(
    [0, 0, sz * scale - 1, sz * scale - 1],
    radius=26 * scale,
    fill=255,
)
mask = mask_hi.resize((sz, sz), Image.LANCZOS)
for j in jobs:
    h = j["bg"].lstrip("#")
    rgb = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
    bg = Image.new("RGBA", (sz, sz), rgb)
    fg = Image.open(j["path"]).convert("RGBA")
    if fg.size != (sz, sz):
        fg = fg.resize((sz, sz), Image.LANCZOS)
    comp = Image.alpha_composite(bg, fg)
    comp.putalpha(mask)
    comp.save(j["path"], "PNG")
'''
        subprocess.run(["python3", "-c", comp_code, json.dumps(face_jobs)], check=True)
        print(f"[faces] 完成 {len(ids)} 张纯平莫兰迪圆角 3D 头像 累计={total} 耗时={time.time()-t0:.1f}s", flush=True)

    dt = time.time() - t0
    print(f"ALL_DONE count={total} elapsed={dt:.2f}s avg={dt/max(1,total):.3f}s/img", flush=True)


if __name__ == "__main__":
    main()
