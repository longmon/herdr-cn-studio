// tools/bake/bake-room.mjs — 方案 B · 动静分离现代研发空间（单一数据源烘焙器）
// 同步生成：
//   - mods/studio-office/scene-data.js
//   - mods/studio-office/art/light/room.svg
//   - mods/studio-office/art/dark/room.svg
// Run with: bun tools/bake/bake-room.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

// --- 核心投影与画布契约（与原有道具和人物 SVG 100% 对齐） ---
const T = 40;
const H = 2.2; // 墙高 2.2 格 = 88px
const BAY_W = 21.5; // 860px
const BAY_D = 9.4;  // 376px
const FLOOR_W = BAY_W * T; // 860
const FLOOR_D = BAY_D * T; // 376
const WALL_H = H * T;      // 88
const IW = 2.8;
const ID = 1;

const PROJ = {
  azimuth: 20,
  cx: 46.033998,
  cy: 9.673791,
  ix: -16.755005,
  iy: 26.578521,
  dc: 0.48369,
  di: 1.328926,
};

const CX = PROJ.cx / T; // 1.15085
const CY = PROJ.cy / T; // 0.241845
const IX = PROJ.ix / T; // -0.418875
const IY = PROJ.iy / T; // 0.664463

// [x0, y0, x1, y1] 世界边界（与原版保持完全一致）
const ROOM_BOUNDS = [-181, -102, 1010, 496];
const VIEW_BOUNDS = [-167, -96, 996, 470];
const VB_X = ROOM_BOUNDS[0];
const VB_Y = ROOM_BOUNDS[1];
const VB_W = ROOM_BOUNDS[2] - ROOM_BOUNDS[0]; // 1191
const VB_H = ROOM_BOUNDS[3] - ROOM_BOUNDS[1]; // 598
const OUT_W = 1787; // Math.round(1191 * 1.5)
const OUT_H = 897;  // Math.round(598 * 1.5)

const f = (n) => Number(n.toFixed(2));
const depth = (c, i) => Number((c * PROJ.dc + i * PROJ.di).toFixed(3));
const rawPt = (c, i, z = 0) => [c * PROJ.cx + i * PROJ.ix, c * PROJ.cy + i * PROJ.iy - z * T];
const floorPt = (x, y) => [x * CX + y * IX, x * CY + y * IY];

// --- 固定精灵与人物契约 ---
const PEOPLE_BOX = [-27, -76, 30, 16];
const HEAD_METRICS = { stand: 53, seat: 37, top: 67 };
const BODY_BOXES = {
  sit: [[-17, -74, 20, -44], [-15, -44, 15, -24], [-11, -24, 11, -15]],
  back: [[-17, -74, 20, -44], [-15, -44, 15, -24], [-13, -24, 13, -15]],
  wave: [[-17, -74, 21, -44], [-16, -44, 18, -24], [-16, -24, 11, 1]],
  cheer: [[-17, -74, 22, -44], [-18, -44, 18, -24], [-18, -24, 11, 1]],
  stand: [[-17, -74, 20, -44], [-16, -44, 16, -24], [-16, -24, 16, 1]],
  cup: [[-15, -58, 19, -44], [-17, -44, 20, -24], [-15, -24, 16, 12]],
};
const POSES = ["sit", "back", "wave", "cheer", "stand", "cup"];
const SPRITES = {
  "island-0": [-25, -59, 137, 60],
  "island-1": [-25, -59, 137, 60],
  "island-2": [-25, -59, 137, 60],
  "island-3": [-25, -59, 137, 60],
  "island-4": [-25, -59, 137, 60],
  "island-5": [-25, -59, 137, 60],
  "island-idle": [-25, -59, 137, 60],
  "screen-on": [-36, -45, 14, -4],
  "chair-far": [-24, -56, 24, 16],
  "chair-seat": [-24, -36, 24, 16],
  "chair-back-near": [-24, -44, 16, 0],
  "plant-white": [-66, -100, 66, 12],
  "plant-terra": [-62, -94, 62, 12],
  "plant-coral": [-62, -94, 62, 12],
  lamp: [-50, -124, 50, 12],
  sofa: [-24, -43, 160, 64],
  "coffee-table": [-34, -52, 34, 22],
  "help-desk": [-21, -70, 128, 52],
  "bar-table": [-35, -74, 35, 22],
  cabinet: [-34, -67, 37, 53],
  planter: [-48, -49, 31, 71],
  "snack-shelf": [-14, -72, 80, 33],
  "drink-tap": [-16, -55, 39, 28],
  "standing-desk": [-17, -57, 66, 36],
  bike: [-14, -47, 82, 31],
  skateboard: [-10, -13, 43, 20],
  parcels: [-18, -36, 48, 33],
  "ping-pong": [-32, -46, 127, 71],
  "beanbag-yellow": [-29, -39, 29, 19],
  "beanbag-blue": [-29, -39, 29, 19],
  "beanbag-yellow-front": [-10, -18, 44, 22],
  "beanbag-blue-front": [-10, -18, 44, 22],
  pendant: [-22, -102, 19, -48],
  "plant-snake": [-18, -71, 18, 12],
};
const FX = {
  "bubble-needs": [-12, -20, 13, 2],
  "bubble-ask": [-12, -20, 13, 2],
  "bubble-done": [-12, -20, 13, 2],
  "say-needs": [-9, -10, 9, 10],
  "say-ask": [-9, -10, 9, 10],
  "say-done": [-9, -10, 9, 10],
  "say-tail": [-6, -7, 7, 2],
  halo: [-49, -29, 49, 29],
  ring: [-28, -15, 28, 15],
  shadow: [-35, -12, 18, 36],
};

// =========================================================================
// 方案 B · 动静分离现代研发空间 单一数据源 LAYOUT_SPEC
// =========================================================================
// 左半区 (c=0.45..11.25)：集中式现代研发工区（6 岛 24 工位，中间列微错位节拍）
// 后墙中央 C 位 (c=11.7..14.3)：协作「答疑台」枢纽（5 个站位，天然避开顶栏）
// 右半区 (c=14.8..21.2)：通透咖啡吧 + 现代休闲角（4 stand + 5 seats）
const ISLANDS = [
  { c: 1.0, i: 2.55, color: 0 },
  { c: 4.5, i: 2.30, color: 1 },
  { c: 8.0, i: 2.55, color: 2 },
  { c: 1.0, i: 6.20, color: 3 },
  { c: 4.5, i: 5.95, color: 4 },
  { c: 8.0, i: 6.20, color: 5 },
];

// 自动由 ISLANDS 推导全部 24 工位，严守精确相对偏移 (+0.7/+2.1, -0.42/+1.42)
const DESKS = ISLANDS.flatMap((is, island) => [
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 0.7 },
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 0.7 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 2.1 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 2.1 },
]);

// 中央答疑枢纽（C 位靠后墙实体微水泥木格栅墙面）
const HELP_DESK = { c: 11.7, i: 0.35 };
const HELP_SIGN = { c: 14.55, i: 0.72, z: 2.05, z0: 1.05 };
const HELP_SPOTS = [
  { c: 11.65, i: 2.15 },
  { c: 12.45, i: 2.50 },
  { c: 13.25, i: 2.85 },
  { c: 14.05, i: 3.15 },
  { c: 14.85, i: 2.75 },
];

// 右侧茶水咖啡吧与休闲区
const SOFA = { c: 15.1, i: 5.95 };
const SOFA_KEY = Number((depth(SOFA.c, SOFA.i) + 1.429).toFixed(3));
const BAG_Y = { c: 15.25, i: 7.88 };
const BAG_Y_KEY = depth(BAG_Y.c, BAG_Y.i);
const BAG_B = { c: 18.65, i: 7.82 };
const BAG_B_KEY = depth(BAG_B.c, BAG_B.i);
const LAMP = { c: 19.85, i: 6.20 };
const PENDANTS = [
  { c: 11.15, i: 0.20 },
  { c: 16.55, i: 0.20 },
];

