// tools/bake/bake-room-portrait.mjs — 竖版阶梯三区现代办公室（单一数据源烘焙器）
// 专为屏幕右侧竖屏停靠打造，抵消斜轴测左偏，呈 H/W ≈ 1.47 阶梯纵廊：
//   - 上段 Bay 0：窗景咖啡与沙发休闲区（茶水间）
//   - 中段 Bay 1：协作答疑枢纽（答疑台）
//   - 下段 Bay 2：集中研发工区（6 岛 24 工位，2 列 × 3 排微错位）
// 同步生成：
//   - mods/studio-office/scene-portrait.js
//   - mods/studio-office/art/light/room-portrait.svg
//   - mods/studio-office/art/dark/room-portrait.svg
// Run with: bun tools/bake/bake-room-portrait.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

// --- 核心投影与精灵契约（与横版 scene-data.js 100% 一致） ---
const T = 40;
const H = 2.2;
const WALL_H = H * T; // 88px 满高墙
const LOW_WALL_H = 24; // 剖面低墙高度（零遮挡上方空间）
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
const floorPt = (x, y) => [x * CX + y * IX, x * CY + y * IY];
const polyStr = (arr) => arr.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");

// --- 三段阶梯一体化纵廊（垂直中心线偏差仅 ±4px） ---
const BAYS = [
  { c: 0.0, i: 0.0, w: 8.8, d: 9.0 },   // Bay 0：上段 窗景咖啡与沙发休闲区
  { c: 2.2, i: 9.0, w: 9.6, d: 5.4 },   // Bay 1：中段 协作答疑枢纽
  { c: 5.4, i: 14.4, w: 9.2, d: 11.8 }, // Bay 2：下段 集中研发工区（6 岛 24 工位）
];

const FLOOR_MAX_I = 26.2;
const FLOOR_MAX_D_PX = FLOOR_MAX_I * T; // 1048

// 12 顶点顺时针阶梯外轮廓（单位：格）
const OUTLINE_TILES = [
  [0.0, 0.0],
  [8.8, 0.0],
  [8.8, 9.0],
  [11.8, 9.0],
  [11.8, 14.4],
  [14.6, 14.4],
  [14.6, 26.2],
  [5.4, 26.2],
  [5.4, 14.4],
  [2.2, 14.4],
  [2.2, 9.0],
  [0.0, 9.0],
];

// 根据地板 i（格）返回当前所在 Bay 的横向范围 [cMin, cMax]
function baySpanAtI(iVal) {
  if (iVal < 9.0) return [0.0, 8.8];
  if (iVal < 14.4) return [2.2, 11.8];
  return [5.4, 14.6];
}

// 阴影点按当前 i 夹紧到阶梯地板内部，确保零溢出
function clipShadowTile(c, i) {
  const ii = Math.max(0, Math.min(FLOOR_MAX_I, i));
  const [cMin, cMax] = baySpanAtI(ii);
  return [Math.max(cMin, Math.min(cMax, c)), ii];
}

// 计算外接盒（涵盖全部楼板、满高墙体、墙帽、外投影与顶部余量）
function computeRoomBounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [c, i] of OUTLINE_TILES) {
    const [fx, fy] = rawPt(c, i, 0);
    x0 = Math.min(x0, fx);
    x1 = Math.max(x1, fx);
    y0 = Math.min(y0, fy);
    y1 = Math.max(y1, fy);
  }
  // 满高墙顶点（Back0, Left0, Back1, Back2）
  for (const [c, i] of [
    [0, 0], [8.8, 0], [0, 9.0],
    [8.8, 9.0], [11.8, 9.0],
    [11.8, 14.4], [14.6, 14.4],
  ]) {
    const [tx, ty] = rawPt(c, i, H);
    x0 = Math.min(x0, tx);
    x1 = Math.max(x1, tx);
    y0 = Math.min(y0, ty);
    y1 = Math.max(y1, ty);
  }
  const room = [Math.floor(x0 - 24), Math.floor(y0 - 22), Math.ceil(x1 + 22), Math.ceil(y1 + 36)];
  const view = [Math.floor(x0 - 14), Math.floor(y0 - 12), Math.ceil(x1 + 12), Math.ceil(y1 + 12)];
  return { room, view };
}

const { room: ROOM_BOUNDS, view: VIEW_BOUNDS } = computeRoomBounds();
const VB_X = ROOM_BOUNDS[0];
const VB_Y = ROOM_BOUNDS[1];
const VB_W = ROOM_BOUNDS[2] - ROOM_BOUNDS[0];
const VB_H = ROOM_BOUNDS[3] - ROOM_BOUNDS[1];
const OUT_W = Math.round(VB_W * 1.5);
const OUT_H = Math.round(VB_H * 1.5);

// --- 固定精灵与人物契约（与横版 scene-data.js 逐字段一致） ---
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
// 竖版阶梯三区 LAYOUT_SPEC（单一数据源）
// =========================================================================

// --- 上段 Bay 0：窗景咖啡与沙发休闲区（茶水间） ---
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

// --- 中段 Bay 1：协作答疑枢纽（答疑台） ---
const HELP_DESK = { c: 8.98, i: 9.36 };
const HELP_SIGN = { c: 11.55, i: 9.76, z: 2.05, z0: 1.05 };
const HELP_SPOTS = [
  { c: 7.65, i: 10.65 },
  { c: 8.55, i: 11.05 },
  { c: 9.45, i: 11.35 },
  { c: 10.35, i: 11.25 },
  { c: 11.15, i: 10.85 },
];

// --- 下段 Bay 2：集中研发工区（6 岛 24 工位，2 列 × 3 排微错位） ---
const ISLANDS = [
  { c: 6.95, i: 16.45, color: 0 },
  { c: 10.65, i: 16.70, color: 1 },
  { c: 6.95, i: 20.00, color: 2 },
  { c: 10.65, i: 20.25, color: 3 },
  { c: 6.95, i: 23.55, color: 4 },
  { c: 10.65, i: 23.80, color: 5 },
];

const DESKS = ISLANDS.flatMap((is, island) => [
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 0.7 },
  { c: Number((is.c + 0.7).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 0.7 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i - 0.42).toFixed(2)), side: "far", island, sc: 2.1 },
  { c: Number((is.c + 2.1).toFixed(2)), i: Number((is.i + 1.42).toFixed(2)), side: "near", island, sc: 2.1 },
]);

// 吊灯（悬空，置于各自后墙无遮挡留白处）
const PENDANTS = [
  { c: 4.42, i: 0.20 },
  { c: 9.02, i: 9.22 },
  { c: 12.04, i: 14.62 },
];

