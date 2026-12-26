// tools/bake/bake-room-wide.mjs — 一字全景超宽现代长廊（单一数据源烘焙器）
// 专为全宽底部停靠面板（如 1360×250）打造，抵消斜轴测下倾，呈 W/H ≈ 4.3 超宽全景阶梯长廊：
//   - Bay 0（最左）：窗景咖啡与沙发休闲区（茶水间）
//   - Bay 1/2/3（中段）：6 岛 24 工位一字单排通透研发区（2+2+2 微阶梯水平齐平）
//   - Bay 4（最右）：浅橡木竖格栅协作答疑枢纽与通勤角（答疑台）
// 同步生成：
//   - mods/studio-office/scene-wide.js
//   - mods/studio-office/art/light/room-wide.svg
//   - mods/studio-office/art/dark/room-wide.svg
// Run with: bun tools/bake/bake-room-wide.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { toDarkHex } from "./color.mjs";

const ROOT = resolve(import.meta.dir, "../..");

// --- 核心投影与精灵契约（与全部员工/道具 SVG 100% 对齐） ---
const T = 40;
const H = 2.2;
const WALL_H = H * T; // 88px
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

const CX = PROJ.cx / T;
const CY = PROJ.cy / T;
const IX = PROJ.ix / T;
const IY = PROJ.iy / T;

const f = (n) => Number(n.toFixed(2));
const depth = (c, i) => Number((c * PROJ.dc + i * PROJ.di).toFixed(3));
const rawPt = (c, i, z = 0) => [c * PROJ.cx + i * PROJ.ix, c * PROJ.cy + i * PROJ.iy - z * T];
const polyStr = (arr) => arr.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");

// --- 5 段一字阶梯超宽全景 Bay（各段中心 y 偏差仅 ±3px！） ---
const BAYS = [
  { c: 0.0,  i: 0.0,   w: 8.8, d: 8.8 }, // Bay 0: 咖啡吧 & 沙发休闲区 (茶水间)
  { c: 8.8,  i: -2.8,  w: 7.0, d: 8.4 }, // Bay 1: 研发 #0, #1
  { c: 15.8, i: -5.4,  w: 7.0, d: 8.4 }, // Bay 2: 研发 #2, #3
  { c: 22.8, i: -8.0,  w: 7.0, d: 8.4 }, // Bay 3: 研发 #4, #5
  { c: 29.8, i: -10.4, w: 6.2, d: 8.4 }, // Bay 4: 答疑枢纽 & 通勤角 (答疑台)
];

// 顺时针 20 顶点无缝阶梯外轮廓（格坐标）
const OUTLINE_TILES = [
  // 后缘（自左向右逐段上抬）
  [0.0, 0.0], [8.8, 0.0],
  [8.8, -2.8], [15.8, -2.8],
  [15.8, -5.4], [22.8, -5.4],
  [22.8, -8.0], [29.8, -8.0],
  [29.8, -10.4], [36.0, -10.4],
  // 右端
  [36.0, -2.0],
  // 前缘（自右向左逐段下移）
  [29.8, -2.0], [29.8, 0.4],
  [22.8, 0.4], [22.8, 3.0],
  [15.8, 3.0], [15.8, 5.6],
  [8.8, 5.6], [8.8, 8.8],
  [0.0, 8.8],
];

// 根据横坐标 c（格）获取当前所在 Bay 的纵向范围 [iMin, iMax]
function baySpanAtC(cVal) {
  for (let k = BAYS.length - 1; k >= 0; k--) {
    const b = BAYS[k];
    if (cVal >= b.c - 1e-6 && cVal <= b.c + b.w + 1e-6) return [b.i, b.i + b.d];
  }
  const b = cVal < 0 ? BAYS[0] : BAYS[BAYS.length - 1];
  return [b.i, b.i + b.d];
}

// 阴影点按所在列精确夹紧至阶梯地板内部，杜绝任何阴影外溢
function clipShadowTile(c, i) {
  const cc = Math.max(0, Math.min(36.0, c));
  const [iMin, iMax] = baySpanAtC(cc);
  return [cc, Math.max(iMin, Math.min(iMax, i))];
}

// 计算外接盒（涵盖全部楼板、满高墙体、墙帽与留白）
function computeRoomBounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [c, i] of OUTLINE_TILES) {
    const [fx, fy] = rawPt(c, i, 0);
    x0 = Math.min(x0, fx);
    x1 = Math.max(x1, fx);
    y0 = Math.min(y0, fy);
    y1 = Math.max(y1, fy);
    // 左墙与全部后墙均满高 88px
    if (c === 0 || i <= BAYS.find((b) => c >= b.c && c <= b.c + b.w)?.i + 0.01) {
      const [tx, ty] = rawPt(c, i, H);
      x0 = Math.min(x0, tx);
      x1 = Math.max(x1, tx);
      y0 = Math.min(y0, ty);
      y1 = Math.max(y1, ty);
    }
  }
  for (const b of BAYS) {
    for (const [c, i] of [[b.c, b.i], [b.c + b.w, b.i]]) {
      const [tx, ty] = rawPt(c, i, H);
      x0 = Math.min(x0, tx);
      x1 = Math.max(x1, tx);
      y0 = Math.min(y0, ty);
      y1 = Math.max(y1, ty);
    }
  }
  const room = [Math.floor(x0 - 24), Math.floor(y0 - 26), Math.ceil(x1 + 24), Math.ceil(y1 + 42)];
  const view = [Math.floor(x0 - 14), Math.floor(y0 - 14), Math.ceil(x1 + 14), Math.ceil(y1 + 14)];
  return { room, view };
}

const { room: ROOM_BOUNDS, view: VIEW_BOUNDS } = computeRoomBounds();
const VB_X = ROOM_BOUNDS[0];
const VB_Y = ROOM_BOUNDS[1];
const VB_W = ROOM_BOUNDS[2] - ROOM_BOUNDS[0];
const VB_H = ROOM_BOUNDS[3] - ROOM_BOUNDS[1];
const OUT_W = Math.round(VB_W * 1.5);
const OUT_H = Math.round(VB_H * 1.5);

// --- 固定精灵与人物契约（与横/竖版 100% 一致） ---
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
// 超宽一字全景长廊 LAYOUT_SPEC（单一数据源）
// =========================================================================

// --- 最左段 Bay 0：窗景咖啡与沙发休闲区（茶水间） ---
const SOFA = { c: 1.95, i: 5.15 };
const SOFA_KEY = Number((depth(SOFA.c, SOFA.i) + 1.429).toFixed(3));
const BAG_Y = { c: 2.05, i: 7.20 };
const BAG_Y_KEY = depth(BAG_Y.c, BAG_Y.i);
const BAG_B = { c: 5.35, i: 7.10 };
const BAG_B_KEY = depth(BAG_B.c, BAG_B.i);
const LAMP = { c: 6.08, i: 5.58 };
const BAR_TABLE = { c: 6.75, i: 1.95 };

