// tools/bake/bake-ortho-rooms.mjs — 0° 横平竖直整片正交 2.5D 现代大平层统一烘焙器
// 同步生成 3 套整片矩形场景数据与亮/暗 6 张纯净纯矢量 SVG 底图：
//   - room / scene-data.js           (标准悬浮小窗 PiP，W/H ≈ 2.01)
//   - room-portrait / scene-portrait.js (右侧整片竖矩形，H/W ≈ 1.55)
//   - room-wide / scene-wide.js         (底部整片超宽矩形，W/H ≈ 4.21)
// Run with: bun tools/bake/bake-ortho-rooms.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { toDarkHex } from "./color.mjs";

const ROOT = resolve(import.meta.dir, "../..");

// --- 0° 正交 2.5D 共享契约（与正交道具/人物严格一致） ---
const T = 40;
const H = 2.2;
const WALL_H = 88;
const SIDE_W = 12;
const SLAB_H = 10;
const IW = 2.8;
const ID = 1.2;

const PROJ = {
  azimuth: 0,
  cx: 48,
  cy: 0,
  ix: 0,
  iy: 32,
  dc: 0,
  di: 1.0,
};

const PEOPLE_BOX = [-27, -76, 30, 16];
const HEAD_METRICS = { stand: 53, sit: 53, seat: 37, top: 67 };
const BODY_BOXES = {
  sit: [[-17, -74, 20, -44], [-15, -44, 15, -24], [-11, -24, 11, -15]],
  back: [[-17, -74, 20, -44], [-15, -44, 15, -24], [-13, -24, 13, -15]],
  wave: [[-17, -74, 21, -44], [-16, -44, 18, -24], [-16, -24, 11, 1]],
  cheer: [[-17, -74, 22, -44], [-18, -44, 18, -24], [-18, -24, 11, 1]],
  stand: [[-17, -74, 20, -44], [-16, -44, 16, -24], [-16, -24, 16, 1]],
  cup: [[-15, -58, 19, -44], [-17, -44, 20, -24], [-15, -24, 16, 12]],
};
const POSES = ["sit", "back", "wave", "cheer", "stand", "cup"];