const LOUNGE_SIGN = { c: 19.35, i: 0.90, z: 2.05, z0: 1.05 };
const LOUNGE_STAND = [
  { c: 15.95, i: 3.45 },
  { c: 16.85, i: 3.75 },
  { c: 17.85, i: 3.75 },
  { c: 18.75, i: 3.40 },
];
const LOUNGE_SEATS = [
  { c: Number((SOFA.c + 0.717).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.02).toFixed(3)) },
  { c: Number((SOFA.c + 1.650).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.03).toFixed(3)) },
  { c: Number((SOFA.c + 2.583).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.04).toFixed(3)) },
  { c: BAG_Y.c, i: BAG_Y.i, z: 0.34, key: Number((BAG_Y_KEY + 0.02).toFixed(3)) },
  { c: BAG_B.c, i: BAG_B.i, z: 0.34, key: Number((BAG_B_KEY + 0.02).toFixed(3)) },
];

// 家具清单（所有 key 严格由锚点 + 中心深度修正得出，并记录投影参数）
// shadow: { kind: "box", w, d, h, cOff?, iOff? } | { kind: "cyl", r, h }
const DECOR_ITEMS = [
  // 左半区研发工区周边
  { s: "plant-white", c: 0.52, i: 0.68, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "bike", c: 1.9, i: 0.12, z: 0, keyOff: 0.587, shadow: { kind: "box", w: 1.6, d: 0.45, h: 0.90 } },
  { s: "plant-coral", c: 5.0, i: 0.42, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.02 } },
  { s: "standing-desk", c: 6.6, i: 0.35, z: 0, keyOff: 0.746, shadow: { kind: "box", w: 1.3, d: 0.65, h: 1.18 } },
  { s: "plant-white", c: 9.8, i: 0.42, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "cabinet", c: 0.06, i: 3.7, z: 0, keyOff: 1.146, shadow: { kind: "box", w: 0.62, d: 1.60, h: 0.98 } },
  { s: "plant-snake", c: 0.55, i: 8.35, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },

  // 中央枢纽：协作答疑台 & 动静分隔绿植槽 & 平衡车
  { s: "help-desk", c: HELP_DESK.c, i: HELP_DESK.i, z: 0, keyOff: 1.127, shadow: { kind: "box", w: 2.6, d: 0.75, h: 1.16 } },
  { s: "planter", c: 11.75, i: 4.95, z: 0, keyOff: 1.564, shadow: { kind: "box", w: 0.42, d: 2.15, h: 0.62 } },
  { s: "skateboard", c: 12.95, i: 8.35, z: 0, keyOff: 0.360, shadow: { kind: "box", w: 0.80, d: 0.30, h: 0.14 } },

  // 右半区咖啡茶水吧（后墙 + 吧台 + 快递角）
  { s: "snack-shelf", c: 15.4, i: 0.08, z: 0, keyOff: 0.686, shadow: { kind: "box", w: 1.60, d: 0.55, h: 1.38 } },
  { s: "drink-tap", c: 17.7, i: 0.12, z: 0, keyOff: 0.535, shadow: { kind: "box", w: 0.70, d: 0.55, h: 1.22 } },
  { s: "plant-terra", c: 20.68, i: 0.58, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.00 } },
  { s: "parcels", c: 20.15, i: 1.72, z: 0, keyOff: 0.683, shadow: { kind: "box", w: 0.90, d: 0.68, h: 0.82 } },
  { s: "plant-snake", c: 20.85, i: 3.15, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },
  { s: "bar-table", c: 17.45, i: 2.15, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 1.08 } },

  // 右下现代休闲区（大圆地毯上）
  { s: "plant-white", c: 20.65, i: 5.05, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "sofa", c: SOFA.c, i: SOFA.i, z: 0, keyOff: 1.429, shadow: { kind: "box", w: 3.30, d: 0.95, h: 0.90 } },
  { s: "coffee-table", c: 16.90, i: 7.72, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.45 } },
  { s: "lamp", c: LAMP.c, i: LAMP.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.22, h: 0.82 } },
  { s: "beanbag-yellow", c: BAG_Y.c, i: BAG_Y.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-yellow-front", c: Number((BAG_Y.c - 0.42).toFixed(2)), i: Number((BAG_Y.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_Y_KEY + 0.359).toFixed(3)) },
  { s: "beanbag-blue", c: BAG_B.c, i: BAG_B.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-blue-front", c: Number((BAG_B.c - 0.42).toFixed(2)), i: Number((BAG_B.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_B_KEY + 0.359).toFixed(3)) },

  // 吊灯（悬空，无地面投影）
  ...PENDANTS.map((p) => ({ s: "pendant", c: p.c, i: p.i, z: 0, keyOff: 0 })),
];

const DECOR = DECOR_ITEMS.map(({ s, c, i, z, keyOff, keyVal }) => ({
  s,
  c,
  i,
  z,
  key: keyVal !== undefined ? keyVal : Number((depth(c, i) + (keyOff ?? 0)).toFixed(3)),
}));

// 分区地毯定义（100% 与工区/吧台/休闲区同步）
const ZONES = {
  devCarpet: { c: 0.45, i: 1.45, w: 10.75, d: 7.25 },
  barMat: { c: 15.05, i: 0.18, w: 6.08, d: 3.92 },
  loungeRug: { c: 17.15, i: 6.90, r: 2.42 },
  islandPadColors: [0, 1, 2, 2, 0, 1], // 0: 雾珊瑚 1: 雾蓝 2: 暖麦
};

// 全景落地窗定义（位于后墙左段，单位为后墙 px，x = c * 40）
// 左半段 c=0..10.6 (x=0..424) 为黑框落地全景幕墙
const WINDOWS = [
  { x: 20, w: 192, yTop: -82, h: 72, mullions: 4, railY: -34, seed: 101 },
  { x: 230, w: 178, yTop: -82, h: 72, mullions: 4, railY: -34, seed: 207 },
];

// 计算精确的 S.keep（覆盖所有工位/答疑台/休闲区人头与脚点，并保留合理边距）
function computeKeep() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (c, i, z, isSeat) => {
    const [x, y] = rawPt(c, i, z);
    const headTop = isSeat ? HEAD_METRICS.seat + 30 : HEAD_METRICS.top;
    minX = Math.min(minX, x - 26);
    maxX = Math.max(maxX, x + 28);
    minY = Math.min(minY, y - headTop - 16);
    maxY = Math.max(maxY, y + 14);
  };
  for (const d of DESKS) expand(d.c, d.i, 0, false);
  for (const sp of HELP_SPOTS) expand(sp.c, sp.i, 0, false);
  for (const sp of LOUNGE_STAND) expand(sp.c, sp.i, 0, false);
  for (const sp of LOUNGE_SEATS) expand(sp.c, sp.i, sp.z, true);
  // 同时保证答疑台与茶水间路牌不被截掉
  for (const sg of [HELP_SIGN, LOUNGE_SIGN]) {
    const [x, y] = rawPt(sg.c, sg.i, sg.z);
    minX = Math.min(minX, x - 30);
    maxX = Math.max(maxX, x + 40);
    minY = Math.min(minY, y - 22);
  }
  return [
    Math.floor(Math.max(VIEW_BOUNDS[0], minX)),
    Math.floor(Math.max(VIEW_BOUNDS[1], minY)),
    Math.ceil(Math.min(VIEW_BOUNDS[2], maxX)),
    Math.ceil(Math.min(VIEW_BOUNDS[3], maxY)),
  ];
}

const KEEP_BOUNDS = computeKeep();