const LOUNGE_SIGN = { c: 5.55, i: 0.72, z: 2.05, z0: 1.05 };
const LOUNGE_STAND = [
  { c: 5.05, i: 3.20 },
  { c: 5.98, i: 3.55 },
  { c: 6.92, i: 3.52 },
  { c: 7.82, i: 3.18 },
];
const LOUNGE_SEATS = [
  { c: Number((SOFA.c + 0.717).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.02).toFixed(3)) },
  { c: Number((SOFA.c + 1.650).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.03).toFixed(3)) },
  { c: Number((SOFA.c + 2.583).toFixed(3)), i: Number((SOFA.i + 0.66).toFixed(3)), z: 0.41, key: Number((SOFA_KEY + 0.04).toFixed(3)) },
  { c: BAG_Y.c, i: BAG_Y.i, z: 0.34, key: Number((BAG_Y_KEY + 0.02).toFixed(3)) },
  { c: BAG_B.c, i: BAG_B.i, z: 0.34, key: Number((BAG_B_KEY + 0.02).toFixed(3)) },
];

// --- 中段 Bay 1/2/3：6 岛 24 工位一字单排通透研发区（2+2+2 齐平） ---
const ISLANDS = [
  { c: 9.20,  i: 1.45,  color: 0 },
  { c: 12.60, i: 1.45,  color: 1 },
  { c: 16.20, i: -1.15, color: 2 },
  { c: 19.60, i: -1.15, color: 3 },
  { c: 23.20, i: -3.75, color: 4 },
  { c: 26.60, i: -3.75, color: 5 },
];

const DESKS = ISLANDS.flatMap((is, island) => [
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 0.7 },
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 0.7 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 2.1 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 2.1 },
]);

// --- 最右段 Bay 4：浅橡木竖格栅协作答疑枢纽与通勤角（答疑台） ---
const HELP_DESK = { c: 31.95, i: -9.96 };
const HELP_SIGN = { c: 34.78, i: -9.50, z: 2.05, z0: 1.05 };
const HELP_SPOTS = [
  { c: 31.40, i: -8.35 },
  { c: 32.30, i: -7.95 },
  { c: 33.20, i: -7.68 },
  { c: 34.10, i: -7.82 },
  { c: 34.92, i: -8.26 },
];

// 吊灯（精准落在各段留白/结构中柱上方，零压框遮挡）
const PENDANTS = [
  { c: 4.42, i: 0.20 },
  { c: 16.72, i: -5.20 },
  { c: 30.85, i: -10.20 },
];

// 全量家具清单（与地面阴影单一数据源绑定）
const DECOR_ITEMS = [
  // Bay 0 · 左端茶水间与沙发休闲区
  { s: "plant-white", c: 0.48, i: 0.72, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "bike", c: 0.90, i: 0.14, z: 0, keyOff: 0.587, shadow: { kind: "box", w: 1.60, d: 0.45, h: 0.90 } },
  { s: "snack-shelf", c: 2.85, i: 0.12, z: 0, keyOff: 0.686, shadow: { kind: "box", w: 1.60, d: 0.55, h: 1.38 } },
  { s: "drink-tap", c: 4.82, i: 0.16, z: 0, keyOff: 0.535, shadow: { kind: "box", w: 0.70, d: 0.55, h: 1.22 } },
  { s: "plant-terra", c: 8.02, i: 0.72, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.00 } },
  { s: "bar-table", c: BAR_TABLE.c, i: BAR_TABLE.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 1.08 } },
  { s: "sofa", c: SOFA.c, i: SOFA.i, z: 0, keyOff: 1.429, shadow: { kind: "box", w: 3.30, d: 0.95, h: 0.90 } },
  { s: "coffee-table", c: 3.75, i: 6.95, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.45 } },
  { s: "lamp", c: LAMP.c, i: LAMP.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.22, h: 0.82 } },
  { s: "beanbag-yellow", c: BAG_Y.c, i: BAG_Y.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-yellow-front", c: Number((BAG_Y.c - 0.42).toFixed(2)), i: Number((BAG_Y.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_Y_KEY + 0.359).toFixed(3)) },
  { s: "beanbag-blue", c: BAG_B.c, i: BAG_B.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-blue-front", c: Number((BAG_B.c - 0.42).toFixed(2)), i: Number((BAG_B.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_B_KEY + 0.359).toFixed(3)) },
  { s: "plant-snake", c: 0.65, i: 7.95, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },

  // Bay 1 · 研发 1 段后墙配饰
  { s: "plant-coral", c: 9.55, i: -2.18, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.02 } },
  { s: "standing-desk", c: 11.75, i: -2.42, z: 0, keyOff: 0.746, shadow: { kind: "box", w: 1.30, d: 0.65, h: 1.18 } },
  { s: "plant-white", c: 14.95, i: -2.18, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },

  // Bay 2 · 研发 2 段后墙配饰
  { s: "cabinet", c: 15.92, i: -4.85, z: 0, keyOff: 1.146, shadow: { kind: "box", w: 0.62, d: 1.60, h: 0.98 } },
  { s: "plant-snake", c: 19.05, i: -4.82, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },
  { s: "plant-white", c: 21.85, i: -4.76, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },

  // Bay 3 · 研发 3 段后墙配饰
  { s: "plant-coral", c: 23.85, i: -7.36, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.02 } },
  { s: "plant-terra", c: 28.92, i: -7.38, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.00 } },

  // Bay 4 · 最右段协作答疑枢纽与通勤角
  { s: "help-desk", c: HELP_DESK.c, i: HELP_DESK.i, z: 0, keyOff: 1.127, shadow: { kind: "box", w: 2.60, d: 0.75, h: 1.16 } },
  { s: "planter", c: 30.25, i: -7.30, z: 0, keyOff: 1.564, shadow: { kind: "box", w: 0.42, d: 2.15, h: 0.62 } },
  { s: "plant-snake", c: 35.42, i: -9.52, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },
  { s: "parcels", c: 34.55, i: -4.20, z: 0, keyOff: 0.683, shadow: { kind: "box", w: 0.90, d: 0.68, h: 0.82 } },
  { s: "skateboard", c: 32.05, i: -3.55, z: 0, keyOff: 0.360, shadow: { kind: "box", w: 0.80, d: 0.30, h: 0.14 } },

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

// 分区地毯 / 地垫
const ZONES = {
  barMat: { c: 0.55, i: 0.16, w: 7.75, d: 3.65 },
  loungeRug: { c: 3.82, i: 6.08, r: 2.38 },
  devCarpets: [
    { c: 8.95,  i: 0.40,  w: 6.70, d: 3.35 },
    { c: 15.95, i: -2.20, w: 6.70, d: 3.35 },
    { c: 22.95, i: -4.80, w: 6.70, d: 3.35 },
  ],
  helpMat: { c: 30.88, i: -10.12, w: 4.82, d: 3.85 },
  islandPadColors: [0, 1, 2, 0, 1, 2],
};