const ORTHO_SPRITES = {
  "island-0": [-8, -56, 144, 44], "island-1": [-8, -56, 144, 44], "island-2": [-8, -56, 144, 44],
  "island-3": [-8, -56, 144, 44], "island-4": [-8, -56, 144, 44], "island-5": [-8, -56, 144, 44],
  "island-idle": [-8, -56, 144, 44], "screen-on": [-18, -32, 18, 8],
  "chair-far": [-18, -46, 18, 12], "chair-seat": [-16, -22, 16, 14], "chair-back-near": [-17, -42, 17, 6],
  "help-desk": [-8, -64, 134, 40], "sofa": [-8, -50, 162, 42], "coffee-table": [-38, -28, 38, 22],
  "beanbag-yellow": [-26, -24, 26, 20], "beanbag-yellow-front": [-26, -12, 26, 20],
  "beanbag-blue": [-26, -24, 26, 20], "beanbag-blue-front": [-26, -12, 26, 20],
  "drink-tap": [-24, -64, 24, 22], "snack-shelf": [-44, -76, 44, 22], "bar-table": [-26, -62, 26, 20],
  "lamp": [-46, -118, 46, 14], "parcels": [-28, -38, 28, 20], "skateboard": [-26, -18, 26, 16],
  "standing-desk": [-36, -54, 36, 20], "cabinet": [-26, -52, 26, 22], "planter": [-14, -54, 14, 54],
  "bike": [-42, -52, 42, 16], "pendant": [-18, -88, 18, 14],
  "plant-white": [-28, -68, 28, 14], "plant-terra": [-26, -64, 26, 14],
  "plant-coral": [-26, -64, 26, 14], "plant-snake": [-16, -54, 16, 12], "ping-pong": [-64, -44, 64, 36],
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

const f = (n) => Number(n.toFixed(2));
const r3 = (n) => Number(n.toFixed(3));
const rawPt = (c, i, z = 0) => [c * PROJ.cx, i * PROJ.iy - z * T];

// 自动由 ISLANDS 推导全部 24 工位（严格遵守共享契约偏移）
function makeDesks(islands) {
  return islands.flatMap((is, island) => [
    { c: r3(is.c + 0.72), i: r3(is.i - 0.15), side: "far",  island, sc: 0.72 },
    { c: r3(is.c + 0.72), i: r3(is.i + 1.48), side: "near", island, sc: 0.72 },
    { c: r3(is.c + 2.08), i: r3(is.i - 0.15), side: "far",  island, sc: 2.08 },
    { c: r3(is.c + 2.08), i: r3(is.i + 1.48), side: "near", island, sc: 2.08 },
  ]);
}

function makeSofaSeats(sc, si) {
  return [
    { c: r3(sc + 0.65), i: r3(si + 0.62), z: 0.41, key: r3(si + 0.65) },
    { c: r3(sc + 1.60), i: r3(si + 0.62), z: 0.41, key: r3(si + 0.66) },
    { c: r3(sc + 2.55), i: r3(si + 0.62), z: 0.41, key: r3(si + 0.67) },
  ];
}

function makeBagDecor(color, bc, bi) {
  return [
    { s: `beanbag-${color}`, c: bc, i: bi, z: 0, key: r3(bi), sh: { k: "ell", rx: 22, ry: 11 } },
    { s: `beanbag-${color}-front`, c: bc, i: bi, z: 0, key: r3(bi + 0.36) },
  ];
}

function computeKeep(desks, helpSpots, stand, seats, signs, viewBounds) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (c, i, z, isSeat) => {
    const [x, y] = rawPt(c, i, z);
    const headTop = isSeat ? HEAD_METRICS.seat + 30 : HEAD_METRICS.top;
    minX = Math.min(minX, x - 26);
    maxX = Math.max(maxX, x + 28);
    minY = Math.min(minY, y - headTop - 16);
    maxY = Math.max(maxY, y + 14);
  };
  for (const d of desks) expand(d.c, d.i, 0, false);
  for (const sp of helpSpots) expand(sp.c, sp.i, 0, false);
  for (const sp of stand) expand(sp.c, sp.i, 0, false);
  for (const sp of seats) expand(sp.c, sp.i, sp.z, true);
  for (const sg of signs) {
    const [x, y] = rawPt(sg.c, sg.i, sg.z);
    minX = Math.min(minX, x - 34);
    maxX = Math.max(maxX, x + 44);
    minY = Math.min(minY, y - 22);
  }
  return [
    Math.floor(Math.max(viewBounds[0], minX)),
    Math.floor(Math.max(viewBounds[1], minY)),
    Math.ceil(Math.min(viewBounds[2], maxX)),
    Math.ceil(Math.min(viewBounds[3], maxY)),
  ];
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =========================================================================
// 三套 0° 整片矩形大平层布局规范
// =========================================================================

// 1. 底部整片超宽矩形 room-wide (33.6 × 7.8 格，W/H ≈ 4.21)
function specWide() {
  const cols = 33.6, rows = 7.8;
  const islands = [
    { c: 8.10,  i: 4.10, color: 0 },
    { c: 11.45, i: 4.10, color: 1 },
    { c: 14.80, i: 4.10, color: 2 },
    { c: 18.15, i: 4.10, color: 3 },
    { c: 21.50, i: 4.10, color: 4 },
    { c: 24.85, i: 4.10, color: 5 },
  ];
  const sofa = { c: 1.55, i: 4.15 };
  const bagY = { c: 1.40, i: 6.22 };
  const bagB = { c: 5.20, i: 6.18 };
  const lamp = { c: 6.62, i: 5.55 };
  const pendants = [
    { c: 4.15, i: 0.12 },
    { c: 16.55, i: 0.12 },
    { c: 27.60, i: 0.12 },
  ];
  const helpSign = { c: 32.55, i: 0.42, z: 1.95, z0: 0.95 };
  const loungeSign = { c: 5.45, i: 0.42, z: 1.95, z0: 0.95 };
  const helpSpots = [
    { c: 29.20, i: 2.55 },
    { c: 30.10, i: 2.98 },
    { c: 31.00, i: 3.16 },
    { c: 31.90, i: 2.98 },
    { c: 32.78, i: 2.55 },
  ];
  const loungeStand = [
    { c: 5.30, i: 2.22 },
    { c: 6.02, i: 2.50 },
    { c: 6.78, i: 2.46 },
    { c: 7.48, i: 2.14 },
  ];
  const seats = [
    ...makeSofaSeats(sofa.c, sofa.i),
    { c: bagY.c, i: bagY.i, z: 0.34, key: r3(bagY.i + 0.02) },
    { c: bagB.c, i: bagB.i, z: 0.34, key: r3(bagB.i + 0.02) },
  ];
  const decor = [
    // 左区 · 茶水间与沙发休闲区
    { s: "plant-white", c: 0.55, i: 0.85, z: 0, key: 0.85, sh: { k: "ell", rx: 20, ry: 8 } },
    { s: "bike", c: 1.55, i: 0.44, z: 0, key: 0.44, sh: { k: "box", w: 72, h: 12 } },
    { s: "snack-shelf", c: 3.25, i: 0.42, z: 0, key: 0.42, sh: { k: "box", w: 78, h: 18 } },
    { s: "drink-tap", c: 4.78, i: 0.46, z: 0, key: 0.46, sh: { k: "box", w: 38, h: 16 } },
    { s: "bar-table", c: 6.38, i: 1.38, z: 0, key: 1.38, sh: { k: "ell", rx: 22, ry: 10 } },
    { s: "sofa", c: sofa.c, i: sofa.i, z: 0, key: r3(sofa.i + 0.40), sh: { k: "box", xOff: -4, w: 164, h: 36 } },
    { s: "coffee-table", c: 3.28, i: 5.95, z: 0, key: 5.95, sh: { k: "ell", rx: 34, ry: 14 } },
    { s: "lamp", c: lamp.c, i: lamp.i, z: 0, key: lamp.i, sh: { k: "ell", rx: 14, ry: 7 } },
    ...makeBagDecor("yellow", bagY.c, bagY.i),
    ...makeBagDecor("blue", bagB.c, bagB.i),
    { s: "plant-snake", c: 0.52, i: 6.85, z: 0, key: 6.85, sh: { k: "ell", rx: 14, ry: 6 } },
    // 中区 · 研发后墙配饰
    { s: "plant-coral", c: 9.05, i: 0.78, z: 0, key: 0.78, sh: { k: "ell", rx: 18, ry: 8 } },
    { s: "standing-desk", c: 11.45, i: 0.55, z: 0, key: 0.55, sh: { k: "box", w: 66, h: 16 } },
    { s: "cabinet", c: 14.35, i: 0.58, z: 0, key: 0.58, sh: { k: "box", w: 46, h: 18 } },
    { s: "plant-white", c: 19.65, i: 0.78, z: 0, key: 0.78, sh: { k: "ell", rx: 20, ry: 8 } },
    { s: "plant-terra", c: 25.35, i: 0.78, z: 0, key: 0.78, sh: { k: "ell", rx: 18, ry: 8 } },
    // 右区 · 答疑台与通勤角
    { s: "help-desk", c: 29.75, i: 0.65, z: 0, key: 1.05, sh: { k: "box", xOff: -4, w: 136, h: 34 } },
    { s: "planter", c: 28.45, i: 3.95, z: 0, key: 4.55, sh: { k: "box", w: 22, h: 92 } },
    { s: "plant-snake", c: 33.05, i: 0.80, z: 0, key: 0.80, sh: { k: "ell", rx: 14, ry: 6 } },
    { s: "parcels", c: 32.15, i: 6.25, z: 0, key: 6.25, sh: { k: "box", w: 48, h: 18 } },
    { s: "skateboard", c: 29.95, i: 6.40, z: 0, key: 6.40, sh: { k: "box", w: 44, h: 12 } },
    // 悬空吊灯（顶线严丝合缝垂自天花板 y=-88）
    ...pendants.map((p) => ({ s: "pendant", c: p.c, i: p.i, z: 0, key: 0.12 })),
  ];
  return {
    outData: "mods/studio-office/scene-wide.js",
    roomSprite: "room-wide",
    cols, rows,
    pad: [18, 18, 18, 22],
    islands, desks: makeDesks(islands),
    help: { sign: helpSign, spots: helpSpots },
    lounge: { sign: loungeSign, stand: loungeStand, seats },
    decor,
    lamp, pendants,
    zones: {
      barMats: [{ c: 0.30, i: 0.18, w: 7.42, d: 2.65 }],
      rugs: [{ c: 3.55, i: 5.15, rx: 132, ry: 64 }],
      devCarpets: [{ c: 7.92, i: 3.20, w: 20.15, d: 3.45 }],
      helpMats: [{ c: 28.65, i: 0.25, w: 4.65, d: 3.50 }],
      padColors: [0, 1, 2, 0, 1, 2],
    },
    wallFeatures: [
      { kind: "window", x: 34,  w: 224, seed: 101, mullions: 4 },
      { kind: "window", x: 424, w: 266, seed: 203, mullions: 5 },
      { kind: "board",  x: 734, w: 112 },
      { kind: "screen", x: 876, w: 112 },
      { kind: "window", x: 1020, w: 260, seed: 307, mullions: 5 },
      { kind: "slats",  x: 1330, w: 248 },
      { kind: "logo",   x: 1454, y: -58, scale: 1.10 },
      { kind: "track",  x: 724, w: 274 },
      { kind: "track",  x: 1334, w: 242 },
    ],
  };
}

// 2. 右侧整片竖矩形 room-portrait (9.6 × 21.4 格，H/W ≈ 1.66)
function specPortrait() {
  const cols = 9.6, rows = 21.4;
  const islands = [
    { c: 1.05, i: 13.85, color: 0 },
    { c: 4.95, i: 13.85, color: 1 },
    { c: 1.05, i: 16.45, color: 2 },
    { c: 4.95, i: 16.45, color: 3 },
    { c: 1.05, i: 19.05, color: 4 },
    { c: 4.95, i: 19.05, color: 5 },
  ];
  const sofa = { c: 1.85, i: 3.85 };
  const bagY = { c: 1.55, i: 5.82 };
  const bagB = { c: 5.55, i: 5.78 };
  const lamp = { c: 7.65, i: 4.72 };
  const pendants = [
    { c: 4.80, i: 0.12 },
  ];
  const helpSign = { c: 7.35, i: 9.45, z: 1.95, z0: 0.95 };
  const loungeSign = { c: 6.40, i: 0.42, z: 1.95, z0: 0.95 };
  const helpSpots = [
    { c: 2.95, i: 11.30 },
    { c: 4.00, i: 11.68 },
    { c: 5.05, i: 11.80 },
    { c: 6.10, i: 11.68 },
    { c: 7.15, i: 11.30 },
  ];
  const loungeStand = [
    { c: 6.10, i: 2.30 },
    { c: 6.86, i: 2.58 },
    { c: 7.64, i: 2.54 },
    { c: 8.38, i: 2.20 },
  ];
  const seats = [
    ...makeSofaSeats(sofa.c, sofa.i),
    { c: bagY.c, i: bagY.i, z: 0.34, key: r3(bagY.i + 0.02) },
    { c: bagB.c, i: bagB.i, z: 0.34, key: r3(bagB.i + 0.02) },
  ];
  const decor = [
    // 上段 · 窗景茶水间与沙发休闲区
    { s: "plant-white", c: 0.55, i: 0.85, z: 0, key: 0.85, sh: { k: "ell", rx: 20, ry: 8 } },
    { s: "bike", c: 1.65, i: 0.42, z: 0, key: 0.42, sh: { k: "box", w: 72, h: 12 } },
    { s: "snack-shelf", c: 3.60, i: 0.42, z: 0, key: 0.42, sh: { k: "box", w: 78, h: 18 } },
    { s: "drink-tap", c: 5.30, i: 0.46, z: 0, key: 0.46, sh: { k: "box", w: 38, h: 16 } },
    { s: "bar-table", c: 7.40, i: 1.40, z: 0, key: 1.40, sh: { k: "ell", rx: 22, ry: 10 } },
    { s: "plant-terra", c: 8.95, i: 0.82, z: 0, key: 0.82, sh: { k: "ell", rx: 18, ry: 8 } },
    { s: "sofa", c: sofa.c, i: sofa.i, z: 0, key: r3(sofa.i + 0.40), sh: { k: "box", xOff: -4, w: 164, h: 36 } },
    { s: "coffee-table", c: 3.62, i: 5.56, z: 0, key: 5.56, sh: { k: "ell", rx: 34, ry: 14 } },
    { s: "lamp", c: lamp.c, i: lamp.i, z: 0, key: lamp.i, sh: { k: "ell", rx: 14, ry: 7 } },
    ...makeBagDecor("yellow", bagY.c, bagY.i),
    ...makeBagDecor("blue", bagB.c, bagB.i),
    { s: "plant-snake", c: 0.55, i: 6.02, z: 0, key: 6.02, sh: { k: "ell", rx: 14, ry: 6 } },
    // 中段 · 公司 LOGO 形象墙与协作答疑枢纽（形象墙完整露在 help-desk 上方！）
    { s: "planter", c: 1.45, i: 9.40, z: 0, key: 10.00, sh: { k: "box", w: 22, h: 92 } },
    { s: "help-desk", c: 3.70, i: 9.96, z: 0, key: 10.36, sh: { k: "box", xOff: -4, w: 136, h: 34 } },
    { s: "parcels", c: 0.72, i: 11.00, z: 0, key: 11.00, sh: { k: "box", w: 48, h: 18 } },
    { s: "skateboard", c: 8.48, i: 10.70, z: 0, key: 10.70, sh: { k: "box", w: 44, h: 12 } },
    // 下段 · 研发工区（2 列 × 3 排 6 岛 24 工位）
    { s: "plant-white", c: 8.90, i: 13.80, z: 0, key: 13.80, sh: { k: "ell", rx: 20, ry: 8 } },
    { s: "cabinet", c: 8.88, i: 16.50, z: 0, key: 16.50, sh: { k: "box", w: 46, h: 18 } },
    { s: "plant-coral", c: 8.90, i: 19.20, z: 0, key: 19.20, sh: { k: "ell", rx: 18, ry: 8 } },
    { s: "plant-snake", c: 0.50, i: 20.20, z: 0, key: 20.20, sh: { k: "ell", rx: 14, ry: 6 } },
    ...pendants.map((p) => ({ s: "pendant", c: p.c, i: p.i, z: 0, key: 0.12 })),
  ];
  return {
    outData: "mods/studio-office/scene-portrait.js",
    roomSprite: "room-portrait",
    cols, rows,
    pad: [16, 16, 16, 20],
    islands, desks: makeDesks(islands),
    help: { sign: helpSign, spots: helpSpots },
    lounge: { sign: loungeSign, stand: loungeStand, seats },
    decor,
    lamp, pendants,
    zones: {
      barMats: [{ c: 0.35, i: 0.18, w: 8.90, d: 2.50 }],
      rugs: [{ c: 4.02, i: 4.88, rx: 150, ry: 62 }],
      helpMats: [{ c: 1.90, i: 8.95, w: 7.05, d: 3.45 }],
      devCarpets: [{ c: 0.65, i: 12.95, w: 7.65, d: 7.72 }],
      logoWall: { c: 2.95, i: 6.64, w: 4.10, h: 46 }, // 中段完整露出 C 位橡木竖格栅 LOGO 墙！
      padColors: [0, 1, 2, 0, 1, 2],
    },
    wallFeatures: [
      { kind: "window", x: 24,  w: 192, seed: 401, mullions: 3 },
      { kind: "window", x: 234, w: 202, seed: 509, mullions: 3 },
    ],
  };
}

// 3. 标准悬浮小窗 PiP 整片方正大平层 room (19.2 × 10.6 格，W/H ≈ 2.01)
function specLandscape() {
  const cols = 19.2, rows = 10.6;
  const islands = [
    { c: 0.65, i: 3.95, color: 0 },
    { c: 4.05, i: 3.95, color: 1 },
    { c: 7.45, i: 3.95, color: 2 },
    { c: 0.65, i: 7.45, color: 3 },
    { c: 4.05, i: 7.45, color: 4 },
    { c: 7.45, i: 7.45, color: 5 },
  ];
  const sofa = { c: 12.60, i: 6.15 };
  const bagY = { c: 12.25, i: 8.55 };
  const bagB = { c: 16.05, i: 8.45 };
  const lamp = { c: 17.65, i: 6.10 };
  const pendants = [
    { c: 10.05, i: 0.12 },
    { c: 15.20, i: 0.12 },
  ];
  const helpSign = { c: 13.85, i: 0.42, z: 1.95, z0: 0.95 };
  const loungeSign = { c: 17.65, i: 0.42, z: 1.95, z0: 0.95 };
  const helpSpots = [
    { c: 10.95, i: 2.48 },
    { c: 11.78, i: 2.86 },
    { c: 12.62, i: 3.04 },
    { c: 13.45, i: 2.86 },
    { c: 14.25, i: 2.48 },
  ];
  const loungeStand = [
    { c: 15.55, i: 3.45 },
    { c: 16.35, i: 3.74 },
    { c: 17.22, i: 3.70 },
    { c: 18.02, i: 3.35 },
  ];
  const seats = [
    ...makeSofaSeats(sofa.c, sofa.i),
    { c: bagY.c, i: bagY.i, z: 0.34, key: r3(bagY.i + 0.02) },
    { c: bagB.c, i: bagB.i, z: 0.34, key: r3(bagB.i + 0.02) },
  ];
  const decor = [
    // 左区 · 研发后墙配饰
    { s: "plant-white", c: 0.65, i: 0.85, z: 0, key: 0.85, sh: { k: "ell", rx: 20, ry: 8 } },
    { s: "bike", c: 2.05, i: 0.44, z: 0, key: 0.44, sh: { k: "box", w: 72, h: 12 } },
    { s: "standing-desk", c: 4.85, i: 0.55, z: 0, key: 0.55, sh: { k: "box", w: 66, h: 16 } },
    { s: "cabinet", c: 7.45, i: 0.58, z: 0, key: 0.58, sh: { k: "box", w: 46, h: 18 } },
    { s: "plant-coral", c: 9.55, i: 0.80, z: 0, key: 0.80, sh: { k: "ell", rx: 18, ry: 8 } },
    { s: "plant-snake", c: 0.50, i: 9.75, z: 0, key: 9.75, sh: { k: "ell", rx: 14, ry: 6 } },
    // 中上 · 答疑台
    { s: "help-desk", c: 11.15, i: 0.65, z: 0, key: 1.05, sh: { k: "box", xOff: -4, w: 136, h: 34 } },
    { s: "planter", c: 10.95, i: 5.55, z: 0, key: 6.15, sh: { k: "box", w: 22, h: 92 } },
    { s: "skateboard", c: 11.55, i: 9.65, z: 0, key: 9.65, sh: { k: "box", w: 44, h: 12 } },
    // 右区 · 茶水间与沙发休闲
    { s: "snack-shelf", c: 15.65, i: 0.44, z: 0, key: 0.44, sh: { k: "box", w: 78, h: 18 } },
    { s: "drink-tap", c: 17.35, i: 0.48, z: 0, key: 0.48, sh: { k: "box", w: 38, h: 16 } },
    { s: "plant-terra", c: 18.48, i: 0.82, z: 0, key: 0.82, sh: { k: "ell", rx: 18, ry: 8 } },
    { s: "bar-table", c: 16.85, i: 2.38, z: 0, key: 2.38, sh: { k: "ell", rx: 22, ry: 10 } },
    { s: "parcels", c: 18.18, i: 9.25, z: 0, key: 9.25, sh: { k: "box", w: 48, h: 18 } },
    { s: "sofa", c: sofa.c, i: sofa.i, z: 0, key: r3(sofa.i + 0.40), sh: { k: "box", xOff: -4, w: 164, h: 36 } },
    { s: "coffee-table", c: 14.32, i: 8.20, z: 0, key: 8.20, sh: { k: "ell", rx: 34, ry: 14 } },
    { s: "lamp", c: lamp.c, i: lamp.i, z: 0, key: lamp.i, sh: { k: "ell", rx: 14, ry: 7 } },
    ...makeBagDecor("yellow", bagY.c, bagY.i),
    ...makeBagDecor("blue", bagB.c, bagB.i),
    ...pendants.map((p) => ({ s: "pendant", c: p.c, i: p.i, z: 0, key: 0.12 })),
  ];
  return {
    outData: "mods/studio-office/scene-data.js",
    roomSprite: "room",
    cols, rows,
    pad: [16, 16, 16, 20],
    islands, desks: makeDesks(islands),
    help: { sign: helpSign, spots: helpSpots },
    lounge: { sign: loungeSign, stand: loungeStand, seats },
    decor,
    lamp, pendants,
    zones: {
      devCarpets: [{ c: 0.38, i: 3.00, w: 10.22, d: 6.80 }],
      helpMats: [{ c: 10.65, i: 0.25, w: 4.05, d: 3.30 }],
      barMats: [{ c: 14.85, i: 0.18, w: 4.02, d: 4.00 }],
      rugs: [{ c: 14.65, i: 7.55, rx: 150, ry: 76 }],
      padColors: [0, 1, 2, 2, 0, 1],
    },
    wallFeatures: [
      { kind: "window", x: 26,  w: 212, seed: 601, mullions: 4 },
      { kind: "window", x: 256, w: 204, seed: 701, mullions: 4 },
      { kind: "slats",  x: 500, w: 196 },
      { kind: "logo",   x: 598, y: -58, scale: 1.06 },
      { kind: "board",  x: 716, w: 80 },
      { kind: "shelf",  x: 810, w: 88 },
      { kind: "track",  x: 496, w: 404 },
    ],
  };
}

// =========================================================================
// 0° 正交纯净纯矢量 SVG 房间渲染器（严禁 filter/mask/text/clipPath/image）
// =========================================================================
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

function drawOrthoWindow(parts, ctx, D, shadowInk, win) {
  const { x, w, seed, mullions } = win;
  const yTop = -82, h = 72, yBot = yTop + h, railY = -34;
  const gSky = ctx.lin(
    0, yTop, 0, yBot,
    D ? [["0", "#0B1120"], ["0.55", "#13203A"], ["1", "#1E3054"]] : [["0", "#9BC9EE"], ["0.58", "#CBE5F7"], ["1", "#EAF4FC"]],
  );
  parts.push(`<rect x="${x - 2.5}" y="${yTop - 2.5}" width="${w + 5}" height="${h + 5}" rx="1.2" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  parts.push(`<rect x="${x}" y="${yTop}" width="${w}" height="${h}" fill="${gSky}"/>`);
  const rw = mulberry32(seed);
  if (D) {
    const stars = Math.round(w / 18);
    for (let s = 0; s < stars; s++) {
      parts.push(`<circle cx="${f(x + 8 + rw() * (w - 16))}" cy="${f(yTop + 6 + rw() * 24)}" r="${f(0.5 + rw() * 0.7)}" fill="#EBF2FF" opacity="${(0.32 + rw() * 0.56).toFixed(2)}"/>`);
    }
    if (seed % 2 === 1) {
      parts.push(`<circle cx="${f(x + w * 0.72)}" cy="${yTop + 17}" r="5.5" fill="#FFEFC2" opacity="0.92"/>`);
      parts.push(`<circle cx="${f(x + w * 0.72 + 2.5)}" cy="${yTop + 15.8}" r="4.8" fill="#0F1830"/>`);
    }
  } else {
    const cxC = x + Math.round(w * (seed % 2 === 0 ? 0.38 : 0.64));
    parts.push(`<g fill="#FFFFFF" opacity="0.94"><ellipse cx="${cxC}" cy="${yTop + 15}" rx="12" ry="3.8"/><ellipse cx="${cxC - 5}" cy="${yTop + 12.6}" rx="6" ry="3.2"/><ellipse cx="${cxC + 5}" cy="${yTop + 13.4}" rx="4.5" ry="2.6"/></g>`);
  }
  let bx = x + 3;
  while (bx < x + w - 8) {
    const bw = 9 + Math.round(rw() * 14);
    const bh = 16 + Math.round(rw() * 26);
    const drawW = Math.min(bw, x + w - 2 - bx);
    if (drawW > 5) {
      parts.push(`<rect x="${bx}" y="${yBot - bh}" width="${drawW}" height="${bh}" rx="0.6" fill="${D ? (rw() > 0.5 ? "#121A2E" : "#18243E") : (rw() > 0.5 ? "#B1CBE0" : "#C4D9E8")}" opacity="${D ? "0.94" : "0.78"}"/>`);
      if (D) {
        for (let wy = yBot - bh + 4; wy < yBot - 5; wy += 5) {
          for (let wx = bx + 2; wx < bx + drawW - 2; wx += 4) {
            if (rw() > 0.63) {
              parts.push(`<rect x="${wx}" y="${wy}" width="1.8" height="2" rx="0.3" fill="${rw() > 0.25 ? "#FFE099" : "#93DAFF"}" opacity="${(0.55 + rw() * 0.4).toFixed(2)}"/>`);
            }
          }
        }
      }
    }
    bx += bw + 2 + Math.round(rw() * 4);
  }
  parts.push(`<ellipse cx="${x + 26}" cy="${yBot}" rx="20" ry="10" fill="${D ? "#172E34" : "#89BD94"}"/>`);
  parts.push(`<ellipse cx="${x + w - 24}" cy="${yBot}" rx="18" ry="9" fill="${D ? "#14262C" : "#73AB82"}"/>`);
  parts.push(`<polygon points="${x + 14},${yTop} ${x + 36},${yTop} ${x + 10},${yBot} ${x},${yBot} ${x},${yTop + 26}" fill="${D ? "#8CB5FF" : "#FFFFFF"}" opacity="${D ? "0.06" : "0.24"}"/>`);
  const paneW = w / mullions;
  for (let m = 1; m < mullions; m++) {
    parts.push(`<rect x="${f(x + m * paneW - 0.9)}" y="${yTop}" width="1.8" height="${h}" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  }
  parts.push(`<rect x="${x}" y="${railY}" width="${w}" height="1.8" fill="${D ? "#0F131D" : "#28303D"}"/>`);
  parts.push(`<rect x="${x - 4}" y="${yBot + 2.5}" width="${w + 8}" height="2.4" rx="0.5" fill="${D ? "#2D3548" : "#FFFFFF"}"/>`);
  parts.push(`<rect x="${x}" y="${yTop}" width="2" height="${h}" fill="${shadowInk}" opacity="0.14"/>`);
}

function renderOrthoRoom(spec, theme) {
  const ctx = new RoomCtx(theme);
  const D = ctx.dark;
  const fw = spec.cols * PROJ.cx;
  const fd = spec.rows * PROJ.iy;
  const [padL, padT, padR, padB] = spec.pad;
  const room = [-padL, -(WALL_H + padT), Math.ceil(fw + padR), Math.ceil(fd + SLAB_H + padB)];
  const vbW = room[2] - room[0];
  const vbH = room[3] - room[1];
  const outW = Math.round(vbW * 1.5);
  const outH = Math.round(vbH * 1.5);

  const shadowInk = D ? "#090B12" : "#4A5260";
  const castFill = D ? "#0E111A" : "#5A606D";
  const parts = [];

  // 1. 柔和矩形外框底影（干净 0° 横平竖直）
  for (const [ox, oy, sw, op] of [[0, 14, 18, D ? 0.24 : 0.04], [0, 10, 10, D ? 0.22 : 0.05], [0, 6, 4, D ? 0.20 : 0.05]]) {
    parts.push(`<rect x="${f(-SIDE_W + ox)}" y="${f(-WALL_H + oy)}" width="${f(fw + SIDE_W * 2)}" height="${f(WALL_H + fd + SLAB_H)}" rx="3" fill="${shadowInk}" stroke="${shadowInk}" stroke-width="${sw}" stroke-linejoin="round" opacity="${op}"/>`);
  }

  // 2. 浅橡木 / 深曜石胡桃木整片水平大平层地板
  const gFloor = ctx.lin(0, 0, fw, fd, D ? [["0", "#222838"], ["0.5", "#1C212F"], ["1", "#171B26"]] : [["0", "#F4F2EE"], ["0.55", "#ECE8E1"], ["1", "#E5E0D7"]]);
  parts.push(`<rect x="0" y="0" width="${f(fw)}" height="${f(fd)}" fill="${gFloor}"/>`);

  // 2.1 笔直错缝水平木板纹理（严格在 0..fw × 0..fd 矩形内）
  const plankH = 22;
  const plankRows = Math.max(1, Math.round(fd / plankH));
  const bh = fd / plankRows;
  const pal = D ? ["#1F2534", "#272E40", "#1A1F2C", "#232A3B"] : ["#ECE8E1", "#F7F6F3", "#E3DDD4", "#F0EDE7"];
  const randW = mulberry32(202699 + Math.round(fw));
  let seamD = "";
  for (let r = 0; r < plankRows; r++) {
    const y = r * bh;
    let x = -((r % 3) * 44) - ((r % 2) * 22);
    while (x < fw) {
      const len = 96 + Math.round(randW() * 58);
      const sx = Math.max(0, x);
      const ex = Math.min(fw, x + len);
      if (ex - sx > 1) {
        parts.push(`<rect x="${f(sx)}" y="${f(y)}" width="${f(ex - sx)}" height="${f(bh)}" fill="${pal[Math.floor(randW() * pal.length)]}" opacity="${(0.16 + randW() * 0.14).toFixed(2)}"/>`);
        if (ex - sx > 44) {
          const gy = f(y + bh * (0.3 + randW() * 0.4));
          const gl = f(Math.min(ex - sx - 16, 28 + randW() * 34));
          const gx = f(sx + 8 + randW() * (ex - sx - gl - 12));
          parts.push(`<line x1="${gx}" y1="${gy}" x2="${f(Number(gx) + Number(gl))}" y2="${gy}" stroke="${D ? "#11141C" : "#C9C3B8"}" stroke-width="0.6" stroke-opacity="${D ? "0.26" : "0.18"}"/>`);
        }
        if (ex < fw - 0.5) seamD += `M${f(ex)} ${f(y)}V${f(y + bh)}`;
      }
      x += len;
    }
    if (r > 0) seamD += `M0 ${f(y)}H${f(fw)}`;
  }
  parts.push(`<path d="${seamD}" fill="none" stroke="${D ? "#11141C" : "#CFCAC0"}" stroke-width="0.65" stroke-opacity="${D ? "0.42" : "0.32"}"/>`);

  // 3. 功能分区地毯层（100% 绑定 zones 与 islands）
  const Z = spec.zones;
  for (const bm of Z.barMats ?? []) {
    const x = bm.c * PROJ.cx, y = bm.i * PROJ.iy, w = bm.w * PROJ.cx, h = bm.d * PROJ.iy;
    parts.push(`<rect x="${f(x + 1)}" y="${f(y + 2)}" width="${f(w)}" height="${f(h)}" rx="8" fill="${shadowInk}" opacity="${D ? "0.26" : "0.08"}"/>`);
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="8" fill="${D ? "#1F2534" : "#ECEEF2"}"/>`);
    parts.push(`<rect x="${f(x + 5)}" y="${f(y + 5)}" width="${f(w - 10)}" height="${f(h - 10)}" rx="5.5" fill="none" stroke="${D ? "#30394E" : "#D6DAE2"}" stroke-width="1.1"/>`);
    const rt = mulberry32(4300 + Math.round(x));
    for (let k = 0; k < 24; k++) {
      const tc = k % 3 === 0 ? (D ? "#5E6B8C" : "#B5BCC8") : k % 3 === 1 ? (D ? "#4E7066" : "#98B2A3") : (D ? "#786653" : "#C9B79B");
      parts.push(`<circle cx="${f(x + 10 + rt() * (w - 20))}" cy="${f(y + 10 + rt() * (h - 20))}" r="${f(1 + rt() * 1.2)}" fill="${tc}" opacity="${D ? "0.28" : "0.34"}"/>`);
    }
  }
  for (const hm of Z.helpMats ?? []) {
    const x = hm.c * PROJ.cx, y = hm.i * PROJ.iy, w = hm.w * PROJ.cx, h = hm.d * PROJ.iy;
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="8" fill="${D ? "#1E2432" : "#EEEFF2"}" opacity="0.9"/>`);
    parts.push(`<rect x="${f(x + 4.5)}" y="${f(y + 4.5)}" width="${f(w - 9)}" height="${f(h - 9)}" rx="5.5" fill="none" stroke="${D ? "#30394E" : "#D5DAE2"}" stroke-width="1"/>`);
  }
  for (const rg of Z.rugs ?? []) {
    const cx = rg.c * PROJ.cx, cy = rg.i * PROJ.iy;
    parts.push(`<ellipse cx="${f(cx + 1)}" cy="${f(cy + 2.5)}" rx="${rg.rx}" ry="${rg.ry}" fill="${shadowInk}" opacity="${D ? "0.30" : "0.10"}"/>`);
    parts.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${rg.rx}" ry="${rg.ry}" fill="${D ? "#272B38" : "#F5F3EE"}"/>`);
    parts.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rg.rx * 0.90)}" ry="${f(rg.ry * 0.88)}" fill="none" stroke="${D ? "#8F7152" : "#CCA580"}" stroke-width="3.2" stroke-opacity="${D ? "0.72" : "0.86"}"/>`);
    parts.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rg.rx * 0.72)}" ry="${f(rg.ry * 0.68)}" fill="none" stroke="${D ? "#4D7366" : "#8CA899"}" stroke-width="1.8" stroke-opacity="${D ? "0.70" : "0.80"}"/>`);
    parts.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rg.rx * 0.44)}" ry="${f(rg.ry * 0.42)}" fill="${D ? "#2E3342" : "#ECE9E2"}" opacity="0.58"/>`);
  }
  for (const dc of Z.devCarpets ?? []) {
    const x = dc.c * PROJ.cx, y = dc.i * PROJ.iy, w = dc.w * PROJ.cx, h = dc.d * PROJ.iy;
    parts.push(`<rect x="${f(x + 1.2)}" y="${f(y + 2)}" width="${f(w)}" height="${f(h)}" rx="9" fill="${shadowInk}" opacity="${D ? "0.28" : "0.09"}"/>`);
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="9" fill="${D ? "#20283B" : "#E1E7F0"}"/>`);
    parts.push(`<rect x="${f(x + 5)}" y="${f(y + 5)}" width="${f(w - 10)}" height="${f(h - 10)}" rx="6" fill="none" stroke="${D ? "#34425E" : "#C5D0DF"}" stroke-width="1.15"/>`);
  }
  const padPal = D
    ? [{ fill: "#302D3E", rim: "#594A5A" }, { fill: "#26324A", rim: "#425882" }, { fill: "#30313D", rim: "#5E584A" }]
    : [{ fill: "#ECE1DE", rim: "#D9B9B2" }, { fill: "#D9E3F0", rim: "#B0C4DE" }, { fill: "#ECE7D9", rim: "#D6C8A5" }];
  spec.islands.forEach((is, idx) => {
    const px = is.c * PROJ.cx - 12;
    const py = is.i * PROJ.iy - 22;
    const pw = 160;
    const ph = 78;
    const p = padPal[Z.padColors[idx % 3]];
    parts.push(`<rect x="${f(px + 1)}" y="${f(py + 1.5)}" width="${pw}" height="${ph}" rx="7" fill="${shadowInk}" opacity="${D ? "0.22" : "0.07"}"/>`);
    parts.push(`<rect x="${f(px)}" y="${f(py)}" width="${pw}" height="${ph}" rx="7" fill="${p.fill}" opacity="0.88"/>`);
    parts.push(`<rect x="${f(px + 3.5)}" y="${f(py + 3.5)}" width="${pw - 7}" height="${ph - 7}" rx="4.5" fill="none" stroke="${p.rim}" stroke-width="1" stroke-opacity="0.85"/>`);
  });

  // 绘制高级现代科技双棱镜交错立体公司 LOGO 形象标（纯矢量几何路径，零 <text>）