// 家具清单（全量同步地面投影参数）
const DECOR_ITEMS = [
  // === Bay 0 · 上段休闲与咖啡吧 ===
  { s: "plant-white", c: 0.48, i: 0.72, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "bike", c: 0.90, i: 0.14, z: 0, keyOff: 0.587, shadow: { kind: "box", w: 1.60, d: 0.45, h: 0.90 } },
  { s: "snack-shelf", c: 2.85, i: 0.12, z: 0, keyOff: 0.686, shadow: { kind: "box", w: 1.60, d: 0.55, h: 1.38 } },
  { s: "drink-tap", c: 4.82, i: 0.16, z: 0, keyOff: 0.535, shadow: { kind: "box", w: 0.70, d: 0.55, h: 1.22 } },
  { s: "plant-terra", c: 8.18, i: 0.62, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.00 } },
  { s: "bar-table", c: BAR_TABLE.c, i: BAR_TABLE.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 1.08 } },
  { s: "sofa", c: SOFA.c, i: SOFA.i, z: 0, keyOff: 1.429, shadow: { kind: "box", w: 3.30, d: 0.95, h: 0.90 } },
  { s: "coffee-table", c: 3.75, i: 6.95, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.45 } },
  { s: "lamp", c: LAMP.c, i: LAMP.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.22, h: 0.82 } },
  { s: "beanbag-yellow", c: BAG_Y.c, i: BAG_Y.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-yellow-front", c: Number((BAG_Y.c - 0.42).toFixed(2)), i: Number((BAG_Y.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_Y_KEY + 0.359).toFixed(3)) },
  { s: "beanbag-blue", c: BAG_B.c, i: BAG_B.i, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.44, h: 0.40 } },
  { s: "beanbag-blue-front", c: Number((BAG_B.c - 0.42).toFixed(2)), i: Number((BAG_B.i + 0.12).toFixed(2)), z: 0, keyVal: Number((BAG_B_KEY + 0.359).toFixed(3)) },
  { s: "plant-snake", c: 0.65, i: 7.95, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },

  // === Bay 1 · 中段协作答疑枢纽 ===
  { s: "help-desk", c: HELP_DESK.c, i: HELP_DESK.i, z: 0, keyOff: 1.127, shadow: { kind: "box", w: 2.60, d: 0.75, h: 1.16 } },
  { s: "planter", c: 6.35, i: 9.65, z: 0, keyOff: 1.564, shadow: { kind: "box", w: 0.42, d: 2.15, h: 0.62 } },
  { s: "parcels", c: 2.75, i: 10.15, z: 0, keyOff: 0.683, shadow: { kind: "box", w: 0.90, d: 0.68, h: 0.82 } },
  { s: "plant-white", c: 2.85, i: 12.65, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "skateboard", c: 4.18, i: 11.98, z: 0, keyOff: 0.360, shadow: { kind: "box", w: 0.80, d: 0.30, h: 0.14 } },

  // === Bay 2 · 下段集中研发工区 ===
  { s: "standing-desk", c: 12.45, i: 14.72, z: 0, keyOff: 0.746, shadow: { kind: "box", w: 1.30, d: 0.65, h: 1.18 } },
  { s: "plant-coral", c: 14.12, i: 16.08, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.33, h: 1.02 } },
  { s: "plant-white", c: 5.95, i: 15.48, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.34, h: 1.05 } },
  { s: "cabinet", c: 5.46, i: 18.00, z: 0, keyOff: 1.146, shadow: { kind: "box", w: 0.62, d: 1.60, h: 0.98 } },
  { s: "plant-snake", c: 5.95, i: 25.35, z: 0, keyOff: 0, shadow: { kind: "cyl", r: 0.25, h: 0.95 } },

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
  barMat: { c: 0.65, i: 0.16, w: 7.55, d: 3.72 },
  loungeRug: { c: 3.82, i: 6.18, r: 2.38 },
  helpMat: { c: 6.85, i: 9.25, w: 4.70, d: 3.30 },
  devCarpet: { c: 6.12, i: 15.65, w: 8.02, d: 9.95 },
  islandPadColors: [0, 1, 2, 0, 1, 2],
};

// 全景黑框落地幕墙（Bay 0 后墙）
const WINDOWS_BAY0 = [
  { x: 18, w: 156, yTop: -82, h: 72, mullions: 3, railY: -34, seed: 301 },
  { x: 188, w: 146, yTop: -82, h: 72, mullions: 3, railY: -34, seed: 409 },
];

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

// --- 纯矢量 SVG 上下文（GPUI 禁令：严禁 filter/mask/text/clipPath/image） ---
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

function drawSlats(arr, D, xStart, xEnd, yTop, yBot) {
  arr.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="${yBot - yTop}" fill="${D ? "#141822" : "#CBBBA8"}"/>`);
  for (let x = xStart + 1; x < xEnd - 1; x += 6) {
    arr.push(`<rect x="${x}" y="${yTop}" width="3.6" height="${yBot - yTop}" fill="${D ? "#302B2A" : "#E1D2BE"}"/>`);
    arr.push(`<rect x="${x + 2.8}" y="${yTop}" width="0.8" height="${yBot - yTop}" fill="${D ? "#211E1E" : "#C0AE97"}"/>`);
  }
  arr.push(`<rect x="${xStart}" y="${yTop}" width="${xEnd - xStart}" height="1.4" fill="${D ? "#473D39" : "#EEE2D2"}" opacity="0.72"/>`);
}

