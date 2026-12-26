// 24 位 V2 3D 盲盒角色真实肤色与上衣袖口配色表。
// 数据提取自 tools/bake/cast_v2.json（outfit.palette[0]）与 tools/bake/roster.mjs（SKIN_TONES）。

export const CAST_HAND_COLORS = [
  /* 00 林晓 */ { skin: "#FCE3D2", skinShade: "#E8C6B3", sleeve: "#EFE4D4", sleeveShade: "#BFB6AA" },
  /* 01 陈默 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#6F8DA6", sleeveShade: "#597185" },
  /* 02 苏晴 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#8AA168", sleeveShade: "#6E8153" },
  /* 03 周扬 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#35554A", sleeveShade: "#2A443B" },
  /* 04 唐糖 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#2E5380", sleeveShade: "#254266" },
  /* 05 吴越 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#2C2E33", sleeveShade: "#232529" },
  /* 06 许诺 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#C9AEB2", sleeveShade: "#A18B8E" },
  /* 07 陆离 */ { skin: "#FCE3D2", skinShade: "#E8C6B3", sleeve: "#DFB14B", sleeveShade: "#B28E3C" },
  /* 08 沈知 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#A79AB8", sleeveShade: "#867B93" },
  /* 09 赵磊 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#C57845", sleeveShade: "#9E6037" },
  /* 10 姜楠 */ { skin: "#FCE3D2", skinShade: "#E8C6B3", sleeve: "#F2EEE6", sleeveShade: "#C2BEB8" },
  /* 11 顾言 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#BE9B74", sleeveShade: "#987C5D" },
  /* 12 温然 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#E1D5C1", sleeveShade: "#B4AA9A" },
  /* 13 梁川 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#A84C42", sleeveShade: "#863D35" },
  /* 14 夏萤 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#7CA2B0", sleeveShade: "#63828D" },
  /* 15 何山 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#5F6E51", sleeveShade: "#4C5841" },
  /* 16 白露 */ { skin: "#FCE3D2", skinShade: "#E8C6B3", sleeve: "#99B6C4", sleeveShade: "#7A929D" },
  /* 17 宋涛 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#E6DAC8", sleeveShade: "#B8AEA0" },
  /* 18 孟瑶 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#788799", sleeveShade: "#606C7A" },
  /* 19 程曦 */ { skin: "#F7D7BC", skinShade: "#E2BFA1", sleeve: "#E5B84B", sleeveShade: "#B7933C" },
  /* 20 冯笛 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#27282D", sleeveShade: "#1F2024" },
  /* 21 魏薇 */ { skin: "#FCE3D2", skinShade: "#E8C6B3", sleeve: "#8FA69A", sleeveShade: "#72857B" },
  /* 22 尤佳 */ { skin: "#EFC8A4", skinShade: "#D7AF8B", sleeve: "#E2938A", sleeveShade: "#B5766E" },
  /* 23 董岚 */ { skin: "#DFB288", skinShade: "#C5966E", sleeve: "#D2B89B", sleeveShade: "#A8937C" },
];

function nightTint(hex) {
  const clean = String(hex ?? "#F7D7BC").replace("#", "");
  if (clean.length < 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * 0.78)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * 0.79)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * 0.84 + 6)));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("")}`;
}

/** 按角色 look 索引与主题（"light" | "dark"）返回手部肤色与上衣袖口配色。 */
export function handColors(look = 0, tone = "light") {
  const len = CAST_HAND_COLORS.length;
  const idx = ((Math.trunc(Number(look) || 0) % len) + len) % len;
  const base = CAST_HAND_COLORS[idx] ?? CAST_HAND_COLORS[0];
  if (tone !== "dark") return base;
  return {
    skin: nightTint(base.skin),
    skinShade: nightTint(base.skinShade),
    sleeve: nightTint(base.sleeve),
    sleeveShade: nightTint(base.sleeveShade),
  };
}