// 全景落地幕墙（Bay 0、Bay 1、Bay 3）
const WINDOWS = {
  bay0: [
    { x: 18, w: 156, yTop: -82, h: 72, mullions: 3, railY: -34, seed: 501 },
    { x: 188, w: 146, yTop: -82, h: 72, mullions: 3, railY: -34, seed: 607 },
  ],
  bay1: [
    { x: 18, w: 244, yTop: -82, h: 72, mullions: 5, railY: -34, seed: 709 },
  ],
  bay3: [
    { x: 18, w: 244, yTop: -82, h: 72, mullions: 5, railY: -34, seed: 811 },
  ],
};

// 自动计算精确 S.keep（涵盖全部 38 站位气泡 + 两块路牌）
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
  for (const sg of [HELP_SIGN, LOUNGE_SIGN]) {
    const [x, y] = rawPt(sg.c, sg.i, sg.z);
    minX = Math.min(minX, x - 34);
    maxX = Math.max(maxX, x + 44);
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- 纯矢量 SVG 上下文（严格 GPUI 禁令：严禁 filter/mask/text/clipPath/image） ---
class RoomCtx {
  constructor(theme) {
    this.dark = theme === "dark";
    this.defs = [];
  }
  col(hex, literal = true) {
    if (!this.dark || literal) return hex;
    return toDarkHex(hex);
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

const SUN_DC_PER_DI = -1 / 12;
const SHADOW_DI_PER_H = 0.80;

function boxShadowPoly(c, i, w, d, h) {
  const di = h * SHADOW_DI_PER_H;
  const dc = di * SUN_DC_PER_DI;
  return [
    [c + w, i],
    [c + w, i + d],
    [c + w + dc, i + d + di],
    [c + dc, i + d + di],
    [c + dc, i + di],
    [c, i],
  ]
    .map(([pc, pi]) => {
      const [cc, ii] = clipShadowTile(pc, pi);
      return `${f(cc * T)},${f(ii * T)}`;
    })
    .join(" ");
}

function cylShadowPoly(c, i, r, h) {
  const di = h * SHADOW_DI_PER_H;
  const dc = di * SUN_DC_PER_DI;
  const pts = [];
  const N = 10;
  for (let k = 0; k <= N; k++) {
    const a = -Math.PI + (Math.PI * k) / N;
    pts.push(clipShadowTile(c + Math.cos(a) * r, i + Math.sin(a) * r));
  }
  for (let k = 0; k <= N; k++) {
    const a = (Math.PI * k) / N;
    pts.push(clipShadowTile(c + dc + Math.cos(a) * r, i + di + Math.sin(a) * r));
  }
  return pts.map(([pc, pi]) => `${f(pc * T)},${f(pi * T)}`).join(" ");
}

function drawWindow(arr, ctx, D, shadowInk, win) {
  const { x, w, yTop, h, mullions, railY, seed } = win;
  const yBot = yTop + h;
  const gSky = ctx.lin(
    0, yTop, 0, yBot,
    D ? [["0", "#0B1120"], ["0.55", "#13203A"], ["1", "#1E3054"]] : [["0", "#9BC9EE"], ["0.58", "#CBE5F7"], ["1", "#EAF4FC"]],
  );
  arr.push(`<rect x="${x - 2.5}" y="${yTop - 2.5}" width="${w + 5}" height="${h + 5}" rx="1.2" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  arr.push(`<rect x="${x}" y="${yTop}" width="${w}" height="${h}" fill="${gSky}"/>`);
  const rw = mulberry32(seed);
  if (D) {
    const stars = Math.round(w / 18);
    for (let s = 0; s < stars; s++) {
      arr.push(`<circle cx="${f(x + 8 + rw() * (w - 16))}" cy="${f(yTop + 6 + rw() * 24)}" r="${f(0.5 + rw() * 0.7)}" fill="#EBF2FF" opacity="${(0.32 + rw() * 0.56).toFixed(2)}"/>`);
    }
    if (seed === 501) {
      arr.push(`<circle cx="${x + 118}" cy="${yTop + 17}" r="5.5" fill="#FFEFC2" opacity="0.92"/>`);
      arr.push(`<circle cx="${x + 120.5}" cy="${yTop + 15.8}" r="4.8" fill="#0F1830"/>`);
    }
  } else {
    const cxC = x + Math.round(w * (seed % 2 === 0 ? 0.36 : 0.64));
    arr.push(`<g fill="#FFFFFF" opacity="0.94"><ellipse cx="${cxC}" cy="${yTop + 15}" rx="11" ry="3.6"/><ellipse cx="${cxC - 4}" cy="${yTop + 12.6}" rx="5.5" ry="3.2"/><ellipse cx="${cxC + 5}" cy="${yTop + 13.4}" rx="4.5" ry="2.6"/></g>`);
  }
  let bx = x + 3;
  while (bx < x + w - 8) {
    const bw = 9 + Math.round(rw() * 14);
    const bh = 16 + Math.round(rw() * 26);
    const drawW = Math.min(bw, x + w - 2 - bx);
    if (drawW > 5) {
      arr.push(`<rect x="${bx}" y="${yBot - bh}" width="${drawW}" height="${bh}" rx="0.6" fill="${D ? (rw() > 0.5 ? "#121A2E" : "#18243E") : (rw() > 0.5 ? "#B1CBE0" : "#C4D9E8")}" opacity="${D ? "0.94" : "0.78"}"/>`);
      if (D) {
        for (let wy = yBot - bh + 4; wy < yBot - 5; wy += 5) {
          for (let wx = bx + 2; wx < bx + drawW - 2; wx += 4) {
            if (rw() > 0.63) {
              arr.push(`<rect x="${wx}" y="${wy}" width="1.8" height="2" rx="0.3" fill="${rw() > 0.25 ? "#FFE099" : "#93DAFF"}" opacity="${(0.55 + rw() * 0.4).toFixed(2)}"/>`);
            }
          }
        }
      }
    }
    bx += bw + 2 + Math.round(rw() * 4);
  }
  arr.push(`<ellipse cx="${x + 26}" cy="${yBot}" rx="20" ry="10" fill="${D ? "#172E34" : "#89BD94"}"/>`);
  arr.push(`<ellipse cx="${x + w - 24}" cy="${yBot}" rx="18" ry="9" fill="${D ? "#14262C" : "#73AB82"}"/>`);
  arr.push(`<polygon points="${x + 14},${yTop} ${x + 36},${yTop} ${x + 10},${yBot} ${x},${yBot} ${x},${yTop + 26}" fill="${D ? "#8CB5FF" : "#FFFFFF"}" opacity="${D ? "0.06" : "0.24"}"/>`);
  const paneW = w / mullions;
  for (let m = 1; m < mullions; m++) {
    arr.push(`<rect x="${f(x + m * paneW - 0.9)}" y="${yTop}" width="1.8" height="${h}" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  }
  arr.push(`<rect x="${x}" y="${railY}" width="${w}" height="1.8" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  arr.push(`<rect x="${x - 4}" y="${yBot + 2.5}" width="${w + 8}" height="2.4" rx="0.5" fill="${D ? "#2D3548" : "#FFFFFF"}"/>`);
  arr.push(`<rect x="${x}" y="${yTop}" width="2" height="${h}" fill="${shadowInk}" opacity="0.14"/>`);
}

function drawSlats(arr, D, xStart, xEnd, yTop, yBot) {
  arr.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="${yBot - yTop}" fill="${D ? "#22242E" : "#CEB99D"}"/>`);
  for (let x = xStart + 1; x < xEnd - 1; x += 6) {
    arr.push(`<rect x="${x}" y="${yTop}" width="3.6" height="${yBot - yTop}" fill="${D ? "#3A3742" : "#E3CCA9"}"/>`);
    arr.push(`<rect x="${x + 2.8}" y="${yTop}" width="0.8" height="${yBot - yTop}" fill="${D ? "#292630" : "#C7AB86"}"/>`);
  }
  arr.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="1.4" fill="${D ? "#4C4752" : "#EFE0C5"}" opacity="0.72"/>`);
}

function drawSunSpill(floorInner, D, x, w, y0, y1, mullions) {
  const sunCol = D ? "#87ABFF" : "#FFF8DF";
  const sunGlowOp = D ? 0.07 : 0.16;
  const sunPaneOp = D ? 0.13 : 0.28;
  const dx = (y1 - y0) * SUN_DC_PER_DI;
  floorInner.push(`<polygon points="${f(x)},${f(y0)} ${f(x + w)},${f(y0)} ${f(x + w + dx)},${f(y1)} ${f(x + dx)},${f(y1)}" fill="${sunCol}" opacity="${sunGlowOp}"/>`);
  const paneW = w / mullions;
  for (let m = 0; m < mullions; m++) {
    const px0 = x + m * paneW + 3;
    const px1 = x + (m + 1) * paneW - 3;
    const ym = y0 + (y1 - y0) * 0.56;
    const dxT = (ym - y0 - 2) * SUN_DC_PER_DI;
    floorInner.push(`<polygon points="${f(px0)},${f(y0 + 3)} ${f(px1)},${f(y0 + 3)} ${f(px1 + dxT)},${f(ym - 2)} ${f(px0 + dxT)},${f(ym - 2)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
    const dxB0 = (ym + 3 - y0) * SUN_DC_PER_DI;
    const dxB1 = (y1 - 3 - y0) * SUN_DC_PER_DI;
    floorInner.push(`<polygon points="${f(px0 + dxB0)},${f(ym + 3)} ${f(px1 + dxB0)},${f(ym + 3)} ${f(px1 + dxB1)},${f(y1 - 3)} ${f(px0 + dxB1)},${f(y1 - 3)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
  }
}

function renderRoom(theme) {
  const ctx = new RoomCtx(theme);
  const D = ctx.dark;
  const parts = [];
  // 纯净冷暖白 #F7F8FA / 深曜石 #11141C 现代主题色板
  const shadowInk = D ? "#090B12" : "#4A5260";
  const castShadowFill = D ? "#0E111A" : "#5A606D";
  const slabDrop = 8;

  const outlineWorld = OUTLINE_TILES.map(([c, i]) => rawPt(c, i, 0));

  // 1. 一体化长廊外框柔和三层投影
  for (const [dy, sw] of [[23, 26], [18, 16], [13, 6]]) {
    const sPts = outlineWorld.map(([x, y]) => [x - 2, y + dy]);
    parts.push(`<polygon points="${polyStr(sPts)}" stroke="${shadowInk}" stroke-width="${sw}" stroke-linejoin="round" fill="${shadowInk}" opacity="${D ? "0.22" : "0.055"}"/>`);
  }

  // 2. 楼板双侧厚度（5 段前缘 + 5 段右侧阶梯短边，包裹无缝楼板）
  const gSlabFront = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#262C3D"], ["1", "#1B202D"]] : [["0", "#D6D1C7"], ["1", "#C2BCB0"]]);
  const gSlabSide = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#202533"], ["1", "#161A25"]] : [["0", "#C9C3B8"], ["1", "#B5AFA2"]]);
  for (const b of BAYS) {
    // 每段前缘朝 +i
    const [fx, fy] = rawPt(b.c, b.i + b.d, 0);
    parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(fx)} ${f(fy)})"><rect x="0" y="0" width="${f(b.w * T)}" height="${slabDrop}" fill="${gSlabFront}"/></g>`);
  }
  // 右端外边 + 4 个前缘阶梯退边
  const rightSlabEdges = [
    [36.0, -10.4, 8.4],
    [29.8, -2.0,  2.4],
    [22.8,  0.4,  2.6],
    [15.8,  3.0,  2.6],
    [8.8,   5.6,  3.2],
  ];
  for (const [c, i, d] of rightSlabEdges) {
    const [sx, sy] = rawPt(c, i + d, 0);
    parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(sx)} ${f(sy)})"><rect x="0" y="0" width="${f(d * T)}" height="${slabDrop}" fill="${gSlabSide}"/></g>`);
  }

  // 3. 一体化浅原木/深曜石胡桃木地板底面
  const gFloor = ctx.lin(
    1400, -180, 0, 320,
    D ? [["0", "#222838"], ["0.5", "#1C212F"], ["1", "#171B26"]] : [["0", "#F3F1ED"], ["0.5", "#ECE8E1"], ["1", "#E5E0D7"]],
  );
  parts.push(`<polygon points="${polyStr(outlineWorld)}" fill="${gFloor}"/>`);

  // 地板局部空间（floorMat：x = c*40, y = i*40，支持负 y！）
  const floorInner = [];

  // 3.1 按 5 段竖带精准裁切的错缝木地板（零溢出、零 clipPath！）
  const plankH = 22;
  const plankColorsLight = ["#ECE8E1", "#F6F5F2", "#E3DDD4", "#F0EDE7"];
  const plankColorsDark = ["#1F2534", "#272E40", "#1A1F2C", "#232A3B"];
  const randWood = mulberry32(202612);
  let woodSeamD = "";

  for (const b of BAYS) {
    const xLo = b.c * T;
    const xHi = (b.c + b.w) * T;
    const yLo = b.i * T;
    const yHi = (b.i + b.d) * T;
    const rows = Math.round((yHi - yLo) / plankH);
    const bh = (yHi - yLo) / rows;
    for (let r = 0; r < rows; r++) {
      const y = yLo + r * bh;
      const gRow = Math.round(y / plankH);
      let x = xLo - ((Math.abs(gRow) % 3) * 44) - ((Math.abs(gRow) % 2) * 22);
      while (x < xHi) {
        const len = 94 + Math.round(randWood() * 54);
        const sx = Math.max(xLo, x);
        const ex = Math.min(xHi, x + len);
        if (ex - sx > 1) {
          const pal = D ? plankColorsDark : plankColorsLight;
          const fill = pal[Math.floor(randWood() * pal.length)];
          const op = (0.14 + randWood() * 0.14).toFixed(2);
          floorInner.push(`<rect x="${f(sx)}" y="${f(y)}" width="${f(ex - sx)}" height="${f(bh)}" fill="${fill}" opacity="${op}"/>`);
          if (ex - sx > 44) {
            const gy = f(y + bh * (0.3 + randWood() * 0.4));
            const gl = f(Math.min(ex - sx - 16, 28 + randWood() * 32));
            const gx = f(sx + 8 + randWood() * (ex - sx - gl - 12));
            floorInner.push(`<line x1="${gx}" y1="${gy}" x2="${f(Number(gx) + Number(gl))}" y2="${gy}" stroke="${D ? "#11141C" : "#C9C3B8"}" stroke-width="0.6" stroke-opacity="${D ? "0.26" : "0.18"}"/>`);
          }
          if (ex < xHi - 0.5) woodSeamD += `M${f(ex)} ${f(y)}V${f(y + bh)}`;
        }
        x += len;
      }
      if (r > 0) woodSeamD += `M${f(xLo)} ${f(y)}H${f(xHi)}`;
    }
  }
  floorInner.push(`<path d="${woodSeamD}" fill="none" stroke="${D ? "#11141C" : "#CFCAC0"}" stroke-width="0.65" stroke-opacity="${D ? "0.42" : "0.32"}"/>`);

  // 3.2 分区地毯 / 地垫层（纯净现代灰白 / 深曜石）
  const bm = ZONES.barMat;
  floorInner.push(`<rect x="${f(bm.c * T + 1.4)}" y="${f(bm.i * T + 2.0)}" width="${f(bm.w * T)}" height="${f(bm.d * T)}" rx="8" fill="${shadowInk}" opacity="${D ? "0.28" : "0.09"}"/>`);
  floorInner.push(`<rect x="${f(bm.c * T)}" y="${f(bm.i * T)}" width="${f(bm.w * T)}" height="${f(bm.d * T)}" rx="8" fill="${D ? "#1F2534" : "#ECEEF2"}"/>`);
  floorInner.push(`<rect x="${f(bm.c * T + 5)}" y="${f(bm.i * T + 5)}" width="${f(bm.w * T - 10)}" height="${f(bm.d * T - 10)}" rx="5.5" fill="none" stroke="${D ? "#30394E" : "#D6DAE2"}" stroke-width="1.1"/>`);
  const randTer = mulberry32(4207);
  for (let k = 0; k < 28; k++) {
    const tx = f(bm.c * T + 10 + randTer() * (bm.w * T - 20));
    const ty = f(bm.i * T + 10 + randTer() * (bm.d * T - 20));
    const tc = k % 3 === 0 ? (D ? "#5E6B8C" : "#B5BCC8") : k % 3 === 1 ? (D ? "#4E7066" : "#98B2A3") : (D ? "#786653" : "#C9B79B");
    floorInner.push(`<circle cx="${tx}" cy="${ty}" r="${f(1 + randTer() * 1.3)}" fill="${tc}" opacity="${D ? "0.28" : "0.34"}"/>`);
  }

  // Bay 0 暖米大圆地毯
  const lr = ZONES.loungeRug;
  floorInner.push(`<circle cx="${f(lr.c * T + 1.8)}" cy="${f(lr.i * T + 2.6)}" r="${f(lr.r * T)}" fill="${shadowInk}" opacity="${D ? "0.30" : "0.11"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T)}" fill="${D ? "#272B38" : "#F5F3EE"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.90)}" fill="none" stroke="${D ? "#8F7152" : "#CCA580"}" stroke-width="3.6" stroke-opacity="${D ? "0.72" : "0.86"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.72)}" fill="none" stroke="${D ? "#4D7366" : "#8CA899"}" stroke-width="2" stroke-opacity="${D ? "0.70" : "0.80"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.44)}" fill="${D ? "#2E3342" : "#ECE9E2"}" opacity="0.58"/>`);

  // Bay 1/2/3 三段研发区清爽浅冷灰蓝编织大地毯 + 6 张工位微色差子垫
  for (const dc of ZONES.devCarpets) {
    floorInner.push(`<rect x="${f(dc.c * T + 1.6)}" y="${f(dc.i * T + 2.4)}" width="${f(dc.w * T)}" height="${f(dc.d * T)}" rx="9" fill="${shadowInk}" opacity="${D ? "0.28" : "0.09"}"/>`);
    floorInner.push(`<rect x="${f(dc.c * T)}" y="${f(dc.i * T)}" width="${f(dc.w * T)}" height="${f(dc.d * T)}" rx="9" fill="${D ? "#20283B" : "#E1E7F0"}"/>`);
    floorInner.push(`<rect x="${f(dc.c * T + 5.5)}" y="${f(dc.i * T + 5.5)}" width="${f(dc.w * T - 11)}" height="${f(dc.d * T - 11)}" rx="6.5" fill="none" stroke="${D ? "#34425E" : "#C5D0DF"}" stroke-width="1.15"/>`);
  }
  const padPalLight = [
    { fill: "#ECE1DE", rim: "#D9B9B2" },
    { fill: "#D9E3F0", rim: "#B0C4DE" },
    { fill: "#ECE7D9", rim: "#D6C8A5" },
  ];
  const padPalDark = [
    { fill: "#302D3E", rim: "#594A5A" },
    { fill: "#26324A", rim: "#425882" },
    { fill: "#30313D", rim: "#5E584A" },
  ];
  ISLANDS.forEach((is, idx) => {
    const px = (is.c - 0.14) * T;
    const py = (is.i - 0.52) * T;
    const pw = 3.08 * T;
    const ph = 2.08 * T;
    const pal = (D ? padPalDark : padPalLight)[ZONES.islandPadColors[idx]];
    floorInner.push(`<rect x="${f(px + 1.2)}" y="${f(py + 1.6)}" width="${f(pw)}" height="${f(ph)}" rx="7" fill="${shadowInk}" opacity="${D ? "0.24" : "0.08"}"/>`);
    floorInner.push(`<rect x="${f(px)}" y="${f(py)}" width="${f(pw)}" height="${f(ph)}" rx="7" fill="${pal.fill}" opacity="0.88"/>`);
    floorInner.push(`<rect x="${f(px + 4)}" y="${f(py + 4)}" width="${f(pw - 8)}" height="${f(ph - 8)}" rx="4.5" fill="none" stroke="${pal.rim}" stroke-width="1" stroke-opacity="0.85"/>`);
  });

  // Bay 4 答疑区浅灰暖地垫
  const hm = ZONES.helpMat;
  floorInner.push(`<rect x="${f(hm.c * T)}" y="${f(hm.i * T)}" width="${f(hm.w * T)}" height="${f(hm.d * T)}" rx="9" fill="${D ? "#1F2534" : "#ECEEF2"}" opacity="0.88"/>`);
  floorInner.push(`<rect x="${f(hm.c * T + 5)}" y="${f(hm.i * T + 5)}" width="${f(hm.w * T - 10)}" height="${f(hm.d * T - 10)}" rx="6" fill="none" stroke="${D ? "#30394E" : "#D5DAE2"}" stroke-width="1"/>`);

  // 3.3 窗光斜射（Bay 0、Bay 1、Bay 3 三处大窗）
  for (const w of WINDOWS.bay0) drawSunSpill(floorInner, D, w.x, w.w, 24, 152, w.mullions);
  for (const w of WINDOWS.bay1) drawSunSpill(floorInner, D, 8.8 * T + w.x, w.w, -2.8 * T + 22, -2.8 * T + 148, w.mullions);
  for (const w of WINDOWS.bay3) drawSunSpill(floorInner, D, 22.8 * T + w.x, w.w, -8.0 * T + 22, -8.0 * T + 148, w.mullions);

  // 3.4 静态家具地面投影（全量动态烘焙 + 阶梯裁切，零残影）
  const shadows = [];
  for (const is of ISLANDS) shadows.push(`<polygon points="${boxShadowPoly(is.c, is.i, IW, ID, 1.09)}" fill="${castShadowFill}"/>`);
  for (const d of DESKS) shadows.push(`<polygon points="${cylShadowPoly(d.c, d.i, 0.34, 1.00)}" fill="${castShadowFill}"/>`);
  for (const item of DECOR_ITEMS) {
    if (!item.shadow) continue;
    const sh = item.shadow;
    if (sh.kind === "box") shadows.push(`<polygon points="${boxShadowPoly(item.c, item.i, sh.w, sh.d, sh.h)}" fill="${castShadowFill}"/>`);
    else if (sh.kind === "cyl") shadows.push(`<polygon points="${cylShadowPoly(item.c, item.i, sh.r, sh.h)}" fill="${castShadowFill}"/>`);
  }
  floorInner.push(`<g opacity="${D ? "0.42" : "0.20"}">${shadows.join("")}</g>`);

  // 3.5 灯具暖光地池（落地灯 + 3 盏吊灯，精确裁切至各自 Bay 内部）
  const gLampPool = ctx.rad(LAMP.c * T, LAMP.i * T, D ? 124 : 90, [
    ["0", "#FFE196", D ? 0.62 : 0.22],
    ["0.45", "#FFD982", D ? 0.28 : 0.10],
    ["1", "#FFD982", 0],
  ]);
  floorInner.push(`<rect x="0" y="0" width="${f(8.8 * T)}" height="${f(8.8 * T)}" fill="${gLampPool}"/>`);

  for (const p of PENDANTS) {
    const b = BAYS.find((bay) => p.c >= bay.c && p.c <= bay.c + bay.w) ?? BAYS[0];
    const gPen = ctx.rad(p.c * T, (p.i + 0.65) * T, D ? 76 : 52, [
      ["0", "#FFE4A3", D ? 0.38 : 0.13],
      ["0.5", "#FFE4A3", D ? 0.16 : 0.05],
      ["1", "#FFE4A3", 0],
    ]);
    floorInner.push(`<rect x="${f(b.c * T)}" y="${f(b.i * T)}" width="${f(b.w * T)}" height="${f(b.d * T)}" fill="${gPen}"/>`);
  }

  parts.push(`<g transform="matrix(${CX} ${CY} ${IX} ${IY} 0 0)">${floorInner.join("")}</g>`);

  // 前沿极细亮高光线
  for (const b of BAYS) {
    const a = rawPt(b.c, b.i + b.d, 0);
    const e = rawPt(b.c + b.w, b.i + b.d, 0);
    parts.push(`<polyline points="${polyStr([a, e])}" fill="none" stroke="${D ? "#4A5878" : "#FFFFFF"}" stroke-opacity="${D ? "0.35" : "0.70"}" stroke-width="1"/>`);
  }

  // =====================================================================
  // 4. 左主墙（c = 0.0, i = 0.0..8.8, 满高 88px：纯净灰白 + 极简画 + 圆挂钟）
  // =====================================================================
  const p01 = rawPt(0.0, 8.8, 0);
  const p00 = rawPt(0.0, 0.0, 0);
  const left0W = 8.8 * T;
  const gBase = ctx.lin(0, -5, 0, 0, D ? [["0", "#141822"], ["1", "#0D1017"]] : [["0", "#383F4C"], ["1", "#2B313C"]]);
  const gEdgeL = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#222838"], ["1", "#181C28"]] : [["0", "#ECEEF2"], ["1", "#DDE1E8"]]);
  const gEdgeR = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#262D3F"], ["1", "#1B202E"]] : [["0", "#F2F4F7"], ["1", "#E2E6EC"]]);
  const capFill = D ? "#2B3245" : "#FFFFFF";
  const capW = 8;

  const left0 = [];
  const gLeft0 = ctx.lin(0, 0, left0W, 0, D ? [["0", "#1D2230"], ["0.35", "#222838"], ["1", "#1A1E2B"]] : [["0", "#F3F4F7"], ["0.35", "#F8F9FB"], ["1", "#ECEEF2"]]);
  left0.push(`<rect x="0" y="${-WALL_H}" width="${left0W}" height="${WALL_H}" fill="${gLeft0}"/>`);
  left0.push(`<path d="M118 ${-WALL_H}V0M234 ${-WALL_H}V0" fill="none" stroke="${D ? "#272E40" : "#E3E6EC"}" stroke-width="0.8"/>`);
  // 极简画 1
  left0.push(`<rect x="75.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="0.16"/>`);
  left0.push(`<rect x="74" y="-72" width="26" height="34" rx="1" fill="${D ? "#0E121B" : "#2D3440"}"/>`);
  left0.push(`<rect x="75.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#384159" : "#FFFFFF"}"/>`);
  left0.push(`<circle cx="85.5" cy="-58.5" r="5.6" fill="${D ? "#4C6D96" : "#6D93B8"}"/>`);
  left0.push(`<path d="M78.5 -44 A8.5 8.5 0 0 1 95.5 -44 Z" fill="${D ? "#8F6052" : "#D98A73"}"/>`);
  // 极简画 2
  left0.push(`<rect x="135.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="0.16"/>`);
  left0.push(`<rect x="134" y="-72" width="26" height="34" rx="1" fill="${D ? "#0E121B" : "#2D3440"}"/>`);
  left0.push(`<rect x="135.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#384159" : "#FFFFFF"}"/>`);
  left0.push(`<circle cx="149.5" cy="-60.5" r="4.8" fill="${D ? "#9C814C" : "#E6B862"}"/>`);
  left0.push(`<polygon points="135.8,-43.5 144.5,-54.5 153.5,-43.5" fill="${D ? "#4A6E62" : "#7FA591"}"/>`);
  // 极简圆挂钟
  left0.push(`<circle cx="202.8" cy="-58.8" r="8.2" fill="${shadowInk}" opacity="0.16"/>`);
  left0.push(`<circle cx="202" cy="-60" r="8.2" fill="${D ? "#0E121B" : "#28303D"}"/>`);
  left0.push(`<circle cx="202" cy="-60" r="6.8" fill="${D ? "#48526D" : "#FFFFFF"}"/>`);
  left0.push(`<path d="M202 -60V-64.4M202 -60L205.4 -58.6" stroke="${D ? "#0E121B" : "#28303D"}" stroke-width="1.05" stroke-linecap="round" fill="none"/>`);
  left0.push(`<circle cx="202" cy="-60" r="0.9" fill="#D9735B"/>`);
  left0.push(`<rect x="0" y="-5" width="${left0W}" height="5" fill="${gBase}"/>`);
  left0.push(`<rect x="0" y="-6.2" width="${left0W}" height="1.2" fill="${shadowInk}" opacity="0.14"/>`);
  const gAoL0 = ctx.lin(left0W - 28, 0, left0W, 0, [["0", shadowInk, 0], ["1", shadowInk, D ? 0.28 : 0.10]]);
  left0.push(`<rect x="${left0W - 28}" y="${-WALL_H}" width="28" height="${WALL_H}" fill="${gAoL0}"/>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(p01[0])} ${f(p01[1])})">${left0.join("")}</g>`);
  const tL0 = [p01[0], p01[1] - WALL_H];
  const tL1 = [p00[0], p00[1] - WALL_H];
  const tL0o = [tL0[0] - capW * CX, tL0[1] - capW * CY];
  const tL1o = [tL1[0] - capW * CX, tL1[1] - capW * CY];
  parts.push(`<polygon points="${polyStr([tL0, tL1, tL1o, tL0o])}" fill="${capFill}"/>`);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(tL0o[0])} ${f(tL0o[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeL}"/></g>`);

  // =====================================================================
  // 5. 5 段无缝贯通后墙（从右向左/从远到近：Bay 4 -> 3 -> 2 -> 1 -> 0 皆在空白区零遮挡！）
  //    按 depth 递增绘制：Bay 0..4 各自独立成墙并封装阶梯退台短侧墙
  // =====================================================================
  const renderBackSeg = (bay, innerFn, hasLeftReturn = false, returnDepth = 0) => {
    const o = rawPt(bay.c, bay.i, 0);
    const wPx = bay.w * T;
    const gW = ctx.lin(0, 0, wPx, 0, D ? [["0", "#1C2130"], ["0.5", "#222839"], ["1", "#1B202E"]] : [["0", "#F7F8FA"], ["0.5", "#FFFFFF"], ["1", "#F0F2F6"]]);
    const content = [`<rect x="0" y="${-WALL_H}" width="${f(wPx)}" height="${WALL_H}" fill="${gW}"/>`];
    innerFn(content, wPx);
    content.push(`<rect x="0" y="-5" width="${f(wPx)}" height="5" fill="${gBase}"/>`);
    content.push(`<rect x="0" y="-6.2" width="${f(wPx)}" height="1.2" fill="${shadowInk}" opacity="0.12"/>`);
    if (bay.c === 0) {
      const gAoB = ctx.lin(0, 0, 28, 0, [["0", shadowInk, D ? 0.28 : 0.10], ["1", shadowInk, 0]]);
      content.push(`<rect x="0" y="${-WALL_H}" width="28" height="${WALL_H}" fill="${gAoB}"/>`);
    }
    // 退台短左侧墙（完全落在前一段后墙外侧右侧空白空气中）
    if (hasLeftReturn && returnDepth > 0) {
      const rOrigin = rawPt(bay.c, bay.i + returnDepth, 0);
      const rW = returnDepth * T;
      const gRet = ctx.lin(0, 0, rW, 0, D ? [["0", "#1D2230"], ["1", "#181C28"]] : [["0", "#F1F3F6"], ["1", "#E7EAF0"]]);
      parts.push(
        `<g transform="matrix(${-IX} ${-IY} 0 1 ${f(rOrigin[0])} ${f(rOrigin[1])})">` +
          `<rect x="0" y="${-WALL_H}" width="${f(rW)}" height="${WALL_H}" fill="${gRet}"/>` +
          `<rect x="0" y="-5" width="${f(rW)}" height="5" fill="${gBase}"/>` +
          `</g>`,
      );
      const rt0 = [rOrigin[0], rOrigin[1] - WALL_H];
      const rt1 = [o[0], o[1] - WALL_H];
      const rt0o = [rt0[0] - capW * CX, rt0[1] - capW * CY];
      const rt1o = [rt1[0] - capW * CX, rt1[1] - capW * CY];
      parts.push(`<polygon points="${polyStr([rt0, rt1, rt1o, rt0o])}" fill="${capFill}"/>`);
    }
    parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(o[0])} ${f(o[1])})">${content.join("")}</g>`);
    // 后墙顶盖 & 右端封口
    const r = rawPt(bay.c + bay.w, bay.i, 0);
    const tL = [o[0], o[1] - WALL_H];
    const tR = [r[0], r[1] - WALL_H];
    const tLo = [tL[0] - capW * IX, tL[1] - capW * IY];
    const tRo = [tR[0] - capW * IX, tR[1] - capW * IY];
    parts.push(`<polygon points="${polyStr([tL, tR, tRo, tLo])}" fill="${capFill}"/>`);
    if (bay.c + bay.w >= 36.0 - 1e-6) {
      parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(tR[0])} ${f(tR[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeR}"/></g>`);
    }
  };

  // Bay 0 后墙：双组黑框全景落地幕墙
  renderBackSeg(BAYS[0], (arr) => {
    for (const w of WINDOWS.bay0) drawWindow(arr, ctx, D, shadowInk, w);
  });

  // Bay 1 后墙：宽幅全景落地幕墙 + 左侧退台墙
  renderBackSeg(BAYS[1], (arr) => {
    for (const w of WINDOWS.bay1) drawWindow(arr, ctx, D, shadowInk, w);
  }, true, 2.8);

  // Bay 2 后墙：纯净冷白微水泥墙 + 磁吸敏捷看板 + 悬浮咖啡搁板与挂画
  renderBackSeg(BAYS[2], (arr, wPx) => {
    // 敏捷看板（居中偏左）
    arr.push(`<rect x="55" y="-73.8" width="84" height="36" rx="1.4" fill="${shadowInk}" opacity="0.12"/>`);
    arr.push(`<rect x="54" y="-75" width="84" height="36" rx="1.4" fill="${D ? "#2E364A" : "#3F4859"}"/>`);
    arr.push(`<rect x="56" y="-73" width="80" height="32" rx="0.7" fill="${D ? "#3A445C" : "#FFFFFF"}"/>`);
    arr.push(`<path d="M82.7 -73V-44M109.3 -73V-44" fill="none" stroke="${D ? "#2C354A" : "#DDE1E8"}" stroke-width="0.75"/>`);
    arr.push(`<rect x="58" y="-70.8" width="22" height="3" rx="0.7" fill="${D ? "#4C6EA8" : "#5D87C8"}"/>`);
    arr.push(`<rect x="85" y="-70.8" width="22" height="3" rx="0.7" fill="${D ? "#A6894A" : "#E5BE62"}"/>`);
    arr.push(`<rect x="112" y="-70.8" width="22" height="3" rx="0.7" fill="${D ? "#5D8A74" : "#78A98E"}"/>`);
    for (const [nx, ny, nc] of [
      [60, -65, "#9FC9F0"], [69, -65, "#FCE18A"], [60, -56, "#FCE18A"],
      [87, -65, "#A9DFB4"], [96, -65, "#F5B8C8"], [87, -56, "#9FC9F0"],
      [114, -65, "#A9DFB4"], [123, -65, "#A9DFB4"],
    ]) {
      arr.push(`<rect x="${nx}" y="${ny}" width="7" height="6.5" rx="0.5" fill="${D ? toDarkHex(nc) : nc}"/>`);
    }
    arr.push(`<rect x="58" y="-42.5" width="76" height="1.6" rx="0.5" fill="${D ? "#262E40" : "#596375"}"/>`);
    // 右侧极简悬浮搁板与小绿植
    arr.push(`<rect x="166" y="-56" width="84" height="3" rx="0.8" fill="${D ? "#3A3742" : "#CFAF89"}"/>`);
    arr.push(`<rect x="166" y="-53" width="84" height="1.1" fill="${shadowInk}" opacity="0.18"/>`);
    arr.push(`<rect x="178" y="-65" width="7.5" height="9" rx="1" fill="${D ? "#4A5268" : "#FFFFFF"}"/>`);
    arr.push(`<rect x="189" y="-63" width="6.5" height="7" rx="1" fill="${D ? "#4E7066" : "#89A895"}"/>`);
    arr.push(`<rect x="224" y="-62.5" width="9" height="6.5" rx="1" fill="${D ? "#586075" : "#F3F4F7"}"/>`);
    arr.push(`<ellipse cx="228.5" cy="-65" rx="6.5" ry="4" fill="${D ? "#3F6957" : "#6E9E7B"}"/>`);
    // 顶部轨道射灯
    arr.push(`<rect x="16" y="-85.5" width="${f(wPx - 32)}" height="1.6" rx="0.6" fill="${D ? "#0F131D" : "#28303D"}"/>`);
    for (let lx = 36; lx <= wPx - 28; lx += 54) {
      arr.push(`<g transform="translate(${lx} -85) rotate(-18)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#2A3247" : "#596375"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0F131D" : "#28303D"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF2C9"}"/></g>`);
    }
    if (D) {
      const gW = ctx.rad(30, -56, 48, [["0", "#FFE296", 0.24], ["0.55", "#FFD47A", 0.08], ["1", "#FFD47A", 0]]);
      arr.push(`<rect x="0" y="${-WALL_H}" width="110" height="${WALL_H}" fill="${gW}"/>`);
    }
  }, true, 2.6);

  // Bay 3 后墙：宽幅全景落地幕墙
  renderBackSeg(BAYS[3], (arr) => {
    for (const w of WINDOWS.bay3) drawWindow(arr, ctx, D, shadowInk, w);
  }, true, 2.6);

  // Bay 4 后墙：浅橡木竖格栅护墙板 + 现代数据监控大屏（背靠 help-desk）
  renderBackSeg(BAYS[4], (arr, wPx) => {
    drawSlats(arr, D, 56, wPx - 24, -84, -5);
    arr.push(`<rect x="78" y="-76" width="106" height="32" rx="2" fill="${D ? "#0F131D" : "#28303D"}"/>`);
    arr.push(`<rect x="80.5" y="-73.5" width="101" height="27" rx="1" fill="${D ? "#131C30" : "#1D263B"}"/>`);
    arr.push(`<path d="M100.7 -73.5V-46.5M120.9 -73.5V-46.5M141.1 -73.5V-46.5M161.3 -73.5V-46.5M80.5 -64.5H181.5M80.5 -55.5H181.5" fill="none" stroke="#28385C" stroke-width="0.65"/>`);
    arr.push(`<polyline points="86,-54 94,-58.5 103,-55.5 112,-62.5 121,-66" fill="none" stroke="#5DE0B5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
    arr.push(`<circle cx="86" cy="-54" r="1.1" fill="#5DE0B5"/><circle cx="103" cy="-55.5" r="1.1" fill="#5DE0B5"/><circle cx="121" cy="-66" r="1.1" fill="#5DE0B5"/>`);
    arr.push(`<rect x="130" y="-57" width="3.5" height="6" rx="0.4" fill="#6BA4F2"/>`);
    arr.push(`<rect x="136" y="-61" width="3.5" height="10" rx="0.4" fill="#6BA4F2"/>`);
    arr.push(`<rect x="142" y="-59" width="3.5" height="8" rx="0.4" fill="#F09473"/>`);
    arr.push(`<rect x="148" y="-64" width="3.5" height="13" rx="0.4" fill="#6BA4F2"/>`);
    arr.push(`<rect x="154" y="-67" width="3.5" height="16" rx="0.4" fill="#5DE0B5"/>`);
    arr.push(`<circle cx="170" cy="-60" r="6" fill="none" stroke="#F09473" stroke-width="2.6" stroke-dasharray="21 17" transform="rotate(-90 170 -60)"/>`);
    arr.push(`<circle cx="170" cy="-60" r="6" fill="none" stroke="#5DE0B5" stroke-width="2.6" stroke-dasharray="10 28" stroke-dashoffset="-21" transform="rotate(-90 170 -60)"/>`);
    arr.push(`<rect x="14" y="-85.5" width="${f(wPx - 28)}" height="1.6" rx="0.6" fill="${D ? "#0F131D" : "#28303D"}"/>`);
    for (let lx = 28; lx <= wPx - 24; lx += 48) {
      arr.push(`<g transform="translate(${lx} -85) rotate(-18)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#2A3247" : "#596375"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0F131D" : "#28303D"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF2C9"}"/></g>`);
    }
    if (D) {
      const gW = ctx.rad(42, -56, 48, [["0", "#FFE296", 0.24], ["0.55", "#FFD47A", 0.08], ["1", "#FFD47A", 0]]);
      arr.push(`<rect x="0" y="${-WALL_H}" width="110" height="${WALL_H}" fill="${gW}"/>`);
    }
  }, true, 2.4);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VB_X} ${VB_Y} ${VB_W} ${VB_H}" width="${OUT_W}" height="${OUT_H}"><defs>${ctx.defs.join("")}</defs>${parts.join("")}</svg>`;
}

// --- 组装并写出 scene-wide.js 与亮/暗双套 room-wide.svg ---
const sceneWide = {
  T,
  H,
  roomSprite: "room-wide",
  bays: BAYS,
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
  join(ROOT, "mods/studio-office/scene-wide.js"),
  `// Generated by tools/bake/bake-room-wide.mjs. Do not edit.\nexport default ${JSON.stringify(sceneWide)};\n`,
  "utf8",
);
writeFileSync(join(ROOT, "mods/studio-office/art/light/room-wide.svg"), renderRoom("light"), "utf8");
writeFileSync(join(ROOT, "mods/studio-office/art/dark/room-wide.svg"), renderRoom("dark"), "utf8");

console.log(`BAKED wide panoramic office & scene-wide.js`);
console.log(`  room: ${JSON.stringify(ROOM_BOUNDS)} (viewBox: "${VB_X} ${VB_Y} ${VB_W} ${VB_H}", ${OUT_W}x${OUT_H}, W/H=${(VB_W / VB_H).toFixed(3)})`);
console.log(`  keep: ${JSON.stringify(KEEP_BOUNDS)}`);
console.log(`  islands: ${ISLANDS.length}, desks: ${DESKS.length}, help.spots: ${HELP_SPOTS.length}, lounge.stand: ${LOUNGE_STAND.length}, lounge.seats: ${LOUNGE_SEATS.length}, decor: ${DECOR.length}`);