// 以 (cx, cy) 为整组 LOGO（徽标 + 抽象几何品牌横幅）的视觉中心
function drawCompanyLogo(parts, ctx, D, cx, cy, scale = 1) {
  const s = scale;
  // 暗色模式：柔和克制的青白色洗墙背光光晕
  if (D) {
    const gHalo = ctx.rad(cx, cy, 52 * s, [
      ["0", "#38BDF8", 0.26],
      ["0.48", "#7DD3FC", 0.11],
      ["1", "#38BDF8", 0],
    ]);
    parts.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(60 * s)}" ry="${f(20 * s)}" fill="${gHalo}"/>`);
  }
  const ox = f(cx - 46 * s);
  const oy = f(cy - 13 * s);
  const gMetal = ctx.lin(0, 0, 26, 26, D ? [["0", "#F8FAFC"], ["1", "#94A3B8"]] : [["0", "#0F172A"], ["1", "#334155"]]);
  const gAccent = ctx.lin(2, 0, 26, 26, D ? [["0", "#7DD3FC"], ["1", "#38BDF8"]] : [["0", "#2563EB"], ["1", "#60A5FA"]]);
  const gEdge = ctx.lin(0, 0, 26, 0, D ? [["0", "#FFFFFF"], ["1", "#BAE6FD"]] : [["0", "#60A5FA"], ["1", "#93C5FD"]]);
  const gBar = ctx.lin(34, 6, 92, 14, D ? [["0", "#F1F5F9"], ["1", "#CBD5E1"]] : [["0", "#1E293B"], ["1", "#334155"]]);
  const shCol = D ? "#020617" : "#0F172A";
  const shOp = D ? "0.42" : "0.22";

  // 立体折棱几何图形（相对局部坐标 0..92 × 0..26）
  const shapes = (fillMain, fillAcc, fillHi, fillBar, isShadow = false) => {
    const out = [];
    // 外六棱镜左翼（CNC 倒角折带）
    out.push(`<polygon points="13,1 3,6.8 3,19.2 13,25 13,19.8 7.5,16.6 7.5,9.4 13,6.2" fill="${fillMain}"/>`);
    // 外六棱镜右翼（科技钴蓝/冰青发光主棱面）
    out.push(`<polygon points="13,1 23,6.8 23,19.2 13,25 13,19.8 18.5,16.6 18.5,9.4 13,6.2" fill="${fillAcc}"/>`);
    // 中心交错双斜切光带（形成强识别度的双棱镜立体立方隐喻）
    out.push(`<polygon points="13,7.2 18.2,10.2 13,13.2 7.8,10.2" fill="${fillHi}"${isShadow ? "" : ` opacity="${D ? "0.95" : "0.90"}"`}/>`);
    out.push(`<polygon points="13,13.6 17.6,11.0 17.6,16.2 13,18.8" fill="${fillMain}"${isShadow ? "" : ' opacity="0.92"'}/>`);
    out.push(`<polygon points="13,13.6 8.4,11.0 8.4,16.2 13,18.8" fill="${fillAcc}"${isShadow ? "" : ' opacity="0.92"'}/>`);
    if (!isShadow) {
      // 核心锐利钻石高光点
      out.push(`<polygon points="13,8.6 15.2,10.2 13,11.8 10.8,10.2" fill="#FFFFFF" opacity="${D ? "0.92" : "0.85"}"/>`);
    }
    // 右侧抽象品牌标识横幅（纯几何圆角块，零 <text>）
    out.push(`<rect x="33" y="6.8" width="22" height="5.2" rx="1.6" fill="${fillBar}"/>`);
    out.push(`<rect x="58" y="6.8" width="24" height="5.2" rx="1.6" fill="${fillBar}"${isShadow ? "" : ' opacity="0.92"'}/>`);
    out.push(`<rect x="85" y="6.8" width="5.6" height="5.2" rx="1.5" fill="${fillAcc}"/>`);
    // 下排极简品牌副标短线
    out.push(`<rect x="33" y="15.8" width="14" height="2.4" rx="1.1" fill="${fillBar}"${isShadow ? "" : ` opacity="${D ? "0.52" : "0.42"}"`}/>`);
    out.push(`<rect x="50" y="15.8" width="20" height="2.4" rx="1.1" fill="${fillBar}"${isShadow ? "" : ` opacity="${D ? "0.46" : "0.36"}"`}/>`);
    out.push(`<rect x="73" y="15.8" width="11" height="2.4" rx="1.1" fill="${fillAcc}"${isShadow ? "" : ` opacity="${D ? "0.68" : "0.58"}"`}/>`);
    return out.join("");
  };

  // 先绘右下方微偏投墙柔和阴影，再绘立体金属主体
  parts.push(`<g transform="translate(${f(Number(ox) + 1.4 * s)} ${f(Number(oy) + 2.0 * s)}) scale(${s})" opacity="${shOp}">${shapes(shCol, shCol, shCol, shCol, true)}</g>`);
  parts.push(`<g transform="translate(${ox} ${oy}) scale(${s})">${shapes(gMetal, gAccent, gEdge, gBar, false)}</g>`);
}
  // 竖版中段：完整浅橡木竖格栅公司 LOGO 形象墙（位于 help-desk 上方，零遮挡上方豆袋/茶几！）
  if (Z.logoWall) {
    const lw = Z.logoWall;
    const x = lw.c * PROJ.cx, y = lw.i * PROJ.iy, w = lw.w * PROJ.cx, h = lw.h;
    // 顶部极细哑光墙帽收边 + 底阴影
    parts.push(`<rect x="${f(x - 2)}" y="${f(y + h)}" width="${f(w + 4)}" height="6" fill="${shadowInk}" opacity="${D ? "0.38" : "0.14"}"/>`);
    parts.push(`<rect x="${f(x - 2)}" y="${f(y - 3)}" width="${f(w + 4)}" height="3.5" rx="0.8" fill="${D ? "#384159" : "#E5E7EB"}"/>`);
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${h}" fill="${D ? "#22242E" : "#CEB99D"}"/>`);
    for (let sx = x + 2; sx < x + w - 2; sx += 6) {
      parts.push(`<rect x="${f(sx)}" y="${f(y)}" width="3.6" height="${h}" fill="${D ? "#3A3742" : "#E3CCA9"}"/>`);
      parts.push(`<rect x="${f(sx + 2.8)}" y="${f(y)}" width="0.8" height="${h}" fill="${D ? "#292630" : "#C7AB86"}"/>`);
    }
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="1.5" fill="${D ? "#4C4752" : "#EFE0C5"}" opacity="0.72"/>`);
    // 居正中挂立体双棱镜公司 LOGO
    drawCompanyLogo(parts, ctx, D, x + w / 2, y + h / 2 - 1, 1.04);
  }

  // 4. 窗光柔射地板（严格对齐每扇 window）
  const sunCol = D ? "#87ABFF" : "#FFF8DF";
  for (const wf of spec.wallFeatures) {
    if (wf.kind !== "window") continue;
    const y0 = 6, y1 = Math.min(fd - 8, 92), shift = 14;
    parts.push(`<polygon points="${wf.x},${y0} ${wf.x + wf.w},${y0} ${wf.x + wf.w + shift},${y1} ${wf.x + shift},${y1}" fill="${sunCol}" opacity="${D ? "0.065" : "0.15"}"/>`);
    const pw = wf.w / wf.mullions;
    for (let m = 0; m < wf.mullions; m++) {
      const px0 = wf.x + m * pw + 3, px1 = wf.x + (m + 1) * pw - 3;
      parts.push(`<polygon points="${f(px0)},${y0 + 3} ${f(px1)},${y0 + 3} ${f(px1 + shift * 0.85)},${y1 - 4} ${f(px0 + shift * 0.85)},${y1 - 4}" fill="${sunCol}" opacity="${D ? "0.11" : "0.24"}"/>`);
    }
  }

  // 5. 静态家具与工位地面接触阴影（单一数据源）
  const shParts = [];
  for (const is of spec.islands) {
    shParts.push(`<rect x="${f(is.c * PROJ.cx - 4)}" y="${f(is.i * PROJ.iy + 2)}" width="144" height="38" rx="4" fill="${castFill}"/>`);
  }
  for (const d of spec.desks) {
    shParts.push(`<ellipse cx="${f(d.c * PROJ.cx)}" cy="${f(d.i * PROJ.iy + 4)}" rx="15" ry="7" fill="${castFill}"/>`);
  }
  for (const item of spec.decor) {
    if (!item.sh) continue;
    const x = item.c * PROJ.cx, y = item.i * PROJ.iy;
    if (item.sh.k === "ell") {
      shParts.push(`<ellipse cx="${f(x + 2)}" cy="${f(y + 4)}" rx="${item.sh.rx}" ry="${item.sh.ry}" fill="${castFill}"/>`);
    } else if (item.sh.k === "box") {
      const bx = item.sh.xOff !== undefined ? x + item.sh.xOff : x - item.sh.w / 2;
      shParts.push(`<rect x="${f(bx + 2)}" y="${f(y + 2)}" width="${item.sh.w}" height="${item.sh.h}" rx="4" fill="${castFill}"/>`);
    }
  }
  parts.push(`<g opacity="${D ? "0.38" : "0.17"}">${shParts.join("")}</g>`);

  // 6. 落地灯 & 吊灯暖光地面光池
  if (spec.lamp) {
    const gL = ctx.rad(spec.lamp.c * PROJ.cx, spec.lamp.i * PROJ.iy, D ? 116 : 86, [
      ["0", "#FFE196", D ? 0.58 : 0.22], ["0.5", "#FFD982", D ? 0.24 : 0.08], ["1", "#FFD982", 0],
    ]);
    parts.push(`<rect x="0" y="0" width="${f(fw)}" height="${f(fd)}" fill="${gL}"/>`);
  }
  for (const p of spec.pendants ?? []) {
    const gP = ctx.rad(p.c * PROJ.cx, (p.i + 0.8) * PROJ.iy, D ? 72 : 52, [
      ["0", "#FFE4A3", D ? 0.34 : 0.12], ["0.55", "#FFE4A3", D ? 0.13 : 0.04], ["1", "#FFE4A3", 0],
    ]);
    parts.push(`<rect x="0" y="0" width="${f(fw)}" height="${f(fd)}" fill="${gP}"/>`);
  }

  // 7. 笔直整面现代后墙（0° 水平 88px 高，纯净冷暖白 #F7F8FA / 深曜石 #1A1F2B）
  const gWall = ctx.lin(0, -WALL_H, 0, 0, D ? [["0", "#1F2534"], ["1", "#171B26"]] : [["0", "#FFFFFF"], ["1", "#F0F2F6"]]);
  parts.push(`<rect x="0" y="${-WALL_H}" width="${f(fw)}" height="${WALL_H}" fill="${gWall}"/>`);
  // 极细墙体分缝纹理
  for (let gx = 96; gx < fw - 48; gx += 96) {
    parts.push(`<line x1="${gx}" y1="${-WALL_H}" x2="${gx}" y2="-5" stroke="${D ? "#272F42" : "#E6E9EF"}" stroke-width="0.7"/>`);
  }

  for (const wf of spec.wallFeatures) {
    if (wf.kind === "window") {
      drawOrthoWindow(parts, ctx, D, shadowInk, wf);
    } else if (wf.kind === "slats") {
      parts.push(`<rect x="${wf.x}" y="-84" width="${wf.w}" height="79" fill="${D ? "#22242E" : "#CEB99D"}"/>`);
      for (let x = wf.x + 2; x < wf.x + wf.w - 2; x += 6) {
        parts.push(`<rect x="${x}" y="-84" width="3.6" height="79" fill="${D ? "#3A3742" : "#E3CCA9"}"/>`);
        parts.push(`<rect x="${x + 2.8}" y="-84" width="0.8" height="79" fill="${D ? "#292630" : "#C7AB86"}"/>`);
      }
      parts.push(`<rect x="${wf.x}" y="-84" width="${wf.w}" height="1.5" fill="${D ? "#4C4752" : "#EFE0C5"}" opacity="0.7"/>`);
    } else if (wf.kind === "logo") {
      drawCompanyLogo(parts, ctx, D, wf.x, wf.y, wf.scale ?? 1);
    } else if (wf.kind === "screen") {
      parts.push(`<rect x="${wf.x}" y="-76" width="${wf.w}" height="32" rx="2" fill="${D ? "#0F131D" : "#28303D"}"/>`);
      parts.push(`<rect x="${wf.x + 2.5}" y="-73.5" width="${wf.w - 5}" height="27" rx="1" fill="${D ? "#131C30" : "#1D263B"}"/>`);
      const sx = wf.x + 2.5, sw = wf.w - 5;
      parts.push(`<path d="M${f(sx + sw * 0.25)} -73.5V-46.5M${f(sx + sw * 0.5)} -73.5V-46.5M${f(sx + sw * 0.75)} -73.5V-46.5M${sx} -64.5H${sx + sw}M${sx} -55.5H${sx + sw}" fill="none" stroke="#28385C" stroke-width="0.65"/>`);
      parts.push(`<polyline points="${sx + 6},-54 ${sx + 15},-59 ${sx + 25},-56 ${sx + 34},-63 ${sx + 44},-66" fill="none" stroke="#5DE0B5" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
      parts.push(`<rect x="${sx + 52}" y="-57" width="3.5" height="6" rx="0.4" fill="#6BA4F2"/>`);
      parts.push(`<rect x="${sx + 58}" y="-61" width="3.5" height="10" rx="0.4" fill="#6BA4F2"/>`);
      parts.push(`<rect x="${sx + 64}" y="-59" width="3.5" height="8" rx="0.4" fill="#F09473"/>`);
      parts.push(`<rect x="${sx + 70}" y="-64" width="3.5" height="13" rx="0.4" fill="#6BA4F2"/>`);
      parts.push(`<rect x="${sx + 76}" y="-67" width="3.5" height="16" rx="0.4" fill="#5DE0B5"/>`);
      parts.push(`<circle cx="${sx + sw - 12}" cy="-60" r="6" fill="none" stroke="#F09473" stroke-width="2.6" stroke-dasharray="21 17" transform="rotate(-90 ${sx + sw - 12} -60)"/>`);
      parts.push(`<circle cx="${sx + sw - 12}" cy="-60" r="6" fill="none" stroke="#5DE0B5" stroke-width="2.6" stroke-dasharray="10 28" stroke-dashoffset="-21" transform="rotate(-90 ${sx + sw - 12} -60)"/>`);
    } else if (wf.kind === "board") {
      const h = 36, bw = wf.w, x = wf.x;
      parts.push(`<rect x="${x + 1}" y="-73.8" width="${bw}" height="${h}" rx="1.4" fill="${shadowInk}" opacity="0.12"/>`);
      parts.push(`<rect x="${x}" y="-75" width="${bw}" height="${h}" rx="1.4" fill="${D ? "#2E364A" : "#3F4859"}"/>`);
      parts.push(`<rect x="${x + 2}" y="-73" width="${bw - 4}" height="${h - 4}" rx="0.7" fill="${D ? "#3A445C" : "#FFFFFF"}"/>`);
      const cw = (bw - 4) / 3;
      parts.push(`<path d="M${f(x + 2 + cw)} -73V-44M${f(x + 2 + cw * 2)} -73V-44" fill="none" stroke="${D ? "#2C354A" : "#DDE1E8"}" stroke-width="0.75"/>`);
      parts.push(`<rect x="${x + 4}" y="-70.8" width="${f(cw - 4)}" height="3" rx="0.7" fill="${D ? "#4C6EA8" : "#5D87C8"}"/>`);
      parts.push(`<rect x="${f(x + 4 + cw)}" y="-70.8" width="${f(cw - 4)}" height="3" rx="0.7" fill="${D ? "#A6894A" : "#E5BE62"}"/>`);
      parts.push(`<rect x="${f(x + 4 + cw * 2)}" y="-70.8" width="${f(cw - 4)}" height="3" rx="0.7" fill="${D ? "#5D8A74" : "#78A98E"}"/>`);
      parts.push(`<rect x="${x + 5}" y="-65" width="7" height="6.5" rx="0.5" fill="${D ? toDarkHex("#9FC9F0") : "#9FC9F0"}"/>`);
      parts.push(`<rect x="${x + 14}" y="-65" width="7" height="6.5" rx="0.5" fill="${D ? toDarkHex("#FCE18A") : "#FCE18A"}"/>`);
      parts.push(`<rect x="${f(x + 5 + cw)}" y="-65" width="7" height="6.5" rx="0.5" fill="${D ? toDarkHex("#A9DFB4") : "#A9DFB4"}"/>`);
      parts.push(`<rect x="${f(x + 5 + cw * 2)}" y="-65" width="7" height="6.5" rx="0.5" fill="${D ? toDarkHex("#A9DFB4") : "#A9DFB4"}"/>`);
    } else if (wf.kind === "shelf") {
      parts.push(`<rect x="${wf.x}" y="-56" width="${wf.w}" height="3" rx="0.8" fill="${D ? "#3A3742" : "#CFAF89"}"/>`);
      parts.push(`<rect x="${wf.x}" y="-53" width="${wf.w}" height="1.2" fill="${shadowInk}" opacity="0.16"/>`);
      parts.push(`<rect x="${wf.x + 10}" y="-65" width="7.5" height="9" rx="1" fill="${D ? "#4A5268" : "#FFFFFF"}"/>`);
      parts.push(`<rect x="${wf.x + 21}" y="-63" width="6.5" height="7" rx="1" fill="${D ? "#4E7066" : "#89A895"}"/>`);
      parts.push(`<rect x="${wf.x + wf.w - 22}" y="-62.5" width="9" height="6.5" rx="1" fill="${D ? "#586075" : "#F3F4F7"}"/>`);
      parts.push(`<ellipse cx="${wf.x + wf.w - 17.5}" cy="-65" rx="6.5" ry="4" fill="${D ? "#3F6957" : "#6E9E7B"}"/>`);
    } else if (wf.kind === "track") {
      parts.push(`<rect x="${wf.x}" y="-85.5" width="${wf.w}" height="1.6" rx="0.6" fill="${D ? "#0F131D" : "#28303D"}"/>`);
      for (let lx = wf.x + 22; lx <= wf.x + wf.w - 18; lx += 56) {
        parts.push(`<g transform="translate(${lx} -85)"><rect x="-1.1" y="1" width="2.2" height="2.4" rx="0.4" fill="${D ? "#2A3247" : "#596375"}"/><rect x="-2.4" y="2.6" width="4.8" height="6" rx="1.1" fill="${D ? "#0F131D" : "#28303D"}"/><circle cx="0" cy="9.4" r="1.5" fill="${D ? "#FFE7A3" : "#FFF2C9"}"/></g>`);
      }
    }
  }

  // 后墙踢脚线与墙脚极淡阴角 AO
  const gBase = ctx.lin(0, -5, 0, 0, D ? [["0", "#141822"], ["1", "#0D1017"]] : [["0", "#383F4C"], ["1", "#2B313C"]]);
  parts.push(`<rect x="0" y="-5" width="${f(fw)}" height="5" fill="${gBase}"/>`);
  const gAo = ctx.lin(0, 0, 0, 12, [["0", shadowInk, D ? 0.34 : 0.10], ["1", shadowInk, 0]]);
  parts.push(`<rect x="0" y="0" width="${f(fw)}" height="12" fill="${gAo}"/>`);

  // 8. 洁净笔直的建筑外框架：左/右 12px 切面侧墙 + 顶部压边 + 底部 10px 楼板剖面
  const frameCol = D ? "#262D3F" : "#FFFFFF";
  const frameStroke = D ? "#141824" : "#DFE3EA";
  const gSlab = ctx.lin(0, fd, 0, fd + SLAB_H, D ? [["0", "#262C3D"], ["1", "#161A25"]] : [["0", "#DCD8CF"], ["1", "#C6C0B4"]]);
  parts.push(`<rect x="${-SIDE_W}" y="${-WALL_H}" width="${SIDE_W}" height="${f(WALL_H + fd + SLAB_H)}" fill="${frameCol}"/>`);
  parts.push(`<rect x="${f(fw)}" y="${-WALL_H}" width="${SIDE_W}" height="${f(WALL_H + fd + SLAB_H)}" fill="${frameCol}"/>`);
  parts.push(`<rect x="0" y="${f(fd)}" width="${f(fw)}" height="${SLAB_H}" fill="${gSlab}"/>`);
  parts.push(`<line x1="0" y1="${f(fd)}" x2="${f(fw)}" y2="${f(fd)}" stroke="${D ? "#4A5878" : "#FFFFFF"}" stroke-opacity="${D ? "0.40" : "0.75"}" stroke-width="1"/>`);
  parts.push(`<rect x="${-SIDE_W}" y="${-WALL_H}" width="${f(fw + SIDE_W * 2)}" height="${f(WALL_H + fd + SLAB_H)}" fill="none" stroke="${frameStroke}" stroke-width="1"/>`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${room[0]} ${room[1]} ${vbW} ${vbH}" width="${outW}" height="${outH}"><defs>${ctx.defs.join("")}</defs>${parts.join("")}</svg>`;
  return { svg, room, vbW, vbH, outW, outH };
}

function buildOne(spec) {
  const light = renderOrthoRoom(spec, "light");
  const dark = renderOrthoRoom(spec, "dark");
  const room = light.room;
  const view = [room[0] + 6, room[1] + 6, room[2] - 6, room[3] - 10];
  const keep = computeKeep(spec.desks, spec.help.spots, spec.lounge.stand, spec.lounge.seats, [spec.help.sign, spec.lounge.sign], view);
  const data = {
    T,
    H,
    roomSprite: spec.roomSprite,
    bays: [{ c: 0, i: 0, w: spec.cols, d: spec.rows }],
    IW,
    ID,
    islands: spec.islands,
    desks: spec.desks,
    help: spec.help,
    lounge: spec.lounge,
    decor: spec.decor.map(({ s, c, i, z, key }) => ({ s, c, i, z, key })),
    room,
    view,
    keep,
    people: PEOPLE_BOX,
    head: HEAD_METRICS,
    body: BODY_BOXES,
    poses: POSES,
    looks: 24,
    proj: PROJ,
    sprites: ORTHO_SPRITES,
    fx: FX,
  };
  writeFileSync(join(ROOT, spec.outData), `// Generated by tools/bake/bake-ortho-rooms.mjs. Do not edit.\nexport default ${JSON.stringify(data)};\n`, "utf8");
  writeFileSync(join(ROOT, `mods/studio-office/art/light/${spec.roomSprite}.svg`), light.svg, "utf8");
  writeFileSync(join(ROOT, `mods/studio-office/art/dark/${spec.roomSprite}.svg`), dark.svg, "utf8");
  const ratio = spec.roomSprite === "room-portrait" ? `H/W=${(light.vbH / light.vbW).toFixed(3)}` : `W/H=${(light.vbW / light.vbH).toFixed(3)}`;
  console.log(`BAKED ${spec.roomSprite}: ${spec.cols}x${spec.rows} tiles | viewBox="${room[0]} ${room[1]} ${light.vbW} ${light.vbH}" (${light.outW}x${light.outH}, ${ratio}) | keep=${JSON.stringify(keep)}`);
}

mkdirSync(join(ROOT, "mods/studio-office/art/light"), { recursive: true });
mkdirSync(join(ROOT, "mods/studio-office/art/dark"), { recursive: true });

buildOne(specLandscape());
buildOne(specPortrait());
buildOne(specWide());