// 确定性伪随机（保证每次烘焙完全可复现）
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- SVG 构建上下文（严格 GPUI 纯矢量：无 filter/mask/text/clipPath/image） ---
class RoomCtx {
  constructor(theme) {
    this.dark = theme === "dark";
    this.defs = [];
  }
  lin(x1, y1, x2, y2, stops) {
    const id = `g${this.defs.length}`;
    const body = stops
      .map(([o, h, op]) => `<stop offset="${o}" stop-color="${h}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`)
      .join("");
    this.defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}">${body}</linearGradient>`,
    );
    return `url(#${id})`;
  }
  rad(cx, cy, r, stops) {
    const id = `g${this.defs.length}`;
    const body = stops
      .map(([o, h, op]) => `<stop offset="${o}" stop-color="${h}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`)
      .join("");
    this.defs.push(
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}">${body}</radialGradient>`,
    );
    return `url(#${id})`;
  }
}

// --- 地面投影几何（严格沿阳光斜向量 Δc = -Δi / 12，并裁切至地板边界） ---
const SUN_DC_PER_DI = -1 / 12;
const SHADOW_DI_PER_H = 0.80;

function clipShadowPt(c, i) {
  return [
    Math.max(0, Math.min(BAY_W, c)),
    Math.max(0, Math.min(BAY_D, i)),
  ];
}

function boxShadowPoly(c, i, w, d, h) {
  const di = h * SHADOW_DI_PER_H;
  const dc = di * SUN_DC_PER_DI;
  const pts = [
    [c + w, i],
    [c + w, i + d],
    [c + w + dc, i + d + di],
    [c + dc, i + d + di],
    [c + dc, i + di],
    [c, i],
  ].map(([pc, pi]) => {
    const [cc, ii] = clipShadowPt(pc, pi);
    return `${f(cc * T)},${f(ii * T)}`;
  });
  return pts.join(" ");
}

function cylShadowPoly(c, i, r, h) {
  const di = h * SHADOW_DI_PER_H;
  const dc = di * SUN_DC_PER_DI;
  const pts = [];
  const N = 10;
  // 从远端半弧到近端半弧形成顺滑胶囊投影
  for (let k = 0; k <= N; k++) {
    const a = -Math.PI + (Math.PI * k) / N;
    pts.push(clipShadowPt(c + Math.cos(a) * r, i + Math.sin(a) * r));
  }
  for (let k = 0; k <= N; k++) {
    const a = (Math.PI * k) / N;
    pts.push(clipShadowPt(c + dc + Math.cos(a) * r, i + di + Math.sin(a) * r));
  }
  return pts.map(([pc, pi]) => `${f(pc * T)},${f(pi * T)}`).join(" ");
}