// 绘制低矮建筑剖面左墙（带顶盖与前端封闭厚度）
function pushLowLeftWall(parts, ctx, c, iStart, iEnd, hWall, D, shadowInk) {
  const capW = 6;
  const pFront = rawPt(c, iEnd, 0);
  const pBack = rawPt(c, iStart, 0);
  const lenPx = (iEnd - iStart) * T;
  const gWall = ctx.lin(0, 0, lenPx, 0, D ? [["0", "#1C2332"], ["1", "#171D2A"]] : [["0", "#ECEEF2"], ["1", "#E4E7ED"]]);
  const gBase = ctx.lin(0, -4.5, 0, 0, D ? [["0", "#0F131B"], ["1", "#0A0D13"]] : [["0", "#363E4D"], ["1", "#282E3A"]]);
  parts.push(
    `<g transform="matrix(${-IX} ${-IY} 0 1 ${f(pFront[0])} ${f(pFront[1])})">` +
      `<rect x="0" y="${-hWall}" width="${f(lenPx)}" height="${hWall}" fill="${gWall}"/>` +
      `<rect x="0" y="-4.5" width="${f(lenPx)}" height="4.5" fill="${gBase}"/>` +
      `<rect x="0" y="-5.6" width="${f(lenPx)}" height="1.1" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>` +
      `</g>`,
  );
  // 外侧墙帽与前端封口（完全朝建筑外侧 -CX,-CY 展开，零遮挡内部地板！）
  const t0 = [pFront[0], pFront[1] - hWall];
  const t1 = [pBack[0], pBack[1] - hWall];
  const t0o = [t0[0] - capW * CX, t0[1] - capW * CY];
  const t1o = [t1[0] - capW * CX, t1[1] - capW * CY];
  parts.push(`<polygon points="${polyStr([t0, t1, t1o, t0o])}" fill="${D ? "#2E384D" : "#F9FAFC"}"/>`);
  parts.push(`<polyline points="${polyStr([t0, t1])}" fill="none" stroke="${D ? "#516282" : "#FFFFFF"}" stroke-opacity="${D ? "0.45" : "0.75"}" stroke-width="0.9"/>`);
  const gEdge = ctx.lin(0, -hWall, 0, 0, D ? [["0", "#232B3D"], ["1", "#1B2230"]] : [["0", "#E9ECF1"], ["1", "#DCE0E7"]]);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(t0o[0])} ${f(t0o[1] + hWall)})"><rect x="0" y="${-hWall}" width="${capW}" height="${hWall}" fill="${gEdge}"/></g>`);
}

function renderRoom(theme) {
  const ctx = new RoomCtx(theme);
  const D = ctx.dark;
  const parts = [];
  const shadowInk = D ? "#070A10" : "#3E4A5C";
  const castShadowFill = D ? "#090D14" : "#4F5A6A";
  const slabDrop = 8;

  const outlineWorld = OUTLINE_TILES.map(([c, i]) => rawPt(c, i, 0));

  // 1. 一体化阶梯外框三层柔和投影
  for (const [dy, sw] of [[23, 26], [18, 16], [13, 6]]) {
    const sPts = outlineWorld.map(([x, y]) => [x - 2, y + dy]);
    parts.push(`<polygon points="${polyStr(sPts)}" stroke="${shadowInk}" stroke-width="${sw}" stroke-linejoin="round" fill="${shadowInk}" opacity="${D ? "0.28" : "0.05"}"/>`);
  }

  // 2. 楼板厚度（3 条前缘 + 3 条右侧边，无缝包裹阶梯轮廓）
  const gSlabFront = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#1A2130"], ["1", "#131823"]] : [["0", "#C5CAD3"], ["1", "#AAB2BE"]]);
  const gSlabSide = ctx.lin(0, 0, 0, slabDrop, D ? [["0", "#151B27"], ["1", "#10141E"]] : [["0", "#B5BCC7"], ["1", "#99A2B0"]]);
  const frontEdges = [
    [0.0, 9.0, 2.2],
    [2.2, 14.4, 3.2],
    [5.4, 26.2, 9.2],
  ];
  const sideEdges = [
    [8.8, 0.0, 9.0],
    [11.8, 9.0, 5.4],
    [14.6, 14.4, 11.8],
  ];
  for (const [c, i, w] of frontEdges) {
    const [x, y] = rawPt(c, i, 0);
    parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(x)} ${f(y)})"><rect x="0" y="0" width="${f(w * T)}" height="${slabDrop}" fill="${gSlabFront}"/></g>`);
  }
  for (const [c, i, d] of sideEdges) {
    const [x, y] = rawPt(c, i + d, 0);
    parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(x)} ${f(y)})"><rect x="0" y="0" width="${f(d * T)}" height="${slabDrop}" fill="${gSlabSide}"/></g>`);
  }

  // 3. 阶梯一体化中性浅白橡木 / 深曜石橡木宽板地板底面
  const gFloor = ctx.lin(
    420, 0, -160, 820,
    D ? [["0", "#202838"], ["0.5", "#1A212E"], ["1", "#151B26"]] : [["0", "#EFECE8"], ["0.5", "#E8E4DF"], ["1", "#DFDBD5"]],
  );
  parts.push(`<polygon points="${polyStr(outlineWorld)}" fill="${gFloor}"/>`);

  // 地板局部空间（floorMat 坐标：x = c*40, y = i*40）
  const floorInner = [];

  // 3.1 精准按行裁切的错缝浅白橡木 / 深曜石木板（零溢出，零 clipPath！）
  const plankH = 20; // 1048 / 20 -> 53 rows; exact step splits at y=360 (18*20) & y=576 (28.8)
  const plankColorsLight = ["#E5E0DA", "#F3F1EE", "#DDD8D2", "#EBE8E4"];
  const plankColorsDark = ["#181F2D", "#242D3E", "#161C28", "#1D2535"];
  const randWood = mulberry32(202606);
  let woodSeamD = "";

  // 切分成严格对齐阶梯接缝的行带：Bay 0 (0..360), Bay 1 (360..576), Bay 2 (576..1048)
  const bands = [
    { y0: 0, y1: 360, rows: 18, cMin: 0.0, cMax: 8.8 },
    { y0: 360, y1: 576, rows: 10, cMin: 2.2, cMax: 11.8 },
    { y0: 576, y1: FLOOR_MAX_D_PX, rows: 22, cMin: 5.4, cMax: 14.6 },
  ];
  let globalRow = 0;
  for (const band of bands) {
    const bh = (band.y1 - band.y0) / band.rows;
    const xLo = band.cMin * T;
    const xHi = band.cMax * T;
    for (let r = 0; r < band.rows; r++) {
      const y = band.y0 + r * bh;
      let x = xLo - ((globalRow % 3) * 44) - ((globalRow % 2) * 22);
      while (x < xHi) {
        const len = 92 + Math.round(randWood() * 52);
        const sx = Math.max(xLo, x);
        const ex = Math.min(xHi, x + len);
        if (ex - sx > 1) {
          const pal = D ? plankColorsDark : plankColorsLight;
          const fill = pal[Math.floor(randWood() * pal.length)];
          const op = (0.16 + randWood() * 0.14).toFixed(2);
          floorInner.push(`<rect x="${f(sx)}" y="${f(y)}" width="${f(ex - sx)}" height="${f(bh)}" fill="${fill}" opacity="${op}"/>`);
          if (ex - sx > 42) {
            const gy = f(y + bh * (0.28 + randWood() * 0.44));
            const gl = f(Math.min(ex - sx - 16, 26 + randWood() * 32));
            const gx = f(sx + 8 + randWood() * (ex - sx - gl - 12));
            floorInner.push(`<line x1="${gx}" y1="${gy}" x2="${f(Number(gx) + Number(gl))}" y2="${gy}" stroke="${D ? "#0F141E" : "#C8C2BA"}" stroke-width="0.6" stroke-opacity="${D ? "0.28" : "0.18"}"/>`);
          }
          if (ex < xHi - 0.5) woodSeamD += `M${f(ex)} ${f(y)}V${f(y + bh)}`;
        }
        x += len;
      }
      if (globalRow > 0) woodSeamD += `M${f(xLo)} ${f(y)}H${f(xHi)}`;
      globalRow++;
    }
  }
  floorInner.push(`<path d="${woodSeamD}" fill="none" stroke="${D ? "#0D111A" : "#C7C1B8"}" stroke-width="0.65" stroke-opacity="${D ? "0.45" : "0.30"}"/>`);

  // 3.2 分区地毯 / 地垫层（100% 绑定 ZONES / ISLANDS）
  // Bay 0 咖啡吧水磨石区地垫
  const bm = ZONES.barMat;
  floorInner.push(`<rect x="${f(bm.c * T + 1.5)}" y="${f(bm.i * T + 2.2)}" width="${f(bm.w * T)}" height="${f(bm.d * T)}" rx="8" fill="${shadowInk}" opacity="${D ? "0.34" : "0.10"}"/>`);
  floorInner.push(`<rect x="${f(bm.c * T)}" y="${f(bm.i * T)}" width="${f(bm.w * T)}" height="${f(bm.d * T)}" rx="8" fill="${D ? "#1E2433" : "#E7E9ED"}"/>`);
  floorInner.push(`<rect x="${f(bm.c * T + 5)}" y="${f(bm.i * T + 5)}" width="${f(bm.w * T - 10)}" height="${f(bm.d * T - 10)}" rx="5.5" fill="none" stroke="${D ? "#2F384D" : "#CFD4DC"}" stroke-width="1.1"/>`);
  const randTer = mulberry32(4198);
  for (let k = 0; k < 28; k++) {
    const tx = f(bm.c * T + 10 + randTer() * (bm.w * T - 20));
    const ty = f(bm.i * T + 10 + randTer() * (bm.d * T - 20));
    const tc = k % 3 === 0 ? (D ? "#3D4963" : "#AAB2BE") : k % 3 === 1 ? (D ? "#33504B" : "#93ADA2") : (D ? "#574D40" : "#C4B6A4");
    floorInner.push(`<circle cx="${tx}" cy="${ty}" r="${f(1 + randTer() * 1.4)}" fill="${tc}" opacity="${D ? "0.36" : "0.35"}"/>`);
  }

  // Bay 0 净白羊毛 / 深曜石现代大圆地毯（严格落在 Bay 0 内）
  const lr = ZONES.loungeRug;
  floorInner.push(`<circle cx="${f(lr.c * T + 1.8)}" cy="${f(lr.i * T + 2.8)}" r="${f(lr.r * T)}" fill="${shadowInk}" opacity="${D ? "0.38" : "0.11"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T)}" fill="${D ? "#232B3C" : "#F2F3F5"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.90)}" fill="none" stroke="${D ? "#6F5841" : "#C8A889"}" stroke-width="3.6" stroke-opacity="${D ? "0.78" : "0.86"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.72)}" fill="none" stroke="${D ? "#38554E" : "#8CA69C"}" stroke-width="2" stroke-opacity="${D ? "0.78" : "0.82"}"/>`);
  floorInner.push(`<circle cx="${f(lr.c * T)}" cy="${f(lr.i * T)}" r="${f(lr.r * T * 0.44)}" fill="${D ? "#283144" : "#E9EBEF"}" opacity="0.65"/>`);

  // Bay 1 答疑区中性浅雾灰地垫（极克制视觉引导）
  const hm = ZONES.helpMat;
  floorInner.push(`<rect x="${f(hm.c * T)}" y="${f(hm.i * T)}" width="${f(hm.w * T)}" height="${f(hm.d * T)}" rx="9" fill="${D ? "#1C2332" : "#E8EAEE"}" opacity="${D ? "0.92" : "0.88"}"/>`);
  floorInner.push(`<rect x="${f(hm.c * T + 5)}" y="${f(hm.i * T + 5)}" width="${f(hm.w * T - 10)}" height="${f(hm.d * T - 10)}" rx="6" fill="none" stroke="${D ? "#2E384E" : "#CFD5DD"}" stroke-width="1"/>`);

  // Bay 2 左下研发大本营编织大地毯 + 6 张微色差工位子垫
  const dc = ZONES.devCarpet;
  floorInner.push(`<rect x="${f(dc.c * T + 1.8)}" y="${f(dc.i * T + 2.6)}" width="${f(dc.w * T)}" height="${f(dc.d * T)}" rx="10" fill="${shadowInk}" opacity="${D ? "0.36" : "0.11"}"/>`);
  floorInner.push(`<rect x="${f(dc.c * T)}" y="${f(dc.i * T)}" width="${f(dc.w * T)}" height="${f(dc.d * T)}" rx="10" fill="${D ? "#1B2436" : "#D8E0EA"}"/>`);
  floorInner.push(`<rect x="${f(dc.c * T + 6)}" y="${f(dc.i * T + 6)}" width="${f(dc.w * T - 12)}" height="${f(dc.d * T - 12)}" rx="7" fill="none" stroke="${D ? "#2C3952" : "#BAC6D6"}" stroke-width="1.2"/>`);

  const padPalLight = [
    { fill: "#E6D6D3", rim: "#D2B0AA" },
    { fill: "#CED8EA", rim: "#A3B7D9" },
    { fill: "#E4E0D8", rim: "#CCC4B6" },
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

  // 3.3 窗光斜射到 Bay 0 地板（严格对齐 WINDOWS_BAY0）
  const sunCol = D ? "#6BA8FF" : "#F4F9FF";
  const sunGlowOp = D ? 0.08 : 0.22;
  const sunPaneOp = D ? 0.14 : 0.34;
  for (const win of WINDOWS_BAY0) {
    const x0 = win.x, x1 = win.x + win.w, y0 = 24, y1 = 152;
    const dx = (y1 - y0) * SUN_DC_PER_DI;
    floorInner.push(`<polygon points="${f(x0)},${f(y0)} ${f(x1)},${f(y0)} ${f(x1 + dx)},${f(y1)} ${f(x0 + dx)},${f(y1)}" fill="${sunCol}" opacity="${sunGlowOp}"/>`);
    const paneW = win.w / win.mullions;
    for (let m = 0; m < win.mullions; m++) {
      const px0 = x0 + m * paneW + 3;
      const px1 = x0 + (m + 1) * paneW - 3;
      const ym = y0 + (y1 - y0) * 0.56;
      const dxT = (ym - y0 - 2) * SUN_DC_PER_DI;
      floorInner.push(`<polygon points="${f(px0)},${f(y0 + 3)} ${f(px1)},${f(y0 + 3)} ${f(px1 + dxT)},${f(ym - 2)} ${f(px0 + dxT)},${f(ym - 2)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
      const dxB0 = (ym + 3 - y0) * SUN_DC_PER_DI;
      const dxB1 = (y1 - 3 - y0) * SUN_DC_PER_DI;
      floorInner.push(`<polygon points="${f(px0 + dxB0)},${f(ym + 3)} ${f(px1 + dxB0)},${f(ym + 3)} ${f(px1 + dxB1)},${f(y1 - 3)} ${f(px0 + dxB1)},${f(y1 - 3)}" fill="${sunCol}" opacity="${sunPaneOp}"/>`);
    }
  }

  // 3.4 静态家具地面投影（全量动态烘焙 + 阶梯边界裁切）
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
    if (sh.kind === "box") shadows.push(`<polygon points="${boxShadowPoly(item.c, item.i, sh.w, sh.d, sh.h)}" fill="${castShadowFill}"/>`);
    else if (sh.kind === "cyl") shadows.push(`<polygon points="${cylShadowPoly(item.c, item.i, sh.r, sh.h)}" fill="${castShadowFill}"/>`);
  }
  floorInner.push(`<g opacity="${D ? "0.46" : "0.20"}">${shadows.join("")}</g>`);

  // 3.5 灯具暖光地池（落地灯 + 3 盏吊灯，暗色模式形成冷暖高级对比）
  const gLampPool = ctx.rad(LAMP.c * T, LAMP.i * T, D ? 128 : 90, [
    ["0", "#FFE196", D ? 0.56 : 0.22],
    ["0.45", "#FFD272", D ? 0.24 : 0.10],
    ["1", "#FFD272", 0],
  ]);
  floorInner.push(`<rect x="0" y="0" width="${f(8.8 * T)}" height="${f(9.0 * T)}" fill="${gLampPool}"/>`);

  for (const p of PENDANTS) {
    const [cMin, cMax] = baySpanAtI(p.i);
    const iBase = p.i < 9.0 ? 0 : p.i < 14.4 ? 9.0 : 14.4;
    const iEnd = p.i < 9.0 ? 9.0 : p.i < 14.4 ? 14.4 : FLOOR_MAX_I;
    const gPen = ctx.rad(p.c * T, (p.i + 0.6) * T, D ? 74 : 50, [
      ["0", "#FFE4A3", D ? 0.36 : 0.14],
      ["0.5", "#FFD77D", D ? 0.14 : 0.06],
      ["1", "#FFD77D", 0],
    ]);
    floorInner.push(`<rect x="${f(cMin * T)}" y="${f(iBase * T)}" width="${f((cMax - cMin) * T)}" height="${f((iEnd - iBase) * T)}" fill="${gPen}"/>`);
  }

  parts.push(`<g transform="matrix(${CX} ${CY} ${IX} ${IY} 0 0)">${floorInner.join("")}</g>`);

  // 地板前沿高光线
  for (const [c, i, w] of frontEdges) {
    const a = rawPt(c, i, 0);
    const b = rawPt(c + w, i, 0);
    parts.push(`<polyline points="${polyStr([a, b])}" fill="none" stroke="${D ? "#4B5B7A" : "#FFFFFF"}" stroke-opacity="${D ? "0.38" : "0.65"}" stroke-width="1"/>`);
  }

  // =====================================================================
  // 4. Bay 0 左墙（满高 88px：纯净建筑白 / 深曜石微水泥 + 两幅极简几何画 + 圆挂钟）
  // =====================================================================
  const p01 = rawPt(0.0, 9.0, 0);
  const p00 = rawPt(0.0, 0.0, 0);
  const left0W = 9.0 * T; // 360px
  const left0 = [];
  const gLeft0 = ctx.lin(0, 0, left0W, 0, D ? [["0", "#1C2332"], ["0.3", "#21293B"], ["1", "#171D2A"]] : [["0", "#ECEEF2"], ["0.3", "#F2F4F7"], ["1", "#E4E7ED"]]);
  left0.push(`<rect x="0" y="${-WALL_H}" width="${left0W}" height="${WALL_H}" fill="${gLeft0}"/>`);
  left0.push(`<path d="M120 ${-WALL_H}V0M240 ${-WALL_H}V0" fill="none" stroke="${D ? "#161C28" : "#D5DAE2"}" stroke-width="0.8"/>`);
  // 极简包豪斯画 1
  left0.push(`<rect x="77.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  left0.push(`<rect x="76" y="-72" width="26" height="34" rx="1" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  left0.push(`<rect x="77.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#3A455B" : "#F8F9FB"}"/>`);
  left0.push(`<circle cx="87.5" cy="-58.5" r="5.6" fill="${D ? "#5D82AE" : "#5D88BC"}"/>`);
  left0.push(`<path d="M80.5 -44 A8.5 8.5 0 0 1 97.5 -44 Z" fill="${D ? "#A67160" : "#D98A73"}"/>`);
  // 极简画 2
  left0.push(`<rect x="137.2" y="-70.4" width="26" height="34" rx="1" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  left0.push(`<rect x="136" y="-72" width="26" height="34" rx="1" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  left0.push(`<rect x="137.8" y="-70.2" width="22.4" height="30.4" rx="0.4" fill="${D ? "#3A455B" : "#F8F9FB"}"/>`);
  left0.push(`<circle cx="151.5" cy="-60.5" r="4.8" fill="${D ? "#B89352" : "#E5B968"}"/>`);
  left0.push(`<polygon points="137.8,-43.5 146.5,-54.5 155.5,-43.5" fill="${D ? "#4B7A6F" : "#78A091"}"/>`);
  // 极简圆挂钟
  left0.push(`<circle cx="204.8" cy="-58.8" r="8.2" fill="${shadowInk}" opacity="${D ? "0.35" : "0.14"}"/>`);
  left0.push(`<circle cx="204" cy="-60" r="8.2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  left0.push(`<circle cx="204" cy="-60" r="6.8" fill="${D ? "#47556F" : "#FAFBFD"}"/>`);
  left0.push(`<path d="M204 -60V-64.4M204 -60L207.4 -58.6" stroke="${D ? "#0D111A" : "#262D3B"}" stroke-width="1.05" stroke-linecap="round" fill="none"/>`);
  left0.push(`<circle cx="204" cy="-60" r="0.9" fill="#E06C53"/>`);
  const gBaseL0 = ctx.lin(0, -5, 0, 0, D ? [["0", "#0F131B"], ["1", "#0A0D13"]] : [["0", "#363E4D"], ["1", "#282E3A"]]);
  left0.push(`<rect x="0" y="-5" width="${left0W}" height="5" fill="${gBaseL0}"/>`);
  left0.push(`<rect x="0" y="-6.2" width="${left0W}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  const gAoL0 = ctx.lin(left0W - 30, 0, left0W, 0, [["0", shadowInk, 0], ["1", shadowInk, D ? 0.36 : 0.10]]);
  left0.push(`<rect x="${left0W - 30}" y="${-WALL_H}" width="30" height="${WALL_H}" fill="${gAoL0}"/>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(p01[0])} ${f(p01[1])})">${left0.join("")}</g>`);
  // Left0 墙帽与前端厚度
  const capW = 8;
  const tL0 = [p01[0], p01[1] - WALL_H];
  const tL1 = [p00[0], p00[1] - WALL_H];
  const tL0o = [tL0[0] - capW * CX, tL0[1] - capW * CY];
  const tL1o = [tL1[0] - capW * CX, tL1[1] - capW * CY];
  parts.push(`<polygon points="${polyStr([tL0, tL1, tL1o, tL0o])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  const gEdgeL0 = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#232B3D"], ["1", "#1C2230"]] : [["0", "#E9ECF1"], ["1", "#DCE0E7"]]);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(tL0o[0])} ${f(tL0o[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeL0}"/></g>`);

  // =====================================================================
  // 5. Bay 0 后墙（满高 88px：整排双组黑框全景落地玻璃幕墙）
  // =====================================================================
  const back0W = 8.8 * T; // 352px
  const back0 = [];
  const gBack0 = ctx.lin(0, 0, back0W, 0, D ? [["0", "#1D2434"], ["1", "#1A202E"]] : [["0", "#F3F5F8"], ["1", "#ECEFF3"]]);
  back0.push(`<rect x="0" y="${-WALL_H}" width="${back0W}" height="${WALL_H}" fill="${gBack0}"/>`);
  for (const win of WINDOWS_BAY0) {
    const { x, w, yTop, h, mullions, railY, seed } = win;
    const yBot = yTop + h;
    const gSky = ctx.lin(0, yTop, 0, yBot, D ? [["0", "#070C17"], ["0.55", "#0E182B"], ["1", "#15233D"]] : [["0", "#94C4EB"], ["0.6", "#CBE2F5"], ["1", "#EAF3FB"]]);
    back0.push(`<rect x="${x - 2.5}" y="${yTop - 2.5}" width="${w + 5}" height="${h + 5}" rx="1.2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    back0.push(`<rect x="${x}" y="${yTop}" width="${w}" height="${h}" fill="${gSky}"/>`);
    const rw = mulberry32(seed);
    if (D) {
      for (let s = 0; s < 9; s++) {
        back0.push(`<circle cx="${f(x + 8 + rw() * (w - 16))}" cy="${f(yTop + 6 + rw() * 24)}" r="${f(0.5 + rw() * 0.7)}" fill="#E2EEFF" opacity="${(0.32 + rw() * 0.50).toFixed(2)}"/>`);
      }
      if (seed === 301) {
        back0.push(`<circle cx="${x + 118}" cy="${yTop + 17}" r="5.5" fill="#FFF0C2" opacity="0.92"/>`);
        back0.push(`<circle cx="${x + 120.5}" cy="${yTop + 15.8}" r="4.8" fill="#0B1222"/>`);
      }
    } else {
      const cxC = x + (seed === 301 ? 104 : 62);
      back0.push(`<g fill="#FFFFFF" opacity="0.94"><ellipse cx="${cxC}" cy="${yTop + 15}" rx="11" ry="3.6"/><ellipse cx="${cxC - 4}" cy="${yTop + 12.6}" rx="5.5" ry="3.2"/><ellipse cx="${cxC + 5}" cy="${yTop + 13.4}" rx="4.5" ry="2.6"/></g>`);
    }
    let bx = x + 3;
    while (bx < x + w - 8) {
      const bw = 9 + Math.round(rw() * 13);
      const bh = 16 + Math.round(rw() * 24);
      const drawW = Math.min(bw, x + w - 2 - bx);
      if (drawW > 5) {
        back0.push(`<rect x="${bx}" y="${yBot - bh}" width="${drawW}" height="${bh}" rx="0.6" fill="${D ? (rw() > 0.5 ? "#0D1526" : "#121E36") : (rw() > 0.5 ? "#A4C4DC" : "#BBD4E6")}" opacity="${D ? "0.95" : "0.78"}"/>`);
        if (D) {
          for (let wy = yBot - bh + 4; wy < yBot - 5; wy += 5) {
            for (let wx = bx + 2; wx < bx + drawW - 2; wx += 4) {
              if (rw() > 0.62) {
                back0.push(`<rect x="${wx}" y="${wy}" width="1.8" height="2" rx="0.3" fill="${rw() > 0.25 ? "#FFE099" : "#7DD3FC"}" opacity="${(0.55 + rw() * 0.4).toFixed(2)}"/>`);
              }
            }
          }
        }
      }
      bx += bw + 2 + Math.round(rw() * 4);
    }
    back0.push(`<ellipse cx="${x + 26}" cy="${yBot}" rx="20" ry="10" fill="${D ? "#13262E" : "#80B68F"}"/>`);
    back0.push(`<ellipse cx="${x + w - 24}" cy="${yBot}" rx="17" ry="9" fill="${D ? "#0F1F26" : "#6DA57D"}"/>`);
    back0.push(`<polygon points="${x + 14},${yTop} ${x + 36},${yTop} ${x + 10},${yBot} ${x},${yBot} ${x},${yTop + 26}" fill="${D ? "#7DD3FC" : "#FFFFFF"}" opacity="${D ? "0.06" : "0.24"}"/>`);
    const paneW = w / mullions;
    for (let m = 1; m < mullions; m++) {
      back0.push(`<rect x="${f(x + m * paneW - 0.9)}" y="${yTop}" width="1.8" height="${h}" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    }
    back0.push(`<rect x="${x}" y="${railY}" width="${w}" height="1.8" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
    back0.push(`<rect x="${x - 4}" y="${yBot + 2.5}" width="${w + 8}" height="2.4" rx="0.5" fill="${D ? "#333E54" : "#FAFBFD"}"/>`);
  }
  const gBaseB0 = ctx.lin(0, -5, 0, 0, D ? [["0", "#0F131B"], ["1", "#0A0D13"]] : [["0", "#363E4D"], ["1", "#282E3A"]]);
  back0.push(`<rect x="0" y="-5" width="${back0W}" height="5" fill="${gBaseB0}"/>`);
  back0.push(`<rect x="0" y="-6.2" width="${back0W}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  const gAoB0 = ctx.lin(0, 0, 30, 0, [["0", shadowInk, D ? 0.36 : 0.10], ["1", shadowInk, 0]]);
  back0.push(`<rect x="0" y="${-WALL_H}" width="30" height="${WALL_H}" fill="${gAoB0}"/>`);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 0 0)">${back0.join("")}</g>`);
  // Back0 顶盖与右侧厚度
  const p10 = rawPt(8.8, 0.0, 0);
  const tB0 = [0, -WALL_H];
  const tB1 = [p10[0], p10[1] - WALL_H];
  const tB1o = [tB1[0] - capW * IX, tB1[1] - capW * IY];
  parts.push(`<polygon points="${polyStr([tB0, tB1, tB1o, tL1o])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  const gEdgeR = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#262E41"], ["1", "#1D2433"]] : [["0", "#EEF0F4"], ["1", "#DFE3EA"]]);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(tB1[0])} ${f(tB1[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeR}"/></g>`);

  // =====================================================================
  // 6. Bay 1 后墙（i=9.0, c=8.8..11.8, 满高 88px：浅橡木/烟熏胡桃竖格栅 + 现代监控屏）
  //    背靠中央 C 位协作「答疑台」help-desk
  // =====================================================================
  const b1Origin = rawPt(8.8, 9.0, 0);
  const b1W = 3.0 * T; // 120px
  const back1 = [];
  const gBack1 = ctx.lin(0, 0, b1W, 0, D ? [["0", "#1D2434"], ["1", "#222A3C"]] : [["0", "#F3F5F8"], ["1", "#ECEFF3"]]);
  back1.push(`<rect x="0" y="${-WALL_H}" width="${b1W}" height="${WALL_H}" fill="${gBack1}"/>`);
  drawSlats(back1, D, 10, b1W - 10, -84, -5);
  // 居中数据监控大屏
  back1.push(`<rect x="18" y="-76" width="84" height="32" rx="2" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  back1.push(`<rect x="20.5" y="-73.5" width="79" height="27" rx="1" fill="${D ? "#0E1729" : "#182132"}"/>`);
  back1.push(`<path d="M36.3 -73.5V-46.5M52.1 -73.5V-46.5M67.9 -73.5V-46.5M83.7 -73.5V-46.5M20.5 -64.5H99.5M20.5 -55.5H99.5" fill="none" stroke="${D ? "#1D2E4D" : "#283754"}" stroke-width="0.65"/>`);
  back1.push(`<polyline points="25.5,-54 32,-58.5 39,-55.5 46,-62.5 53,-66" fill="none" stroke="#34D399" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
  back1.push(`<circle cx="25.5" cy="-54" r="1.1" fill="#34D399"/><circle cx="39" cy="-55.5" r="1.1" fill="#34D399"/><circle cx="53" cy="-66" r="1.1" fill="#34D399"/>`);
  back1.push(`<rect x="60" y="-57" width="3.2" height="6" rx="0.4" fill="#38BDF8"/>`);
  back1.push(`<rect x="65" y="-61" width="3.2" height="10" rx="0.4" fill="#38BDF8"/>`);
  back1.push(`<rect x="70" y="-59" width="3.2" height="8" rx="0.4" fill="#FB923C"/>`);
  back1.push(`<rect x="75" y="-64" width="3.2" height="13" rx="0.4" fill="#38BDF8"/>`);
  back1.push(`<rect x="80" y="-67" width="3.2" height="16" rx="0.4" fill="#34D399"/>`);
  back1.push(`<circle cx="90" cy="-60" r="6" fill="none" stroke="#FB923C" stroke-width="2.6" stroke-dasharray="21 17" transform="rotate(-90 90 -60)"/>`);
  back1.push(`<circle cx="90" cy="-60" r="6" fill="none" stroke="#34D399" stroke-width="2.6" stroke-dasharray="10 28" stroke-dashoffset="-21" transform="rotate(-90 90 -60)"/>`);
  // 轨道射灯
  back1.push(`<rect x="8" y="-85.5" width="${b1W - 16}" height="1.6" rx="0.6" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  for (const lx of [26, 60, 94]) {
    back1.push(`<g transform="translate(${lx} -85) rotate(-18)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#222938" : "#5B6475"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0D111A" : "#262D3B"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF3CE"}"/></g>`);
  }
  if (D) {
    const gW1 = ctx.rad(20, -56, 48, [["0", "#FFE296", 0.22], ["0.55", "#FFD47A", 0.07], ["1", "#FFD47A", 0]]);
    back1.push(`<rect x="0" y="${-WALL_H}" width="${b1W}" height="${WALL_H}" fill="${gW1}"/>`);
  }
  back1.push(`<rect x="0" y="-5" width="${b1W}" height="5" fill="${gBaseB0}"/>`);
  back1.push(`<rect x="0" y="-6.2" width="${b1W}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(b1Origin[0])} ${f(b1Origin[1])})">${back1.join("")}</g>`);
  // Back1 顶盖与右侧厚度、左侧端封
  const b1R = rawPt(11.8, 9.0, 0);
  const tB1L = [b1Origin[0], b1Origin[1] - WALL_H];
  const tB1R = [b1R[0], b1R[1] - WALL_H];
  const tB1Lo = [tB1L[0] - capW * IX, tB1L[1] - capW * IY];
  const tB1Ro = [tB1R[0] - capW * IX, tB1R[1] - capW * IY];
  parts.push(`<polygon points="${polyStr([tB1L, tB1R, tB1Ro, tB1Lo])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(tB1R[0])} ${f(tB1R[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeR}"/></g>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(b1Origin[0])} ${f(b1Origin[1])})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeL0}"/></g>`);

  // =====================================================================
  // 7. Bay 1 左剖面矮墙（24px 高，零遮挡上方 Bay 0 地板与绿植）
  // =====================================================================
  pushLowLeftWall(parts, ctx, 2.2, 9.0, 14.4, LOW_WALL_H, D, shadowInk);

  // =====================================================================
  // 8. Bay 2 后墙（i=14.4, c=11.8..14.6, 满高 88px：纯净建筑白 / 深曜石微水泥 + 敏捷看板）
  // =====================================================================
  const b2Origin = rawPt(11.8, 14.4, 0);
  const b2W = 2.8 * T; // 112px
  const back2 = [];
  const gBack2 = ctx.lin(0, 0, b2W, 0, D ? [["0", "#1D2434"], ["1", "#1A202E"]] : [["0", "#F3F5F8"], ["1", "#ECEFF3"]]);
  back2.push(`<rect x="0" y="${-WALL_H}" width="${b2W}" height="${WALL_H}" fill="${gBack2}"/>`);
  // 极简磁吸敏捷看板
  back2.push(`<rect x="23" y="-73.8" width="66" height="36" rx="1.4" fill="${shadowInk}" opacity="${D ? "0.32" : "0.12"}"/>`);
  back2.push(`<rect x="22" y="-75" width="66" height="36" rx="1.4" fill="${D ? "#252F42" : "#3E4756"}"/>`);
  back2.push(`<rect x="24" y="-73" width="62" height="32" rx="0.7" fill="${D ? "#3D4961" : "#F8F9FB"}"/>`);
  back2.push(`<path d="M44.7 -73V-44M65.3 -73V-44" fill="none" stroke="${D ? "#2D384C" : "#D3D9E2"}" stroke-width="0.75"/>`);
  back2.push(`<rect x="26" y="-70.8" width="16" height="3" rx="0.7" fill="${D ? "#38BDF8" : "#2563EB"}"/>`);
  back2.push(`<rect x="47" y="-70.8" width="16" height="3" rx="0.7" fill="${D ? "#B89348" : "#E3BA5D"}"/>`);
  back2.push(`<rect x="68" y="-70.8" width="16" height="3" rx="0.7" fill="${D ? "#3B9C7B" : "#10B981"}"/>`);
  for (const [nx, ny, nc] of [
    [27, -65, D ? "#5C89B5" : "#BFDBFE"], [35.5, -65, D ? "#B89F58" : "#FDE68A"], [27, -56, D ? "#B89F58" : "#FDE68A"],
    [48, -65, D ? "#5B9B7E" : "#A7F3D0"], [56.5, -65, D ? "#A87082" : "#FECDD3"], [48, -56, D ? "#5C89B5" : "#BFDBFE"],
    [69, -65, D ? "#5B9B7E" : "#A7F3D0"], [69, -56, D ? "#5B9B7E" : "#A7F3D0"],
  ]) {
    back2.push(`<rect x="${nx}" y="${ny}" width="6.5" height="6.5" rx="0.5" fill="${nc}"/>`);
  }
  back2.push(`<rect x="25" y="-42.5" width="60" height="1.6" rx="0.5" fill="${D ? "#1E2636" : "#5D6677"}"/>`);
  // 轨道射灯
  back2.push(`<rect x="10" y="-85.5" width="${b2W - 20}" height="1.6" rx="0.6" fill="${D ? "#0D111A" : "#262D3B"}"/>`);
  for (const lx of [28, 56, 84]) {
    back2.push(`<g transform="translate(${lx} -85) rotate(-18)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#222938" : "#5B6475"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0D111A" : "#262D3B"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF3CE"}"/></g>`);
  }
  if (D) {
    const gW2 = ctx.rad(16, -56, 48, [["0", "#FFE296", 0.22], ["0.55", "#FFD47A", 0.07], ["1", "#FFD47A", 0]]);
    back2.push(`<rect x="0" y="${-WALL_H}" width="${b2W}" height="${WALL_H}" fill="${gW2}"/>`);
  }
  back2.push(`<rect x="0" y="-5" width="${b2W}" height="5" fill="${gBaseB0}"/>`);
  back2.push(`<rect x="0" y="-6.2" width="${b2W}" height="1.2" fill="${shadowInk}" opacity="${D ? "0.28" : "0.12"}"/>`);
  parts.push(`<g transform="matrix(${CX} ${CY} 0 1 ${f(b2Origin[0])} ${f(b2Origin[1])})">${back2.join("")}</g>`);
  // Back2 顶盖与右侧厚度、左侧端封
  const b2R = rawPt(14.6, 14.4, 0);
  const tB2L = [b2Origin[0], b2Origin[1] - WALL_H];
  const tB2R = [b2R[0], b2R[1] - WALL_H];
  const tB2Lo = [tB2L[0] - capW * IX, tB2L[1] - capW * IY];
  const tB2Ro = [tB2R[0] - capW * IX, tB2R[1] - capW * IY];
  parts.push(`<polygon points="${polyStr([tB2L, tB2R, tB2Ro, tB2Lo])}" fill="${D ? "#2B3447" : "#F8F9FB"}"/>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(tB2R[0])} ${f(tB2R[1] + WALL_H)})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeR}"/></g>`);
  parts.push(`<g transform="matrix(${-IX} ${-IY} 0 1 ${f(b2Origin[0])} ${f(b2Origin[1])})"><rect x="0" y="${-WALL_H}" width="${capW}" height="${WALL_H}" fill="${gEdgeL0}"/></g>`);

  // =====================================================================
  // 9. Bay 2 左剖面矮墙（24px 高，零遮挡上方 Bay 1 绿植与平衡车）
  // =====================================================================
  pushLowLeftWall(parts, ctx, 5.4, 14.4, 26.2, LOW_WALL_H, D, shadowInk);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VB_X} ${VB_Y} ${VB_W} ${VB_H}" width="${OUT_W}" height="${OUT_H}"><defs>${ctx.defs.join("")}</defs>${parts.join("")}</svg>`;
}

// --- 组装并写出 scene-portrait.js 与亮/暗双套 room-portrait.svg ---
const scenePortrait = {
  T,
  H,
  roomSprite: "room-portrait",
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
  join(ROOT, "mods/studio-office/scene-portrait.js"),
  `// Generated by tools/bake/bake-room-portrait.mjs. Do not edit.\nexport default ${JSON.stringify(scenePortrait)};\n`,
  "utf8",
);
writeFileSync(join(ROOT, "mods/studio-office/art/light/room-portrait.svg"), renderRoom("light"), "utf8");
writeFileSync(join(ROOT, "mods/studio-office/art/dark/room-portrait.svg"), renderRoom("dark"), "utf8");

console.log(`BAKED portrait stepped office & scene-portrait.js`);
console.log(`  room: ${JSON.stringify(ROOM_BOUNDS)} (viewBox: "${VB_X} ${VB_Y} ${VB_W} ${VB_H}", ${OUT_W}x${OUT_H}, H/W=${(VB_H / VB_W).toFixed(3)})`);
console.log(`  keep: ${JSON.stringify(KEEP_BOUNDS)}`);
console.log(`  islands: ${ISLANDS.length}, desks: ${DESKS.length}, help.spots: ${HELP_SPOTS.length}, lounge.stand: ${LOUNGE_STAND.length}, lounge.seats: ${LOUNGE_SEATS.length}, decor: ${DECOR.length}`);