function renderRoom(theme) {
  const ctx = new RoomCtx(theme);
  const D = ctx.dark;
  const parts = [];

  // 配色板：Light 纯净建筑白 (#F7F8FA) + 中性浅白橡木 + 雾灰蓝软装；Dark 深曜石蓝灰 (#141924~#1E2636) + 柔和暖灯冷暖对比
  const shadowInk = D ? "#070A10" : "#3E4A5C";
  const castShadowFill = D ? "#090D14" : "#4F5A6A";

  // 1. 房间外框柔和三层投影与楼板双侧厚度
  const p00 = floorPt(0, 0);
  const p10 = floorPt(FLOOR_W, 0);
  const p11 = floorPt(FLOOR_W, FLOOR_D);
  const p01 = floorPt(0, FLOOR_D);
  const polyPts = (arr) => arr.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
  const slabDrop = 8;

  for (const [dy, sw] of [[23, 26], [18, 16], [13, 6]]) {
    const sPts = [
      [p00[0] - 2, p00[1] + dy],
      [p10[0] - 2, p10[1] + dy],
      [p11[0] - 2, p11[1] + dy],
      [p01[0] - 2, p01[1] + dy],
    ];
    parts.push(`<polygon points="${polyPts(sPts)}" stroke="${shadowInk}" stroke-width="${sw}" stroke-linejoin="round" fill="${shadowInk}" opacity="${D ? "0.28" : "0.05"}"/>`);
  }

  // 楼板前沿与右侧厚度
  const gSlabFront = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#1A2130"], ["1", "#131823"]] : [["0", "#C5CAD3"], ["1", "#AAB2BE"]]);
  const gSlabSide = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#151B27"], ["1", "#10141E"]] : [["0", "#B5BCC7"], ["1", "#99A2B0"]]);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(p01[0])} ${f(p01[1])})"><rect x="0" y="0" width="${FLOOR_W}" height="${slabDrop}" fill="${gSlabFront}"/></g>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(p11[0])} ${f(p11[1])})"><rect x="0" y="0" width="${FLOOR_D}" height="${slabDrop}" fill="${gSlabSide}"/></g>`);

  // 2. 中性浅白橡木 / 深曜石橡木拼接木地板底面
  const gFloor = ctx.lin(
    593.84, 0, -94.5, 457.82,
    D ? [["0", "#202838"], ["0.55", "#1A212E"], ["1", "#151B26"]] : [["0", "#EFECE8"], ["0.55", "#E8E4DF"], ["1", "#DFDBD5"]],
  );
  parts.push(`<polygon points="${polyPts([p00, p10, p11, p01])}" fill="${gFloor}"/>`);

  // 地板局部空间（在 floorMat 坐标系内 0..860 × 0..376）
  const floorInner = [];

  // 2.1 错缝浅白橡木 / 深曜石木板拼接纹理（沿 x 轴长条铺设，低对比不抢人物）
  const plankH = 23.5; // 376 / 16 = 23.5 exact!
  const plankColorsLight = ["#E5E0DA", "#F3F1EE", "#DDD8D2", "#EBE8E4"];
  const plankColorsDark = ["#181F2D", "#242D3E", "#161C28", "#1D2535"];
  const randWood = mulberry32(202605);
  let woodSeamD = "";
  for (let row = 0; row < 16; row++) {
    const y = row * plankH;
    let x = -(row % 3) * 48 - (row % 2) * 26;
    while (x < FLOOR_W) {
      const len = 104 + Math.round(randWood() * 58);
      const sx = Math.max(0, x);
      const ex = Math.min(FLOOR_W, x + len);
      if (ex - sx > 1) {
        const pal = D ? plankColorsDark : plankColorsLight;
        const fill = pal[Math.floor(randWood() * pal.length)];
        const op = (0.16 + randWood() * 0.14).toFixed(2);
        floorInner.push(`<rect x="${f(sx)}" y="${f(y)}" width="${f(ex - sx)}" height="${f(plankH)}" fill="${fill}" opacity="${op}"/>`);
        // 极其克制的木纹细丝
        if (ex - sx > 44) {
          const gy = f(y + 6 + randWood() * 11);
          const gl = f(Math.min(ex - sx - 16, 28 + randWood() * 34));
          const gx = f(sx + 8 + randWood() * (ex - sx - gl - 12));
          floorInner.push(`<line x1="${gx}" y1="${gy}" x2="${f(Number(gx) + Number(gl))}" y2="${gy}" stroke="${D ? "#0F141E" : "#C8C2BA"}" stroke-width="0.6" stroke-opacity="${D ? "0.28" : "0.18"}"/>`);
        }
        if (ex < FLOOR_W - 0.5) {
          woodSeamD += `M${f(ex)} ${f(y)}V${f(y + plankH)}`;
        }
      }
      x += len;
    }
    if (row > 0) woodSeamD += `M0 ${f(y)}H${FLOOR_W}`;
  }
  floorInner.push(`<path d="${woodSeamD}" fill="none" stroke="${D ? "#0D111A" : "#C7C1B8"}" stroke-width="0.65" stroke-opacity="${D ? "0.45" : "0.30"}"/>`);

  // 2.2 极淡的全局环境肌理晕染（增加空间呼吸感）
  const randDust = mulberry32(8841);
  for (let k = 0; k < 14; k++) {
    const cx = f(randDust() * FLOOR_W);
    const cy = f(randDust() * FLOOR_D);
    const rx = f(48 + randDust() * 64);
    const ry = f(26 + randDust() * 32);
    const lightCol = k % 2 === 0 ? "#FFFFFF" : "#C6CDD6";
    const darkCol = k % 2 === 0 ? "#2E3B52" : "#0F131C";
    floorInner.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${D ? darkCol : lightCol}" opacity="${(0.03 + randDust() * 0.03).toFixed(2)}"/>`);
  }

  // 3. 分区地毯 / 地垫层（100% 由 ZONES / ISLANDS 生成）
  const dc = ZONES.devCarpet;
  const dcx = dc.c * T, dcy = dc.i * T, dcw = dc.w * T, dch = dc.d * T;
  // 左半区现代冷灰/雾蓝编织大地毯
  floorInner.push(`<rect x="${f(dcx + 1.8)}" y="${f(dcy + 2.6)}" width="${f(dcw)}" height="${f(dch)}" rx="10" fill="${shadowInk}" opacity="${D ? "0.36" : "0.11"}"/>`);
  floorInner.push(`<rect x="${f(dcx)}" y="${f(dcy)}" width="${f(dcw)}" height="${f(dch)}" rx="10" fill="${D ? "#1B2436" : "#D8E0EA"}"/>`);
  // 极简织物双线内边 + 淡淡中线纹理
  floorInner.push(`<rect x="${f(dcx + 6)}" y="${f(dcy + 6)}" width="${f(dcw - 12)}" height="${f(dch - 12)}" rx="7" fill="none" stroke="${D ? "#2C3952" : "#BAC6D6"}" stroke-width="1.2"/>`);
  floorInner.push(`<line x1="${f(dcx + 12)}" y1="${f(dcy + dch * 0.5)}" x2="${f(dcx + dcw - 12)}" y2="${f(dcy + dch * 0.5)}" stroke="${D ? "#253147" : "#C6D1DE"}" stroke-width="0.9" stroke-opacity="0.7" stroke-dasharray="6 5"/>`);

  // 6 张工位岛微色差子垫（与岛屏风三色低调呼应）
  const padPalLight = [
    { fill: "#E6D6D3", rim: "#D2B0AA" }, // 雾珊瑚
    { fill: "#CED8EA", rim: "#A3B7D9" }, // 雾蓝
    { fill: "#E4E0D8", rim: "#CCC4B6" }, // 暖燕麦中性
  ];
  const padPalDark = [
    { fill: "#272530", rim: "#463942" },
    { fill: "#1E2940", rim: "#32476D" },
    { fill: "#262831", rim: "#42403C" },
  ];
  ISLANDS.forEach((is, idx) => {
    const px = (is.c - 0.14) * T;
    const py = (is.i - 0.52) * T;
    const pw = 3.08 * T;
    const ph = 2.08 * T;
    const pal = (D ? padPalDark : padPalLight)[ZONES.islandPadColors[idx]];
    floorInner.push(`<rect x="${f(px + 1.2)}" y="${f(py + 1.8)}" width="${f(pw)}" height="${f(ph)}" rx="7" fill="${shadowInk}" opacity="${D ? "0.28" : "0.08"}"/>`);
    floorInner.push(`<rect x="${f(px)}" y="${f(py)}" width="${f(pw)}" height="${f(ph)}" rx="7" fill="${pal.fill}" opacity="${D ? "0.92" : "0.88"}"/>`);
    floorInner.push(`<rect x="${f(px + 4)}" y="${f(py + 4)}" width="${f(pw - 8)}" height="${f(ph - 8)}" rx="4.5" fill="none" stroke="${pal.rim}" stroke-width="1" stroke-opacity="0.85"/>`);
  });

  // 右上咖啡吧清透浅灰水磨石区地垫
  const bm = ZONES.barMat;
  const bmx = bm.c * T, bmy = bm.i * T, bmw = bm.w * T, bmh = bm.d * T;
  floorInner.push(`<rect x="${f(bmx + 1.5)}" y="${f(bmy + 2.2)}" width="${f(bmw)}" height="${f(bmh)}" rx="8" fill="${shadowInk}" opacity="${D ? "0.34" : "0.10"}"/>`);
  floorInner.push(`<rect x="${f(bmx)}" y="${f(bmy)}" width="${f(bmw)}" height="${f(bmh)}" rx="8" fill="${D ? "#1E2433" : "#E7E9ED"}"/>`);
  floorInner.push(`<rect x="${f(bmx + 5)}" y="${f(bmy + 5)}" width="${f(bmw - 10)}" height="${f(bmh - 10)}" rx="5.5" fill="none" stroke="${D ? "#2F384D" : "#CFD4DC"}" stroke-width="1.1"/>`);
  // 极其克制的水磨石斑点（低透明）
  const randTer = mulberry32(4172);
  for (let k = 0; k < 28; k++) {
    const tx = f(bmx + 10 + randTer() * (bmw - 20));
    const ty = f(bmy + 10 + randTer() * (bmh - 20));
    const tr = f(1 + randTer() * 1.4);
    const tc = k % 3 === 0 ? (D ? "#3D4963" : "#AAB2BE") : k % 3 === 1 ? (D ? "#33504B" : "#93ADA2") : (D ? "#574D40" : "#C4B6A4");
    floorInner.push(`<circle cx="${tx}" cy="${ty}" r="${tr}" fill="${tc}" opacity="${D ? "0.36" : "0.35"}"/>`);
  }

  // 右下现代大号几何圆地毯（托住沙发、茶几、双豆袋、落地灯）
  const lr = ZONES.loungeRug;
  const lcx = lr.c * T, lcy = lr.i * T, lrr = lr.r * T;
  floorInner.push(`<circle cx="${f(lcx + 1.8)}" cy="${f(lcy + 2.8)}" r="${f(lrr)}" fill="${shadowInk}" opacity="${D ? "0.38" : "0.11"}"/>`);
  floorInner.push(`<circle cx="${f(lcx)}" cy="${f(lcy)}" r="${f(lrr)}" fill="${D ? "#232B3C" : "#F2F3F5"}"/>`);
  floorInner.push(`<circle cx="${f(lcx)}" cy="${f(lcy)}" r="${f(lrr * 0.90)}" fill="none" stroke="${D ? "#6F5841" : "#C8A889"}" stroke-width="3.6" stroke-opacity="${D ? "0.78" : "0.86"}"/>`);
  floorInner.push(`<circle cx="${f(lcx)}" cy="${f(lcy)}" r="${f(lrr * 0.72)}" fill="none" stroke="${D ? "#38554E" : "#8CA69C"}" stroke-width="2" stroke-opacity="${D ? "0.78" : "0.82"}"/>`);
  floorInner.push(`<circle cx="${f(lcx)}" cy="${f(lcy)}" r="${f(lrr * 0.44)}" fill="${D ? "#283144" : "#E9EBEF"}" opacity="0.65"/>`);

  // 4. 窗光斜射到左半区地板（精准对齐 WINDOWS 的 x 与 w）
  const sunCol = D ? "#6BA8FF" : "#F4F9FF";
  const sunGlowOp = D ? 0.08 : 0.22;
  const sunPaneOp = D ? 0.14 : 0.34;
  for (const win of WINDOWS) {
    const x0 = win.x;
    const x1 = win.x + win.w;
    const y0 = 26;
    const y1 = 148;
    const dx = (y1 - y0) * SUN_DC_PER_DI;
    const gPts = `${f(x0)},${f(y0)} ${f(x1)},${f(y0)} ${f(x1 + dx)},${f(y1)} ${f(x0 + dx)},${f(y1)}`;
    floorInner.push(`<polygon points="${gPts}" fill="${sunCol}" opacity="${sunGlowOp}"/>`);
    const paneW = win.w / win.mullions;
    for (let m = 0; m < win.mullions; m++) {
      const px0 = x0 + m * paneW + 3;
      const px1 = x0 + (m + 1) * paneW - 3;
      // 分为两段（对应中横挺）
      const ym = y0 + (y1 - y0) * 0.56;
      const dxTop = (ym - y0 - 2) * SUN_DC_PER_DI;
      floorInner.push(`<polygon points="${f(px0)},${f(y0 + 3)} ${f(px1)},${f(y0 + 3)} ${f(px1 + dxTop)},${f(ym - 2)} ${f(px0 + dxTop)},${f(ym - 2)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
      const dxBot0 = (ym + 3 - y0) * SUN_DC_PER_DI;
      const dxBot1 = (y1 - 3 - y0) * SUN_DC_PER_DI;
      floorInner.push(`<polygon points="${f(px0 + dxBot0)},${f(ym + 3)} ${f(px1 + dxBot0)},${f(ym + 3)} ${f(px1 + dxBot1)},${f(y1 - 3)} ${f(px0 + dxBot1)},${f(y1 - 3)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
    }
  }

  // 5. 静态家具地面投影（100% 由 ISLANDS / DESKS / DECOR_ITEMS 实时计算，零残影！）
  const shadows = [];
  for (const is of ISLANDS) {
    shadows.push(`<polygon points="${boxShadowPoly(is.c, is.i, IW, ID, 1.09)}" fill="${castShadowFill}"/>`);
  }
  for (const d of DESKS) {
    shadows.push(`<polygon points="${cylShadowPoly(d.c, d.i, 0.34, 1.00)}" fill="${castShadowFill}"/>`);
  }
  for (const item of DECOR_ITEMS) {
    if (!item.shadow) continue;
    const sh = item.shadow;
    if (sh.kind === "box") {
      shadows.push(`<polygon points="${boxShadowPoly(item.c, item.i, sh.w, sh.d, sh.h)}" fill="${castShadowFill}"/>`);
    } else if (sh.kind === "cyl") {
      shadows.push(`<polygon points="${cylShadowPoly(item.c, item.i, sh.r, sh.h)}" fill="${castShadowFill}"/>`);
    }
  }
  floorInner.push(`<g opacity="${D ? "0.46" : "0.20"}">${shadows.join("")}</g>`);

  // 6. 室内灯具暖光地面光池（精准绑定 LAMP 与 PENDANTS，暗色模式形成冷暖高级对比）
  const gLampPool = ctx.rad(LAMP.c * T, LAMP.i * T, D ? 132 : 92, [
    ["0", "#FFE196", D ? 0.56 : 0.22],
    ["0.45", "#FFD272", D ? 0.24 : 0.10],
    ["1", "#FFD272", 0],
  ]);
  floorInner.push(`<rect x="0" y="0" width="${FLOOR_W}" height="${FLOOR_D}" fill="${gLampPool}"/>`);

  PENDANTS.forEach((p) => {
    const gPen = ctx.rad(p.c * T, (p.i + 0.5) * T, D ? 74 : 48, [
      ["0", "#FFE4A3", D ? 0.36 : 0.14],
      ["0.5", "#FFD77D", D ? 0.14 : 0.06],
      ["1", "#FFD77D", 0],
    ]);
    floorInner.push(`<rect x="0" y="0" width="${FLOOR_W}" height="${FLOOR_D}" fill="${gPen}"/>`);
  });

  // 暗色模式补充后墙数据大屏冰青微光反射（呼应 accent #38BDF8）
  if (D) {
    const gDashGlow = ctx.rad(520, 12, 58, [
      ["0", "#38BDF8", 0.18],
      ["0.5", "#22D3EE", 0.07],
      ["1", "#22D3EE", 0],
    ]);
    floorInner.push(`<rect x="0" y="0" width="${FLOOR_W}" height="${FLOOR_D}" fill="${gDashGlow}"/>`);
  }

  parts.push(`<g transform="matrix(${CX} ${CY} ${IX} ${IY} 0 0)">${floorInner.join("")}</g>`);
  // 地板前沿高光线
  parts.push(`<polyline points="${polyPts([p11, p01])}" fill="none" stroke="${D ? "#4B5B7A" : "#FFFFFF"}" stroke-opacity="${D ? "0.38" : "0.65"}" stroke-width="1"/>`);

  // =====================================================================
  // 7. 左墙（c = 0，纯净建筑白 / 深曜石微水泥 + 吸音毛毡板 + 极简装饰画 + 圆挂钟）
  // =====================================================================
  const leftWall = [];
  const gLeftWall = ctx.lin(0, 0, FLOOR_D, 0, D ? [["0", "#1C2332"], ["0.3", "#21293B"], ["1", "#171D2A"]] : [["0", "#ECEEF2"], ["0.3", "#F2F4F7"], ["1", "#E4E7ED"]]);
  leftWall.push(`<rect x="0" y="${-WALL_H}" width="${FLOOR_D}" height="${WALL_H}" fill="${gLeftWall}"/>`);

  // 左墙细腻竖向墙板分缝与灰蓝吸音毛毡条板区（精准避开 cabinet x=164..228 与拐角绿植）
  leftWall.push(`<rect x="246" y="-76" width="88" height="44" rx="2" fill="${D ? "#182030" : "#D4DCE6"}"/>`);
  leftWall.push(`<path d="M275 -76V-32M305 -76V-32M246 -54H334" fill="none" stroke="${D ? "#28344B" : "#C2CBD8"}" stroke-width="1"/>`);
  leftWall.push(`<rect x="246" y="-76" width="88" height="44" rx="2" fill="none" stroke="${D ? "#313F59" : "#E4E9F0"}" stroke-width="0.9"/>`);

  // 极简竖向墙面细缝装饰
  leftWall.push(`<path d="M150 ${-WALL_H}V0M236 ${-WALL_H}V0" fill="none" stroke="${D ? "#161C28" : "#D5DAE2"}" stroke-width="0.8"/>`);

  // 装饰画 1（极简包豪斯几何画 · 位于前侧）
  leftWall.push(`<rect x="25.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  leftWall.push(`<rect x="24" y="-72" width="26" height="34" rx="1" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  leftWall.push(`<rect x="25.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#3A455B" : "#F8F9FB"}"/>`);
  leftWall.push(`<circle cx="35.5" cy="-58.5" r="5.6" fill="${D ? "#5D82AE" : "#5D88BC"}"/>`);
  leftWall.push(`<path d="M28.5 -44 A8.5 8.5 0 0 1 45.5 -44 Z" fill="${D ? "#A67160" : "#D98A73"}"/>`);
  leftWall.push(`<rect x="28.5" y="-42.5" width="17" height="1.8" fill="${D ? "#4F7D72" : "#7BA193"}"/>`);

  // 装饰画 2（极简几何山水/建筑线条画 · 位于前段右侧）
  leftWall.push(`<rect x="65.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  leftWall.push(`<rect x="64" y="-72" width="26" height="34" rx="1" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  leftWall.push(`<rect x="65.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#3A455B" : "#F8F9FB"}"/>`);
  leftWall.push(`<circle cx="79.5" cy="-60.5" r="4.8" fill="${D ? "#B89352" : "#E5B968"}"/>`);
  leftWall.push(`<polygon points="65.8,-43.5 74.5,-54.5 83.5,-43.5" fill="${D ? "#4B7A6F" : "#78A091"}"/>`);
  leftWall.push(`<polygon points="74.2,-43.5 82.5,-52 88.2,-43.5" fill="${D ? "#3E6288" : "#648CB4"}"/>`);

  // 极简现代挂钟（无刻度细黑圈 · 位于前段右侧空白墙）
  leftWall.push(`<circle cx="122.8" cy="-58.8" r="8.2" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  leftWall.push(`<circle cx="122" cy="-60" r="8.2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  leftWall.push(`<circle cx="122" cy="-60" r="6.8" fill="${D ? "#47556F" : "#FAFBFD"}"/>`);
  leftWall.push(`<path d="M122 -64.8V-63.7M126.8 -60H125.7M122 -55.2V-56.3M117.2 -60H118.3" stroke="${D ? "#1E2638" : "#7B8596"}" stroke-width="0.7" stroke-linecap="round"/>`);
  leftWall.push(`<path d="M122 -60V-64.4M122 -60L125.4 -58.6" stroke="${D ? "#0D111A" : "#262D3B"}" stroke-width="1.05" stroke-linecap="round" fill="none"/>`);
  leftWall.push(`<circle cx="122" cy="-60" r="0.9" fill="#E06C53"/>`);

  // 踢脚线 + 阴角 AO
  const gBaseL = ctx.lin(0, -5, 0, 0, D ? [["0", "#0F131B"], ["1", "#0A0D13"]] : [["0", "#363E4D"], ["1", "#282E3A"]]);
  leftWall.push(`<rect x="0" y="-5" width="${FLOOR_D}" height="5" fill="${gBaseL}"/>`);
  leftWall.push(`<rect x="0" y="-6.2" width="${FLOOR_D}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  const gAoL = ctx.lin(FLOOR_D - 32, 0, FLOOR_D, 0, [["0", shadowInk, 0], ["1", shadowInk, D ? 0.36 : 0.10]]);
  leftWall.push(`<rect x="${FLOOR_D - 32}" y="${-WALL_H}" width="32" height="${WALL_H}" fill="${gAoL}"/>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(p01[0])} ${f(p01[1])})">${leftWall.join("")}</g>`);

  // 左墙顶盖与前沿厚度
  const tL0 = [p01[0], p01[1] - WALL_H];
  const tL1 = [p00[0], p00[1] - WALL_H];
  const capW = 8;
  const tL0o = [tL0[0] - capW * CX, tL0[1] - capW * CY];
  const tL1o = [tL1[0] - capW * CX, tL1[1] - capW * CY];
  parts.push(`<polygon points="${polyPts([tL0, tL1, tL1o, tL0o])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  const gEdgeL = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#232B3D"], ["1", "#1C2230"]] : [["0", "#E9ECF1"], ["1", "#DCE0E7"]]);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(tL0o[0])} ${f(tL0o[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeL}"/></g>`);

  // =====================================================================
  // 8. 后墙（i = 0，左段全景黑框落地幕墙 + 中右纯净微水泥 & 垂直木格栅）
  // =====================================================================
  const backWall = [];
  // 8.1 微水泥墙面基底层
  const gBackWall = ctx.lin(0, 0, FLOOR_W, 0, D ? [["0", "#1D2434"], ["0.5", "#222A3C"], ["1", "#1A202E"]] : [["0", "#F3F5F8"], ["0.5", "#F7F8FA"], ["1", "#ECEFF3"]]);
  backWall.push(`<rect x="0" y="${-WALL_H}" width="${FLOOR_W}" height="${WALL_H}" fill="${gBackWall}"/>`);

  // 微水泥克制肌理（低透明椭圆）
  const randStucco = mulberry32(3091);
  for (let k = 0; k < 20; k++) {
    const sx = f(424 + randStucco() * 430);
    const sy = f(-WALL_H + randStucco() * (WALL_H - 8));
    const rx = f(14 + randStucco() * 28);
    const ry = f(6 + randStucco() * 14);
    backWall.push(`<ellipse cx="${sx}" cy="${sy}" rx="${rx}" ry="${ry}" fill="${D ? (k % 2 ? "#2B364C" : "#131822") : (k % 2 ? "#FFFFFF" : "#DCE1E8")}" opacity="${D ? "0.14" : "0.18"}"/>`);
  }

  // 8.2 中右段材质分区：北欧冷暖浅橡木 / 烟熏胡桃垂直格栅护墙板（答疑台 C 位 & 茶水吧背后）
  const drawSlats = (xStart, xEnd, yTop, yBot) => {
    backWall.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="${yBot - yTop}" fill="${D ? "#141822" : "#CBBBA8"}"/>`);
    const pitch = 6;
    for (let x = xStart + 1; x < xEnd - 1; x += pitch) {
      backWall.push(`<rect x="${x}" y="${yTop}" width="3.6" height="${yBot - yTop}" fill="${D ? "#302B2A" : "#E1D2BE"}"/>`);
      backWall.push(`<rect x="${x + 2.8}" y="${yTop}" width="0.8" height="${yBot - yTop}" fill="${D ? "#211E1E" : "#C0AE97"}"/>`);
    }
    // 顶部与底部极细收边条
    backWall.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="1.4" fill="${D ? "#473D39" : "#EEE2D2"}" opacity="0.72"/>`);
  };
  // 分界立柱（幕墙 -> 实体微水泥区）
  backWall.push(`<rect x="418" y="${-WALL_H}" width="10" height="${WALL_H}" fill="${D ? "#1A2130" : "#E6E9EF"}"/>`);
  backWall.push(`<line x1="428" y1="${-WALL_H}" x2="428" y2="0" stroke="${D ? "#11151F" : "#CFD5DE"}" stroke-width="0.9"/>`);

  // 答疑台 C 位格栅背景墙（x=456..584）
  drawSlats(456, 584, -84, -5);
  // 茶水吧格栅背景墙（x=674..838）
  drawSlats(674, 838, -84, -5);

  // 8.3 后墙左段：两扇宽幅黑框全景落地玻璃窗（清透晴空天际线 / 深曜石夜景灯火）
  for (const win of WINDOWS) {
    const { x, w, yTop, h, mullions, railY, seed } = win;
    const yBot = yTop + h;
    // 窗外天空
    const gSky = ctx.lin(0, yTop, 0, yBot, D ? [["0", "#070C17"], ["0.55", "#0E182B"], ["1", "#15233D"]] : [["0", "#94C4EB"], ["0.6", "#CBE2F5"], ["1", "#EAF3FB"]]);
    backWall.push(`<rect x="${x - 2.5}" y="${yTop - 2.5}" width="${w + 5}" height="${h + 5}" rx="1.2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    backWall.push(`<rect x="${x}" y="${yTop}" width="${w}" height="${h}" fill="${gSky}"/>`);

    const randW = mulberry32(seed);
    if (D) {
      // 夜景星点与柔和弯月
      for (let s = 0; s < 10; s++) {
        const sx = f(x + 8 + randW() * (w - 16));
        const sy = f(yTop + 6 + randW() * 24);
        backWall.push(`<circle cx="${sx}" cy="${sy}" r="${f(0.5 + randW() * 0.7)}" fill="#E2EEFF" opacity="${(0.32 + randW() * 0.50).toFixed(2)}"/>`);
      }
      if (seed === 101) {
        backWall.push(`<circle cx="${x + 150}" cy="${yTop + 17}" r="5.5" fill="#FFF0C2" opacity="0.92"/>`);
        backWall.push(`<circle cx="${x + 152.5}" cy="${yTop + 15.8}" r="4.8" fill="#0B1222"/>`);
      }
    } else {
      // 白天蓬松白云
      const cxCloud = x + (seed === 101 ? 118 : 66);
      backWall.push(`<g fill="#FFFFFF" opacity="0.94"><ellipse cx="${cxCloud}" cy="${yTop + 15}" rx="11" ry="3.6"/><ellipse cx="${cxCloud - 4}" cy="${yTop + 12.6}" rx="5.5" ry="3.2"/><ellipse cx="${cxCloud + 5}" cy="${yTop + 13.4}" rx="4.5" ry="2.6"/></g>`);
    }

    // 远景城市天际线剪影
    let bx = x + 3;
    while (bx < x + w - 8) {
      const bw = 9 + Math.round(randW() * 14);
      const maxBh = seed === 101 ? 42 : 38;
      const bh = 16 + Math.round(randW() * (maxBh - 16));
      const drawW = Math.min(bw, x + w - 2 - bx);
      if (drawW > 5) {
        const bCol = D ? (randW() > 0.5 ? "#0D1526" : "#121E36") : (randW() > 0.5 ? "#A4C4DC" : "#BBD4E6");
        backWall.push(`<rect x="${bx}" y="${yBot - bh}" width="${drawW}" height="${bh}" rx="0.6" fill="${bCol}" opacity="${D ? "0.95" : "0.78"}"/>`);
        // 写字楼细微玻璃窗格 / 夜景温暖点点灯火
        if (D) {
          for (let wy = yBot - bh + 4; wy < yBot - 5; wy += 5) {
            for (let wx = bx + 2; wx < bx + drawW - 2; wx += 4) {
              if (randW() > 0.62) {
                const lCol = randW() > 0.25 ? "#FFE099" : "#7DD3FC";
                backWall.push(`<rect x="${wx}" y="${wy}" width="1.8" height="2" rx="0.3" fill="${lCol}" opacity="${(0.55 + randW() * 0.4).toFixed(2)}"/>`);
              }
            }
          }
        }
      }
      bx += bw + 2 + Math.round(randW() * 4);
    }

    // 窗底绿意树梢（克制清新）
    const treeC = D ? "#13262E" : "#80B68F";
    const treeC2 = D ? "#0F1F26" : "#6DA57D";
    backWall.push(`<ellipse cx="${x + 28}" cy="${yBot}" rx="22" ry="11" fill="${treeC}"/>`);
    backWall.push(`<ellipse cx="${x + 12}" cy="${yBot}" rx="14" ry="8" fill="${treeC2}"/>`);
    if (w > 180) {
      backWall.push(`<ellipse cx="${x + w - 26}" cy="${yBot}" rx="18" ry="9" fill="${treeC}"/>`);
    }

    // 玻璃斜向高光带
    backWall.push(`<polygon points="${x + 16},${yTop} ${x + 40},${yTop} ${x + 12},${yBot} ${x},${yBot} ${x},${yTop + 26}" fill="${D ? "#7DD3FC" : "#FFFFFF"}" opacity="${D ? "0.06" : "0.24"}"/>`);
    backWall.push(`<polygon points="${x + 98},${yTop} ${x + 110},${yTop} ${x + 82},${yBot} ${x + 70},${yBot}" fill="${D ? "#7DD3FC" : "#FFFFFF"}" opacity="${D ? "0.04" : "0.18"}"/>`);

    // 黑细框铝合金竖挺与中横撑
    const paneW = w / mullions;
    for (let m = 1; m < mullions; m++) {
      backWall.push(`<rect x="${f(x + m * paneW - 0.9)}" y="${yTop}" width="1.8" height="${h}" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    }
    backWall.push(`<rect x="${x}" y="${railY}" width="${w}" height="1.8" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    backWall.push(`<rect x="${x}" y="${yTop}" width="2.2" height="${h}" fill="${shadowInk}" opacity="${D ? "0.32" : "0.14"}"/>`);
    // 窗台浅色收边
    backWall.push(`<rect x="${x - 4}" y="${yBot + 2.5}" width="${w + 8}" height="2.4" rx="0.5" fill="${D ? "#333E54" : "#FAFBFD"}"/>`);
  }

  // 8.4 答疑台上方：简约现代数据监控大屏（居中嵌在木格栅墙面）
  backWall.push(`<rect x="478" y="-76" width="84" height="32" rx="2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  backWall.push(`<rect x="480.5" y="-73.5" width="79" height="27" rx="1" fill="${D ? "#0E1729" : "#182132"}"/>`);
  backWall.push(`<path d="M496.3 -73.5V-46.5M512.1 -73.5V-46.5M527.9 -73.5V-46.5M543.7 -73.5V-46.5M480.5 -64.5H559.5M480.5 -55.5H559.5" fill="none" stroke="${D ? "#1D2E4D" : "#283754"}" stroke-width="0.65"/>`);
  backWall.push(`<polyline points="485.5,-54 492,-58.5 499,-55.5 506,-62.5 513,-66" fill="none" stroke="#34D399" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
  backWall.push(`<circle cx="485.5" cy="-54" r="1.1" fill="#34D399"/><circle cx="499" cy="-55.5" r="1.1" fill="#34D399"/><circle cx="513" cy="-66" r="1.1" fill="#34D399"/>`);
  backWall.push(`<rect x="520" y="-57" width="3.2" height="6" rx="0.4" fill="#38BDF8"/>`);
  backWall.push(`<rect x="525" y="-61" width="3.2" height="10" rx="0.4" fill="#38BDF8"/>`);
  backWall.push(`<rect x="530" y="-59" width="3.2" height="8" rx="0.4" fill="#FB923C"/>`);
  backWall.push(`<rect x="535" y="-64" width="3.2" height="13" rx="0.4" fill="#38BDF8"/>`);
  backWall.push(`<rect x="540" y="-67" width="3.2" height="16" rx="0.4" fill="#34D399"/>`);
  backWall.push(`<circle cx="550" cy="-60" r="6" fill="none" stroke="#FB923C" stroke-width="2.6" stroke-dasharray="21 17" transform="rotate(-90 550 -60)"/>`);
  backWall.push(`<circle cx="550" cy="-60" r="6" fill="none" stroke="#34D399" stroke-width="2.6" stroke-dasharray="10 28" stroke-dashoffset="-21" transform="rotate(-90 550 -60)"/>`);

  // 8.5 过渡白墙：极简磁吸敏捷看板（x=594..664）
  backWall.push(`<rect x="595" y="-73.8" width="68" height="36" rx="1.4" fill="${shadowInk}" opacity="${D ? "0.32" : "0.12"}"/>`);
  backWall.push(`<rect x="594" y="-75" width="68" height="36" rx="1.4" fill="${D ? "#252F42" : "#3E4756"}"/>`);
  backWall.push(`<rect x="596" y="-73" width="64" height="32" rx="0.7" fill="${D ? "#3D4961" : "#F8F9FB"}"/>`);
  backWall.push(`<path d="M617.3 -73V-44M638.7 -73V-44" fill="none" stroke="${D ? "#2D384C" : "#D3D9E2"}" stroke-width="0.75"/>`);
  backWall.push(`<rect x="598" y="-70.8" width="17" height="3" rx="0.7" fill="${D ? "#38BDF8" : "#2563EB"}"/>`);
  backWall.push(`<rect x="619.5" y="-70.8" width="17" height="3" rx="0.7" fill="${D ? "#B89348" : "#E3BA5D"}"/>`);
  backWall.push(`<rect x="641" y="-70.8" width="17" height="3" rx="0.7" fill="${D ? "#3B9C7B" : "#10B981"}"/>`);
  // 极简便利贴（暗色专用低饱和曜石配比，零紫偏）
  const notes = [
    [599, -65, D ? "#5C89B5" : "#BFDBFE"], [608, -65, D ? "#B89F58" : "#FDE68A"], [599, -56, D ? "#B89F58" : "#FDE68A"],
    [620.5, -65, D ? "#5B9B7E" : "#A7F3D0"], [629.5, -65, D ? "#A87082" : "#FECDD3"], [620.5, -56, D ? "#5C89B5" : "#BFDBFE"],
    [642, -65, D ? "#5B9B7E" : "#A7F3D0"], [642, -56, D ? "#5B9B7E" : "#A7F3D0"],
  ];
  for (const [nx, ny, nc] of notes) {
    backWall.push(`<rect x="${nx}" y="${ny}" width="7" height="6.5" rx="0.5" fill="${nc}"/>`);
  }
  backWall.push(`<rect x="597" y="-42.5" width="62" height="1.6" rx="0.5" fill="${D ? "#1E2636" : "#5D6677"}"/>`);

  // 8.6 茶水吧背景墙：浅橡木悬浮搁板与极简咖啡罐小绿植（x=682..828）
  backWall.push(`<rect x="692" y="-58" width="128" height="3.2" rx="0.8" fill="${D ? "#3C3334" : "#CFC0AC"}"/>`);
  backWall.push(`<rect x="692" y="-54.8" width="128" height="1.2" fill="${shadowInk}" opacity="${D ? "0.35" : "0.18"}"/>`);
  // 搁板上的简约密封罐与小垂吊盆栽
  backWall.push(`<rect x="706" y="-67.5" width="7.5" height="9.5" rx="1" fill="${D ? "#455169" : "#ECEEF2"}"/>`);
  backWall.push(`<rect x="706" y="-68.8" width="7.5" height="1.6" rx="0.4" fill="${D ? "#4F423B" : "#B8A084"}"/>`);
  backWall.push(`<rect x="717" y="-65.5" width="6.5" height="7.5" rx="1" fill="${D ? "#3D635B" : "#86A69B"}"/>`);
  backWall.push(`<rect x="717" y="-66.8" width="6.5" height="1.5" rx="0.4" fill="${D ? "#4F423B" : "#B8A084"}"/>`);
  backWall.push(`<rect x="727" y="-69" width="7.5" height="11" rx="1" fill="${D ? "#8C6356" : "#D5927E"}"/>`);
  backWall.push(`<rect x="727" y="-70.3" width="7.5" height="1.6" rx="0.4" fill="${D ? "#4F423B" : "#B8A084"}"/>`);
  // 搁板小盆栽
  backWall.push(`<rect x="794" y="-64.5" width="9" height="6.5" rx="1" fill="${D ? "#4C5870" : "#F1F3F6"}"/>`);
  backWall.push(`<ellipse cx="798.5" cy="-67" rx="6.5" ry="4" fill="${D ? "#325C4F" : "#679B7E"}"/>`);
  backWall.push(`<ellipse cx="795.5" cy="-65" rx="4.2" ry="3" fill="${D ? "#3C6E5E" : "#7BAE91"}"/>`);
  // 极简挂画（咖啡吧小图标画）
  backWall.push(`<rect x="752" y="-76.5" width="24" height="15" rx="0.8" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  backWall.push(`<rect x="753.4" y="-75.1" width="21.2" height="12.2" rx="0.4" fill="${D ? "#3A455B" : "#F8F9FB"}"/>`);
  backWall.push(`<circle cx="764" cy="-69" r="3.8" fill="none" stroke="${D ? "#A48462" : "#C8A889"}" stroke-width="1.3"/>`);
  backWall.push(`<path d="M760.2 -69 H767.8" stroke="${D ? "#4E8577" : "#8CA69C"}" stroke-width="1"/>`);

  // 8.7 顶部现代超细轨道射灯（沿实体墙段 x=436..844）
  backWall.push(`<rect x="436" y="-85.5" width="408" height="1.6" rx="0.6" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  for (let lx = 448; lx <= 832; lx += 64) {
    backWall.push(`<g transform="translate(${lx} -85) rotate(-18)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#222938" : "#5B6475"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0D111A" : "#262D3B"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF3CE"}"/></g>`);
  }
  // 暗色模式为两盏吊灯在后墙补上极柔和的暖光漫反射晕
  if (D) {
    for (const p of PENDANTS) {
      const gWallGlow = ctx.rad(p.c * T, -56, 48, [
        ["0", "#FFE296", 0.22],
        ["0.55", "#FFD47A", 0.07],
        ["1", "#FFD47A", 0],
      ]);
      backWall.push(`<rect x="${f(p.c * T - 50)}" y="${-WALL_H}" width="100" height="${WALL_H}" fill="${gWallGlow}"/>`);
    }
  }

  // 后墙统一踢脚线与左上阴角 AO
  const gBaseB = ctx.lin(0, -5, 0, 0, D ? [["0", "#0F131B"], ["1", "#0A0D13"]] : [["0", "#363E4D"], ["1", "#282E3A"]]);
  backWall.push(`<rect x="0" y="-5" width="${FLOOR_W}" height="5" fill="${gBaseB}"/>`);
  backWall.push(`<rect x="0" y="-6.2" width="${FLOOR_W}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  const gAoB = ctx.lin(0, 0, 32, 0, [["0", shadowInk, D ? 0.36 : 0.10], ["1", shadowInk, 0]]);
  backWall.push(`<rect x="0" y="${-WALL_H}" width="32" height="${WALL_H}" fill="${gAoB}"/>`);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 0 0)">${backWall.join("")}</g>`);

  // 后墙顶盖与右墙厚度边
  const tB0 = [p00[0], p00[1] - WALL_H];
  const tB1 = [p10[0], p10[1] - WALL_H];
  const tB1o = [tB1[0] - capW * IX, tB1[1] - capW * IY];
  parts.push(`<polygon points="${polyPts([tB0, tB1, tB1o, tL1o])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  const gEdgeR = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#262E41"], ["1", "#1D2433"]] : [["0", "#EEF0F4"], ["1", "#DFE3EA"]]);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(tB1[0])} ${f(tB1[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeR}"/></g>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VB_X} ${VB_Y} ${VB_W} ${VB_H}" width="${OUT_W}" height="${OUT_H}"><defs>${ctx.defs.join("")}</defs>${parts.join("")}</svg>`;
}

// --- 组装并写出 scene-data.js 与亮/暗双套 room.svg ---
const sceneData = {
  T,
  H,
  roomSprite: "room",
  bays: [{ c: 0, i: 0, w: BAY_W, d: BAY_D }],
  IW,
  ID,
  islands: ISLANDS,
  desks: DESKS,
  help: {
    sign: HELP_SIGN,
    spots: HELP_SPOTS,
  },
  lounge: {
    sign: LOUNGE_SIGN,
    stand: LOUNGE_STAND,
    seats: LOUNGE_SEATS,
  },
  decor: DECOR,
  room: ROOM_BOUNDS,
  view: VIEW_BOUNDS,
  keep: KEEP_BOUNDS,
  people: PEOPLE_BOX,
  head: HEAD_METRICS,
  body: BODY_BOXES,
  poses: POSES,
  looks: 24,
  proj: PROJ,
  sprites: SPRITES,
  fx: FX,
};

mkdirSync(join(ROOT, "mods/studio-office/art/light"), { recursive: true });
mkdirSync(join(ROOT, "mods/studio-office/art/dark"), { recursive: true });

writeFileSync(
  join(ROOT, "mods/studio-office/scene-data.js"),
  `// Generated by tools/bake/bake-room.mjs. Do not edit.\nexport default ${JSON.stringify(sceneData)};\n`,
  "utf8",
);
writeFileSync(join(ROOT, "mods/studio-office/art/light/room.svg"), renderRoom("light"), "utf8");
writeFileSync(join(ROOT, "mods/studio-office/art/dark/room.svg"), renderRoom("dark"), "utf8");

console.log(`BAKED Scheme B room & scene-data.js`);
console.log(`  islands: ${ISLANDS.length}, desks: ${DESKS.length}, help.spots: ${HELP_SPOTS.length}, lounge.stand: ${LOUNGE_STAND.length}, lounge.seats: ${LOUNGE_SEATS.length}, decor: ${DECOR.length}`);
console.log(`  keep: ${JSON.stringify(KEEP_BOUNDS)} (room: ${JSON.stringify(ROOM_BOUNDS)}, viewBox: "${VB_X} ${VB_Y} ${VB_W} ${VB_H}")`);
