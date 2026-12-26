// tools/bake/bake-ortho-sprites.mjs — 34 组 0° 横平竖直正交 2.5D 现代纯矢量 SVG 家具/道具烘焙器（亮/暗双套共 68 个）。
// Run with: bun tools/bake/bake-ortho-sprites.mjs
// Strictly GPUI pure-vector compliant: NO <filter>/<mask>/<text>/<clipPath>/<image>.
// Every gradient declares gradientUnits="userSpaceOnUse" with unique IDs.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

/** 与 Track 2 严格共享的 0° 正交投影基向量（每格宽 48px、深 32px、每层高 40px）。 */
export const ORTHO_PROJ = {
  azimuth: 0,
  cx: 48,
  cy: 0,
  ix: 0,
  iy: 32,
  dc: 0,
  di: 1.0,
  T: 40,
};

/** 全部 34 组办公家具与道具的严格包围盒契约 [x0, y0, x1, y1]，锚点在 (0, 0)。 */
export const ORTHO_SPRITES = {
  "island-0": [-8, -56, 144, 44],
  "island-1": [-8, -56, 144, 44],
  "island-2": [-8, -56, 144, 44],
  "island-3": [-8, -56, 144, 44],
  "island-4": [-8, -56, 144, 44],
  "island-5": [-8, -56, 144, 44],
  "island-idle": [-8, -56, 144, 44],
  "screen-on": [-18, -32, 18, 8],
  "chair-far": [-18, -46, 18, 12],
  "chair-seat": [-16, -22, 16, 14],
  "chair-back-near": [-17, -42, 17, 6],
  "help-desk": [-8, -64, 134, 40],
  "sofa": [-8, -50, 162, 42],
  "coffee-table": [-38, -28, 38, 22],
  "beanbag-yellow": [-26, -24, 26, 20],
  "beanbag-yellow-front": [-26, -12, 26, 20],
  "beanbag-blue": [-26, -24, 26, 20],
  "beanbag-blue-front": [-26, -12, 26, 20],
  "drink-tap": [-24, -64, 24, 22],
  "snack-shelf": [-44, -76, 44, 22],
  "bar-table": [-26, -62, 26, 20],
  "lamp": [-46, -118, 46, 14],
  "parcels": [-28, -38, 28, 20],
  "skateboard": [-26, -18, 26, 16],
  "standing-desk": [-36, -54, 36, 20],
  "cabinet": [-26, -52, 26, 22],
  "planter": [-14, -54, 14, 54],
  "bike": [-42, -52, 42, 16],
  "pendant": [-18, -88, 18, 14],
  "plant-white": [-28, -68, 28, 14],
  "plant-terra": [-26, -64, 26, 14],
  "plant-coral": [-26, -64, 26, 14],
  "plant-snake": [-16, -54, 16, 12],
  "ping-pong": [-64, -44, 64, 36],
};

// ---------------------------------------------------------------------------
// Color helpers & dual-theme palette tokens (zero purple cast in dark mode)
// ---------------------------------------------------------------------------
const f = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) throw new Error(`Invalid SVG numeric value: ${n}`);
  return Number(v.toFixed(2));
};

function parseHex(hex) {
  const clean = String(hex).trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toHex = (r, g, b) =>
  "#" + [r, g, b].map((v) => clampByte(v).toString(16).padStart(2, "0")).join("").toUpperCase();
function mix(a, b, t) {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

/** 主题双色令牌：亮色适配 #F7F8FA 纯净白，暗色适配 #11141C 深曜石（绝不发紫）。 */
function makePalette(dark) {
  const p = (light, darkCol) => (dark ? darkCol : light);
  return {
    dark,
    // 阴影与线条
    shadow: p("#2B3648", "#05070C"),
    shadowOp: dark ? 1.0 : 1.0,
    inkLine: p("#283140", "#0C1018"),
    hi: p("#FFFFFF", "#B8CBE0"),

    // 浅白橡木（暗色转深胡桃橡木暖灰，不偏紫）
    oakTopA: p("#F1E1CB", "#6B5846"),
    oakTopB: p("#E4CCA9", "#554536"),
    oakFrontA: p("#D4B890", "#4A3B2E"),
    oakFrontB: p("#BF9E73", "#382C22"),
    oakGrain: p("#C6A77D", "#78634F"),
    oakEdge: p("#B39066", "#2B221B"),
    oakSlatA: p("#DFC6A1", "#5E4D3D"),
    oakSlatB: p("#C4A378", "#3B2F24"),

    // 哑光暖白 / 暗曜石哑光板
    whiteTopA: p("#FFFFFF", "#394458"),
    whiteTopB: p("#F3F5F8", "#2B3445"),
    whiteFrontA: p("#EAEDF2", "#262E3E"),
    whiteFrontB: p("#D9DEE7", "#1D2432"),
    whiteBorder: p("#CFD5E0", "#3F4B62"),

    // 深炭灰阳极铝框
    frameTop: p("#555E6E", "#343E52"),
    frameMid: p("#3B4354", "#212838"),
    frameDark: p("#252C38", "#131824"),
    frameHi: p("#747E91", "#4A5670"),

    // 拉丝银灰铝（笔记本、显示器背壳、咖啡机、支架）
    metalTopA: p("#E9EDF3", "#5A677E"),
    metalTopB: p("#CFD6E2", "#445066"),
    metalFrontA: p("#BCC4D2", "#3B4559"),
    metalFrontB: p("#9EA8B9", "#2B3344"),
    metalDark: p("#7A8496", "#1D2432"),

    // 植绒/哑光莫兰迪屏风色
    screenCoral: {
      top: p("#EAA89C", "#945E58"),
      frontA: p("#E09488", "#80504C"),
      frontB: p("#CB7C71", "#653D3A"),
      seam: p("#B86B61", "#4D2E2C"),
    },
    screenBlue: {
      top: p("#A5BED8", "#4D6D8C"),
      frontA: p("#8BA8C6", "#3E5A75"),
      frontB: p("#7292B3", "#2F455C"),
      seam: p("#5F7E9E", "#243649"),
    },
    screenWheat: {
      top: p("#EAD3A6", "#8F7952"),
      frontA: p("#DEC18E", "#796543"),
      frontB: p("#C8A870", "#5F4F33"),
      seam: p("#B4935B", "#4B3E27"),
    },
    screenIdle: {
      top: p("#D6DCE5", "#434E63"),
      frontA: p("#C5CCD7", "#343E50"),
      frontB: p("#B0B8C7", "#272F3E"),
      seam: p("#9BA4B5", "#1E2531"),
    },

    // 显示器玻璃
    glassTop: p("#303D54", "#1B2840"),
    glassBot: p("#20293B", "#111A2B"),
    glassIdleTop: p("#4C5667", "#272F3E"),
    glassIdleBot: p("#3B4352", "#1C222E"),
    glassGlint: p("#8CB4E6", "#5FA4F5"),

    // 莫兰迪布艺沙发（柔和雾蓝灰，暗色转深钢蓝灰）
    sofaBackA: p("#9BAAB8", "#3E5066"),
    sofaBackB: p("#8394A4", "#2E3D4F"),
    sofaSeatA: p("#8F9FAE", "#354558"),
    sofaSeatB: p("#798A9A", "#273342"),
    sofaFrontA: p("#738494", "#24303F"),
    sofaFrontB: p("#607182", "#1A232E"),
    sofaSeam: p("#536373", "#151C26"),

    // 豆袋沙发
    bbYellowTopA: p("#F6D46B", "#9E8036"),
    bbYellowTopB: p("#E2B342", "#7C6226"),
    bbYellowLip: p("#CCA034", "#634D1C"),
    bbYellowDip: p("#E8BD4D", "#705720"),
    bbBlueTopA: p("#82AFE0", "#426690"),
    bbBlueTopB: p("#5D8BC0", "#2E4A6B"),
    bbBlueLip: p("#4B76A8", "#233A54"),
    bbBlueDip: p("#6B99CD", "#294363"),

    // 绿植色阶
    leafLight: p("#79B084", "#4E855F"),
    leafMid: p("#558E65", "#386446"),
    leafDark: p("#3B6A49", "#244530"),
    leafVein: p("#97CCA1", "#68A179"),
    leafVar: p("#B7D9A7", "#6E996B"),
    soil: p("#5E4B3E", "#2C231D"),
    soilDot: p("#7B6454", "#3D3129"),

    // 花盆
    potWhiteA: p("#FFFFFF", "#434E61"),
    potWhiteB: p("#E6EAEF", "#2D3645"),
    potWhiteRim: p("#DCE1E8", "#505C73"),
    potTerraA: p("#D98E6C", "#7D4E3B"),
    potTerraB: p("#B86E4F", "#5C382A"),
    potTerraRim: p("#E4A181", "#8E5A45"),
    potCoralA: p("#E6ABA3", "#7F5450"),
    potCoralB: p("#CC8D85", "#5F3E3B"),
    potCoralRim: p("#F0BEB7", "#93635E"),
    potStoneA: p("#5A6372", "#353F52"),
    potStoneB: p("#3F4755", "#232A38"),

    // 点缀色
    coral: p("#E48879", "#945249"),
    coralSoft: p("#F0B0A4", "#A8665D"),
    mustard: p("#EAC45A", "#9E8036"),
    sky: p("#6BA7E5", "#3F6E9E"),
    skySoft: p("#A5CAF0", "#5582B2"),
    sage: p("#88B49B", "#4B735E"),
    cream: p("#F7F2E8", "#5E574B"),
    kraftA: p("#D9B282", "#6E5840"),
    kraftB: p("#BF9666", "#544230"),
    coffee: p("#6B4733", "#3D291E"),
    latte: p("#F0E1CC", "#8C7B65"),
    citrus: p("#F59A3D", "#A86624"),
    glowWarm: "#FFE299",
    glowAmber: "#FFB84D",
    glowCyan: "#7DD3FC",
    glowBlue: "#60A5FA",
    glowGreen: "#4ADE80",
  };
}

// ---------------------------------------------------------------------------
// Pure-vector SVG context
// ---------------------------------------------------------------------------
class SvgCtx {
  constructor(name, theme) {
    this.name = name;
    this.theme = theme;
    this.dark = theme === "dark";
    this.idPrefix = `${name}-${theme[0]}-`;
    this.pal = makePalette(this.dark);
    this.defs = [];
    this.body = [];
  }

  lin(x1, y1, x2, y2, stops) {
    const id = `${this.idPrefix}g${this.defs.length}`;
    const body = stops
      .map(([off, col, op]) => {
        const opAttr = op !== undefined && op !== 1 ? ` stop-opacity="${f(op)}"` : "";
        return `<stop offset="${off}" stop-color="${col}"${opAttr}/>`;
      })
      .join("");
    this.defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}">${body}</linearGradient>`,
    );
    return `url(#${id})`;
  }

  rad(cx, cy, r, stops) {
    const id = `${this.idPrefix}g${this.defs.length}`;
    const body = stops
      .map(([off, col, op]) => {
        const opAttr = op !== undefined && op !== 1 ? ` stop-opacity="${f(op)}"` : "";
        return `<stop offset="${off}" stop-color="${col}"${opAttr}/>`;
      })
      .join("");
    this.defs.push(
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}">${body}</radialGradient>`,
    );
    return `url(#${id})`;
  }

  add(s) {
    this.body.push(s);
    return this;
  }

  /** 柔和双层接触椭圆阴影（纯矢量无 filter）。 */
  shadow(cx, cy, rx, ry, opLight = 0.11, opDark = 0.34) {
    const op = this.dark ? opDark : opLight;
    const col = this.pal.shadow;
    this.add(
      `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx * 1.08)}" ry="${f(ry * 1.15)}" fill="${col}" opacity="${f(op * 0.45)}"/>`,
    );
    this.add(
      `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx * 0.88)}" ry="${f(ry * 0.88)}" fill="${col}" opacity="${f(op * 0.72)}"/>`,
    );
  }

  /** 柔和双层矩形接触阴影。 */
  rectShadow(x, y, w, h, rx = 5, opLight = 0.1, opDark = 0.36) {
    const op = this.dark ? opDark : opLight;
    const col = this.pal.shadow;
    this.add(
      `<rect x="${f(x - 2.5)}" y="${f(y - 1)}" width="${f(w + 5)}" height="${f(h + 4)}" rx="${f(rx + 2)}" fill="${col}" opacity="${f(op * 0.4)}"/>`,
    );
    this.add(
      `<rect x="${f(x)}" y="${f(y + 1)}" width="${f(w)}" height="${f(h + 1)}" rx="${f(rx)}" fill="${col}" opacity="${f(op * 0.7)}"/>`,
    );
  }

  /**
   * 0° 正交 2.5D 体块：顶面矩形 [x, y, w, d] + 正立面矩形 [x, y+d, w, h]。
   * 自动绘制顶面垂直渐变、正立面渐变、前棱高光线与微弱描边。
   */
  slab({
    x,
    y,
    w,
    d,
    h,
    rx = 2,
    topA,
    topB,
    frontA,
    frontB,
    border = null,
    borderOp = 0.35,
    hiOp = 0.42,
    frontBottomShade = true,
    topExtra = "",
    frontExtra = "",
  }) {
    const tFill = topB ? this.lin(x, y, x, y + d, [[0, topA], [1, topB]]) : topA;
    const fFill = frontB ? this.lin(x, y + d, x, y + d + h, [[0, frontA], [1, frontB]]) : frontA;
    const parts = [];
    // 外轮廓底层（防止亚像素接缝）
    parts.push(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(d + h)}" rx="${f(rx)}" fill="${frontB ?? frontA}"/>`,
    );
    // 顶面
    if (d > 0) {
      parts.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(d + Math.min(rx, 2.5))}" rx="${f(rx)}" fill="${tFill}"/>`,
      );
    }
    // 正立面
    if (h > 0) {
      const fy = y + d;
      const topR = Math.min(rx, 1.4, w / 2, h / 2);
      const botR = Math.min(rx, w / 2, h / 2);
      const pathD =
        `M${f(x + topR)} ${f(fy)}L${f(x + w - topR)} ${f(fy)}` +
        `Q${f(x + w)} ${f(fy)} ${f(x + w)} ${f(fy + topR)}` +
        `L${f(x + w)} ${f(fy + h - botR)}` +
        `Q${f(x + w)} ${f(fy + h)} ${f(x + w - botR)} ${f(fy + h)}` +
        `L${f(x + botR)} ${f(fy + h)}` +
        `Q${f(x)} ${f(fy + h)} ${f(x)} ${f(fy + h - botR)}` +
        `L${f(x)} ${f(fy + topR)}` +
        `Q${f(x)} ${f(fy)} ${f(x + topR)} ${f(fy)}Z`;
      parts.push(`<path d="${pathD}" fill="${fFill}"/>`);
      if (frontBottomShade && h >= 4) {
        parts.push(
          `<rect x="${f(x + 0.6)}" y="${f(fy + h - 1.4)}" width="${f(w - 1.2)}" height="1.2" rx="0.5" fill="${this.pal.inkLine}" opacity="${this.dark ? "0.28" : "0.09"}"/>`,
        );
      }
    }
    if (topExtra) parts.push(topExtra);
    if (frontExtra) parts.push(frontExtra);
    // 前上棱高光线（核心体积感来源）
    if (d > 0 && h > 0 && hiOp > 0) {
      parts.push(
        `<line x1="${f(x + Math.max(1, rx * 0.65))}" y1="${f(y + d + 0.25)}" x2="${f(x + w - Math.max(1, rx * 0.65))}" y2="${f(y + d + 0.25)}" stroke="${this.pal.hi}" stroke-opacity="${f(this.dark ? hiOp * 0.42 : hiOp)}" stroke-width="0.8" stroke-linecap="round"/>`,
      );
    }
    if (border) {
      parts.push(
        `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(d + h)}" rx="${f(rx)}" fill="none" stroke="${border}" stroke-opacity="${f(borderOp)}" stroke-width="0.65"/>`,
      );
    }
    this.add(parts.join(""));
  }

  /** 0° 正交圆柱体（花盆、杯具、圆桌、灯座）。 */
  cylinder({ cx, yTop, rx, ry, h, topFill, sideA, sideB, rim = null, rimOp = 0.45 }) {
    const sFill = sideB ? this.lin(cx - rx, yTop, cx + rx, yTop, [[0, mix(sideA, "#000000", this.dark ? 0.14 : 0.06)], [0.32, sideA], [0.78, sideB], [1, mix(sideB, "#000000", this.dark ? 0.2 : 0.1)]]) : sideA;
    const xL = cx - rx;
    const xR = cx + rx;
    const yBot = yTop + h;
    this.add(
      `<path d="M${f(xL)} ${f(yTop)}L${f(xL)} ${f(yBot)}A${f(rx)} ${f(ry)} 0 0 0 ${f(xR)} ${f(yBot)}L${f(xR)} ${f(yTop)}Z" fill="${sFill}"/>`,
    );
    this.add(`<ellipse cx="${f(cx)}" cy="${f(yTop)}" rx="${f(rx)}" ry="${f(ry)}" fill="${topFill}"/>`);
    if (rim) {
      this.add(
        `<path d="M${f(xL + 0.5)} ${f(yTop + 0.4)}A${f(rx - 0.5)} ${f(ry - 0.3)} 0 0 0 ${f(xR - 0.5)} ${f(yTop + 0.4)}" fill="none" stroke="${rim}" stroke-opacity="${f(this.dark ? rimOp * 0.55 : rimOp)}" stroke-width="0.7"/>`,
      );
    }
  }

  /** 锥形花盆（上宽下窄）。 */
  taperPot({ cx, yTop, rxTop, ryTop, rxBot, ryBot, h, sideA, sideB, rimA, rimB, lipH = 4.2, soil = true }) {
    const xLT = cx - rxTop, xRT = cx + rxTop;
    const xLB = cx - rxBot, xRB = cx + rxBot;
    const yBot = yTop + h;
    const bodyGrad = this.lin(xLT, yTop, xRT, yTop, [
      [0, mix(sideB, "#000000", this.dark ? 0.12 : 0.05)],
      [0.28, sideA],
      [0.72, sideB],
      [1, mix(sideB, "#000000", this.dark ? 0.22 : 0.12)],
    ]);
    this.add(
      `<path d="M${f(xLT)} ${f(yTop)}L${f(xLB)} ${f(yBot)}A${f(rxBot)} ${f(ryBot)} 0 0 0 ${f(xRB)} ${f(yBot)}L${f(xRT)} ${f(yTop)}Z" fill="${bodyGrad}"/>`,
    );
    // 盆沿加厚口环
    const lipGrad = this.lin(xLT - 1.2, yTop, xRT + 1.2, yTop, [[0, rimB], [0.3, rimA], [1, mix(rimB, "#000000", 0.1)]]);
    this.add(
      `<path d="M${f(xLT - 1.3)} ${f(yTop - 0.8)}L${f(xLT - 1.3)} ${f(yTop + lipH)}A${f(rxTop + 1.3)} ${f(ryTop + 0.6)} 0 0 0 ${f(xRT + 1.3)} ${f(yTop + lipH)}L${f(xRT + 1.3)} ${f(yTop - 0.8)}Z" fill="${lipGrad}"/>`,
    );
    this.add(`<ellipse cx="${f(cx)}" cy="${f(yTop - 0.8)}" rx="${f(rxTop + 1.3)}" ry="${f(ryTop + 0.5)}" fill="${rimA}"/>`);
    if (soil) {
      this.add(`<ellipse cx="${f(cx)}" cy="${f(yTop - 0.8)}" rx="${f(rxTop - 0.4)}" ry="${f(ryTop - 0.6)}" fill="${this.pal.soil}"/>`);
      this.add(`<circle cx="${f(cx - rxTop * 0.35)}" cy="${f(yTop - 0.6)}" r="0.9" fill="${this.pal.soilDot}" opacity="0.8"/>`);
      this.add(`<circle cx="${f(cx + rxTop * 0.28)}" cy="${f(yTop - 0.2)}" r="0.7" fill="${this.pal.soilDot}" opacity="0.75"/>`);
    }
    this.add(
      `<path d="M${f(xLT - 0.4)} ${f(yTop + lipH + 0.4)}A${f(rxTop + 0.4)} ${f(ryTop + 0.4)} 0 0 0 ${f(xRT + 0.4)} ${f(yTop + lipH + 0.4)}" fill="none" stroke="${this.pal.inkLine}" stroke-opacity="${this.dark ? "0.35" : "0.14"}" stroke-width="0.7"/>`,
    );
  }

  /** 小桌盆栽点缀（纯矢量多叶片）。 */
  miniPlant(cx, cy, scale = 1) {
    const P = this.pal;
    const s = scale;
    this.cylinder({
      cx,
      yTop: cy - 5 * s,
      rx: 4 * s,
      ry: 1.6 * s,
      h: 5 * s,
      topFill: P.soil,
      sideA: P.potWhiteA,
      sideB: P.potWhiteB,
      rim: P.hi,
      rimOp: 0.35,
    });
    const leaves = [
      `M${f(cx)} ${f(cy - 5 * s)}C${f(cx - 5 * s)} ${f(cy - 7 * s)} ${f(cx - 6.5 * s)} ${f(cy - 11.5 * s)} ${f(cx - 2.5 * s)} ${f(cy - 12 * s)}C${f(cx - 0.5 * s)} ${f(cy - 10 * s)} ${f(cx)} ${f(cy - 7 * s)} ${f(cx)} ${f(cy - 5 * s)}Z`,
      `M${f(cx)} ${f(cy - 5 * s)}C${f(cx + 5 * s)} ${f(cy - 7 * s)} ${f(cx + 6.5 * s)} ${f(cy - 11.5 * s)} ${f(cx + 2.5 * s)} ${f(cy - 12 * s)}C${f(cx + 0.5 * s)} ${f(cy - 10 * s)} ${f(cx)} ${f(cy - 7 * s)} ${f(cx)} ${f(cy - 5 * s)}Z`,
      `M${f(cx)} ${f(cy - 5.5 * s)}C${f(cx - 2.5 * s)} ${f(cy - 9 * s)} ${f(cx - 2 * s)} ${f(cy - 13.5 * s)} ${f(cx + 0.2 * s)} ${f(cy - 14.5 * s)}C${f(cx + 2.2 * s)} ${f(cy - 12.5 * s)} ${f(cx + 2 * s)} ${f(cy - 9 * s)} ${f(cx)} ${f(cy - 5.5 * s)}Z`,
    ];
    this.add(`<path d="${leaves[0]}" fill="${P.leafDark}"/>`);
    this.add(`<path d="${leaves[1]}" fill="${P.leafMid}"/>`);
    this.add(`<path d="${leaves[2]}" fill="${P.leafLight}"/>`);
  }

  /** 桌面陶瓷马克杯（带把手与可选热气）。 */
  mug(cx, cy, cupColor, steam = false) {
    const P = this.pal;
    // 把手
    this.add(
      `<path d="M${f(cx + 2.2)} ${f(cy - 3.6)}C${f(cx + 4.3)} ${f(cy - 3.6)} ${f(cx + 4.3)} ${f(cy - 0.8)} ${f(cx + 2.2)} ${f(cy - 0.8)}" fill="none" stroke="${cupColor}" stroke-width="0.95" stroke-linecap="round"/>`,
    );
    this.cylinder({
      cx,
      yTop: cy - 4.4,
      rx: 2.3,
      ry: 1.0,
      h: 4.4,
      topFill: P.coffee,
      sideA: mix(cupColor, "#FFFFFF", this.dark ? 0.08 : 0.14),
      sideB: mix(cupColor, "#000000", 0.08),
      rim: P.hi,
      rimOp: 0.35,
    });
    if (steam) {
      const sOp = this.dark ? "0.35" : "0.62";
      this.add(
        `<path d="M${f(cx - 0.5)} ${f(cy - 6.0)}q-1.3 -1.8 0 -3.4t0 -3.1" fill="none" stroke="${this.dark ? "#C8D7EA" : "#FFFFFF"}" stroke-opacity="${sOp}" stroke-width="0.85" stroke-linecap="round"/>`,
      );
      this.add(
        `<path d="M${f(cx + 1.1)} ${f(cy - 5.6)}q-1 -1.5 0 -2.8" fill="none" stroke="${this.dark ? "#C8D7EA" : "#FFFFFF"}" stroke-opacity="${this.dark ? "0.24" : "0.42"}" stroke-width="0.7" stroke-linecap="round"/>`,
      );
    }
  }

  /** 绘制 0° 正交薄边框桌面显示器（背面或正面）。 */
  drawMonitor({ cx, baseY, w = 31, h = 16, back = false, idle = false }) {
    const P = this.pal;
    const x = cx - w / 2;
    const standTop = baseY - 3.6;
    const panelBot = baseY - 2.6;
    const panelTop = panelBot - h;
    // 底座
    this.add(
      `<ellipse cx="${f(cx)}" cy="${f(baseY + 0.2)}" rx="6.6" ry="2.1" fill="${P.shadow}" opacity="${this.dark ? "0.32" : "0.14"}"/>`,
    );
    this.slab({
      x: cx - 5.8,
      y: baseY - 1.5,
      w: 11.6,
      d: 2.2,
      h: 0.9,
      rx: 0.6,
      topA: P.metalTopA,
      topB: P.metalTopB,
      frontA: P.metalFrontA,
      frontB: P.metalFrontB,
      hiOp: 0.35,
    });
    // 支架立柱
    this.add(
      `<rect x="${f(cx - 1.5)}" y="${f(standTop - 3)}" width="3" height="6.2" rx="0.6" fill="${P.metalFrontB}"/>`,
    );
    // 机身外壳
    this.slab({
      x,
      y: panelTop - 1.4,
      w,
      d: 1.4,
      h: h,
      rx: 1.4,
      topA: back ? P.metalTopA : P.frameTop,
      topB: back ? P.metalTopB : P.frameMid,
      frontA: back ? P.metalFrontA : P.frameMid,
      frontB: back ? P.metalFrontB : P.frameDark,
      border: P.frameDark,
      borderOp: this.dark ? 0.55 : 0.22,
      hiOp: 0.38,
    });
    if (back) {
      // 现代铝质背面简洁徽标点与走线槽
      this.add(`<circle cx="${f(cx)}" cy="${f(panelTop + h * 0.44)}" r="1.45" fill="${P.hi}" opacity="${this.dark ? "0.3" : "0.58"}"/>`);
      this.add(`<rect x="${f(cx - 5.5)}" y="${f(panelBot - 3.6)}" width="11" height="1.2" rx="0.5" fill="${P.metalDark}" opacity="0.55"/>`);
      return;
    }
    // 屏幕正面面板
    const sx = x + 1.1;
    const sy = panelTop + 0.9;
    const sw = w - 2.2;
    const sh = h - 2.2;
    const sg = idle
      ? this.lin(sx, sy, sx + sw, sy + sh, [[0, P.glassIdleTop], [1, P.glassIdleBot]])
      : this.lin(sx, sy, sx + sw, sy + sh, [[0, P.glassTop], [1, P.glassBot]]);
    this.add(`<rect x="${f(sx)}" y="${f(sy)}" width="${f(sw)}" height="${f(sh)}" rx="0.7" fill="${sg}"/>`);
    if (!idle) {
      // 柔和斜向反光条 + 极暗待机 UI 微光线（正式 working 高亮由 screen-on 覆盖）
      this.add(
        `<polygon points="${f(sx + 0.6)},${f(sy + 0.6)} ${f(sx + 10.5)},${f(sy + 0.6)} ${f(sx + 4.8)},${f(sy + sh - 0.6)} ${f(sx + 0.6)},${f(sy + sh - 0.6)}" fill="${P.glassGlint}" opacity="${this.dark ? "0.1" : "0.14"}"/>`,
      );
      if (this.dark) {
        this.add(`<rect x="${f(sx + 2.5)}" y="${f(sy + 2.8)}" width="${f(sw * 0.42)}" height="0.9" rx="0.4" fill="#60A5FA" opacity="0.28"/>`);
        this.add(`<rect x="${f(sx + 2.5)}" y="${f(sy + 5.1)}" width="${f(sw * 0.62)}" height="0.8" rx="0.4" fill="#94A3B8" opacity="0.2"/>`);
        this.add(`<rect x="${f(sx + 2.5)}" y="${f(sy + 7.4)}" width="${f(sw * 0.34)}" height="0.8" rx="0.4" fill="#7DD3FC" opacity="0.22"/>`);
      }
      // 电源微指示灯
      this.add(`<circle cx="${f(cx + w / 2 - 2.6)}" cy="${f(panelBot - 0.65)}" r="0.5" fill="${this.dark ? P.glowCyan : P.sky}" opacity="${this.dark ? "0.7" : "0.45"}"/>`);
    }
  }

  /** 绘制 0° 正交精致办公桌垫+键盘+鼠标。 */
  deskPad(cx, cy, w, d, padLight, padDark, far = false) {
    const P = this.pal;
    const x = cx - w / 2;
    const y = cy - d / 2;
    const padCol = this.dark ? padDark : padLight;
    this.add(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(d)}" rx="1.4" fill="${padCol}"/>`);
    this.add(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(d)}" rx="1.4" fill="none" stroke="${P.inkLine}" stroke-opacity="${this.dark ? "0.35" : "0.08"}" stroke-width="0.45"/>`);
    // 简约白/深灰机械键盘
    const kw = 13.5, kh = 4.2;
    const kx = cx - kw / 2 - 2.2;
    const ky = far ? cy - kh / 2 + 0.6 : cy - kh / 2 - 0.4;
    this.add(`<rect x="${f(kx)}" y="${f(ky)}" width="${f(kw)}" height="${f(kh)}" rx="0.8" fill="${this.dark ? "#1E2534" : "#F7F8FA"}" stroke="${this.dark ? "#3D495E" : "#C8CFD9"}" stroke-width="0.45"/>`);
    // 键帽微点阵线
    for (let row = 0; row < 3; row++) {
      this.add(
        `<line x1="${f(kx + 1.2)}" y1="${f(ky + 1.05 + row * 1.05)}" x2="${f(kx + kw - 1.2)}" y2="${f(ky + 1.05 + row * 1.05)}" stroke="${this.dark ? "#4E5C75" : "#C0C8D4"}" stroke-width="0.55" stroke-dasharray="1.1 0.55"/>`,
      );
    }
    // 无线鼠标
    const mx = kx + kw + 3.2;
    const my = ky + kh / 2;
    this.add(`<ellipse cx="${f(mx)}" cy="${f(my)}" rx="1.5" ry="2.2" fill="${this.dark ? "#384357" : "#ECEFF4"}" stroke="${this.dark ? "#4B5870" : "#C0C8D4"}" stroke-width="0.4"/>`);
  }

  /** 生成完整纯矢量 SVG 字符串。 */
  toSvg() {
    const [x0, y0, x1, y1] = ORTHO_SPRITES[this.name];
    const w = x1 - x0;
    const h = y1 - y0;
    const defsXml = this.defs.length ? `<defs>${this.defs.join("")}</defs>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w * 2}" height="${h * 2}">${defsXml}${this.body.join("")}</svg>`;
  }
}

// ---------------------------------------------------------------------------
// 34 Sprite Builders (0° Front-Orthographic 2.5D Modern Architecture)
// ---------------------------------------------------------------------------

/** 4人现代双排办公岛（顶左锚点 (0,0)，宽 134.4px，深 38.4px，桌高 26px，中屏风 +14px）。 */
function buildIsland(ctx, screenTheme, variant = 0) {
  const P = ctx.pal;
  const W = 134.4;
  const D = 38.4; // 地板深度 1.2格
  const H = 26;   // 桌高
  const deskY = -H; // -26 顶边
  const col1 = 34.6;
  const col2 = 99.8;
  const idle = screenTheme === "idle";
  const sc =
    screenTheme === "coral"
      ? P.screenCoral
      : screenTheme === "blue"
        ? P.screenBlue
        : screenTheme === "wheat"
          ? P.screenWheat
          : P.screenIdle;

  // 1. 地面接触软阴影
  ctx.rectShadow(1.5, 4, W - 3, D - 4, 6, 0.08, 0.34);

  // 2. 现代工字炭灰钢架桌腿（左右两排 + 中间退缩支腿，落到 y=38.4）
  const legXs = [5.5, W - 10.5, W / 2 - 2];
  // 桌下横梁
  ctx.add(`<rect x="8" y="18" width="${f(W - 16)}" height="3.2" rx="0.8" fill="${P.frameDark}"/>`);
  // 桌下走线挡板（半透明感深灰）
  ctx.add(`<rect x="14" y="15.5" width="${f(W - 28)}" height="9" rx="1" fill="${P.frameMid}" opacity="${ctx.dark ? "0.7" : "0.24"}"/>`);
  for (const lx of legXs) {
    const lw = lx === W / 2 - 2 ? 4 : 5;
    // 立柱
    ctx.slab({
      x: lx,
      y: 12,
      w: lw,
      d: 0,
      h: D - 14.5,
      rx: 0.7,
      topA: P.frameTop,
      frontA: P.frameMid,
      frontB: P.frameDark,
      hiOp: 0.25,
    });
    // 接地调平脚垫
    ctx.add(`<rect x="${f(lx - 1.2)}" y="${f(D - 3)}" width="${f(lw + 2.4)}" height="2.6" rx="0.9" fill="${P.frameDark}"/>`);
    ctx.add(`<rect x="${f(lx - 1.2)}" y="${f(D - 3)}" width="${f(lw + 2.4)}" height="0.7" rx="0.3" fill="${P.frameHi}" opacity="0.4"/>`);
  }

  // 3. 桌面本体（浅白橡木 0° 横平竖直圆角板，顶面 y=-26..+12.4，正立面 3.2px）
  const woodGrain = [
    `<line x1="6" y1="${f(deskY + 6)}" x2="54" y2="${f(deskY + 6)}" stroke="${P.oakGrain}" stroke-width="0.6" stroke-opacity="${ctx.dark ? "0.26" : "0.38"}"/>`,
    `<line x1="72" y1="${f(deskY + 9)}" x2="128" y2="${f(deskY + 9)}" stroke="${P.oakGrain}" stroke-width="0.55" stroke-opacity="${ctx.dark ? "0.22" : "0.34"}"/>`,
    `<line x1="12" y1="${f(deskY + 30)}" x2="66" y2="${f(deskY + 30)}" stroke="${P.oakGrain}" stroke-width="0.6" stroke-opacity="${ctx.dark ? "0.24" : "0.35"}"/>`,
    `<line x1="80" y1="${f(deskY + 33.5)}" x2="126" y2="${f(deskY + 33.5)}" stroke="${P.oakGrain}" stroke-width="0.5" stroke-opacity="${ctx.dark ? "0.2" : "0.32"}"/>`,
    // 桌面中央拼缝微线（双排办公岛特征）
    `<line x1="2" y1="${f(deskY + 19.2)}" x2="${f(W - 2)}" y2="${f(deskY + 19.2)}" stroke="${P.oakEdge}" stroke-width="0.7" stroke-opacity="${ctx.dark ? "0.5" : "0.26"}"/>`,
  ].join("");

  ctx.slab({
    x: 0,
    y: deskY,
    w: W,
    d: D,
    h: 3.6,
    rx: 2.8,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: ctx.dark ? 0.55 : 0.36,
    hiOp: 0.52,
    topExtra: woodGrain,
  });

  // 桌面正中双金属走线盒盖
  for (const gx of [col1, col2]) {
    ctx.add(`<rect x="${f(gx - 8)}" y="${f(deskY + 14.5)}" width="16" height="3.2" rx="0.8" fill="${P.frameMid}" opacity="0.78"/>`);
    ctx.add(`<rect x="${f(gx - 7)}" y="${f(deskY + 15.3)}" width="14" height="0.8" rx="0.4" fill="${P.frameHi}" opacity="0.45"/>`);
  }

  // 4. 远排桌垫与键盘鼠标（远排员工面朝下/观众）
  const padL = ctx.dark ? "#293344" : "#E5E8EE";
  const padD = "#232C3C";
  ctx.deskPad(col1, deskY + 6.2, 27, 8.2, padL, padD, true);
  ctx.deskPad(col2, deskY + 6.2, 27, 8.2, padL, padD, true);

  // 5. 远排两台显示器（背面朝观众，Apple Studio Display 比例，立于 x=34.6 / 99.8）
  ctx.drawMonitor({ cx: col1, baseY: deskY + 10.6, w: 28, h: 14.5, back: true, idle });
  ctx.drawMonitor({ cx: col2, baseY: deskY + 10.6, w: 28, h: 14.5, back: true, idle });

  // 6. 中央圆角毛毡吸音屏风（宽 118.4px，沿桌中线 y=-11 立起，高 13.5px）
  const pX = 7.5;
  const pW = W - 15;
  const pTopY = deskY + 3.2; // 顶面 y = -22.8
  const pH = 13.6;
  // 屏风底影子
  ctx.add(`<rect x="${f(pX)}" y="${f(pTopY + pH + 1.2)}" width="${f(pW)}" height="3.2" rx="1.2" fill="${P.shadow}" opacity="${ctx.dark ? "0.32" : "0.14"}"/>`);
  // 屏风本体（前后微厚 3.2px）
  const fabricLines = [
    `<line x1="${f(pX + 4)}" y1="${f(pTopY + 7)}" x2="${f(pX + pW - 4)}" y2="${f(pTopY + 7)}" stroke="${sc.seam}" stroke-opacity="0.28" stroke-width="0.6" stroke-dasharray="2 2"/>`,
    `<line x1="${f(pX + 4)}" y1="${f(pTopY + 10.8)}" x2="${f(pX + pW - 4)}" y2="${f(pTopY + 10.8)}" stroke="${sc.seam}" stroke-opacity="0.22" stroke-width="0.6" stroke-dasharray="2 2"/>`,
  ].join("");
  ctx.slab({
    x: pX,
    y: pTopY,
    w: pW,
    d: 3.0,
    h: pH,
    rx: 2.0,
    topA: sc.top,
    frontA: sc.frontA,
    frontB: sc.frontB,
    border: sc.seam,
    borderOp: ctx.dark ? 0.55 : 0.35,
    hiOp: 0.44,
    frontExtra: fabricLines,
  });
  // 铝合金固定夹（3 枚）
  for (const cx of [pX + 16, W / 2, pX + pW - 16]) {
    ctx.add(`<rect x="${f(cx - 2.2)}" y="${f(pTopY + pH + 1.2)}" width="4.4" height="3.2" rx="0.6" fill="${P.frameMid}"/>`);
    ctx.add(`<rect x="${f(cx - 1.6)}" y="${f(pTopY + pH + 1.4)}" width="3.2" height="0.8" rx="0.3" fill="${P.frameHi}" opacity="0.5"/>`);
  }

  // 7. 桌面小物件（左/中/右：咖啡杯、迷你盆栽、便签本）
  const cupColors = [P.coral, P.sky, P.mustard, P.sage, P.cream, P.coralSoft];
  if (!idle) {
    ctx.mug(W / 2 - 4, deskY + 28.5, cupColors[variant % cupColors.length], true);
    ctx.miniPlant(W / 2 + 5.5, deskY + 26.8, 0.78);
    // 左角小便签本与笔
    ctx.add(`<rect x="6.5" y="${f(deskY + 25.5)}" width="9" height="6.8" rx="0.9" fill="${ctx.dark ? "#4B5568" : "#FFFDF7"}" stroke="${P.oakEdge}" stroke-width="0.45"/>`);
    ctx.add(`<line x1="8" y1="${f(deskY + 27.6)}" x2="14" y2="${f(deskY + 27.6)}" stroke="${P.sky}" stroke-width="0.55" opacity="0.65"/>`);
    ctx.add(`<line x1="8" y1="${f(deskY + 29.5)}" x2="12.5" y2="${f(deskY + 29.5)}" stroke="${P.coral}" stroke-width="0.55" opacity="0.55"/>`);
    // 右角极简笔筒
    ctx.cylinder({
      cx: W - 9.5,
      yTop: deskY + 24.5,
      rx: 2.3,
      ry: 0.9,
      h: 4.5,
      topFill: P.frameDark,
      sideA: P.potStoneA,
      sideB: P.potStoneB,
      rim: P.hi,
      rimOp: 0.25,
    });
    ctx.add(`<line x1="${f(W - 10.3)}" y1="${f(deskY + 24.4)}" x2="${f(W - 11.4)}" y2="${f(deskY + 20.6)}" stroke="${P.coral}" stroke-width="1" stroke-linecap="round"/>`);
    ctx.add(`<line x1="${f(W - 8.7)}" y1="${f(deskY + 24.5)}" x2="${f(W - 7.8)}" y2="${f(deskY + 21.1)}" stroke="${P.mustard}" stroke-width="1" stroke-linecap="round"/>`);
  } else {
    // 无人待机桌：仅保留整洁小笔记本与无热气静置杯
    ctx.mug(W / 2 - 2, deskY + 28.5, P.whiteFrontB, false);
    ctx.add(`<rect x="7" y="${f(deskY + 26)}" width="9" height="6.2" rx="0.9" fill="${ctx.dark ? "#2E3647" : "#EDEFF3"}" stroke="${P.whiteBorder}" stroke-width="0.4"/>`);
  }

  // 8. 近排桌垫与键盘鼠标（放在显示器前面，靠近观众 edge）
  ctx.deskPad(col1, deskY + 31.2, 27, 8.2, padL, padD, false);
  ctx.deskPad(col2, deskY + 31.2, 27, 8.2, padL, padD, false);

  // 9. 近排两台显示器（屏幕朝向观众/近排员工，与 screen-on 锚点 (col1/col2, i) 严丝合缝）
  //    屏幕矩形范围为 x = cx-14..cx+14, y = -20..-6！
  ctx.drawMonitor({ cx: col1, baseY: deskY + 23.6, w: 30, h: 15.8, back: false, idle });
  ctx.drawMonitor({ cx: col2, baseY: deskY + 23.6, w: 30, h: 15.8, back: false, idle });
}

/** 发光屏幕叠加层：精确对齐 island 近排显示器屏幕矩形 (x: -14..14, y: -20.1..-6.1)。 */
function buildScreenOn(ctx) {
  const sx = -13.9;
  const sy = -20.1;
  const sw = 27.8;
  const sh = 13.8;
  // 外溢蓝白柔光（桌面反光 + 屏周微光）
  const halo = ctx.rad(0, -13, 17.5, [
    [0, ctx.dark ? "#38BDF8" : "#60A5FA", ctx.dark ? 0.34 : 0.16],
    [0.55, ctx.dark ? "#2563EB" : "#93C5FD", ctx.dark ? 0.12 : 0.05],
    [1, "#60A5FA", 0],
  ]);
  ctx.add(`<circle cx="0" cy="-13" r="17.5" fill="${halo}"/>`);
  // 桌面前缘蓝白微光反射池（柔和自然不抢键盘）
  const wash = ctx.rad(0, -1.5, 13.5, [
    [0, ctx.dark ? "#7DD3FC" : "#93C5FD", ctx.dark ? 0.18 : 0.1],
    [1, "#60A5FA", 0],
  ]);
  ctx.add(`<ellipse cx="0" cy="-1.5" rx="13.5" ry="4.6" fill="${wash}"/>`);

  // 屏幕内发光基底
  const bg = ctx.lin(sx, sy, sx + sw, sy + sh, [
    [0, ctx.dark ? "#1E3A6D" : "#2D4A82"],
    [0.5, ctx.dark ? "#1D4ED8" : "#355B9E"],
    [1, ctx.dark ? "#0F2952" : "#243B6B"],
  ]);
  ctx.add(`<rect x="${f(sx)}" y="${f(sy)}" width="${f(sw)}" height="${f(sh)}" rx="0.8" fill="${bg}"/>`);
  // 顶部窗口栏
  ctx.add(`<rect x="${f(sx + 0.5)}" y="${f(sy + 0.5)}" width="${f(sw - 1)}" height="2.1" rx="0.4" fill="#FFFFFF" opacity="0.14"/>`);
  ctx.add(`<circle cx="${f(sx + 2)}" cy="${f(sy + 1.55)}" r="0.48" fill="#F87171"/>`);
  ctx.add(`<circle cx="${f(sx + 3.5)}" cy="${f(sy + 1.55)}" r="0.48" fill="#FBBF24"/>`);
  ctx.add(`<circle cx="${f(sx + 5)}" cy="${f(sy + 1.55)}" r="0.48" fill="#4ADE80"/>`);
  // 左侧文件树窄栏
  ctx.add(`<rect x="${f(sx + 0.6)}" y="${f(sy + 3)}" width="4.4" height="${f(sh - 3.6)}" rx="0.3" fill="#0B1324" opacity="0.35"/>`);
  ctx.add(`<rect x="${f(sx + 1.4)}" y="${f(sy + 4.1)}" width="2.8" height="0.7" rx="0.3" fill="#93C5FD" opacity="0.7"/>`);
  ctx.add(`<rect x="${f(sx + 1.4)}" y="${f(sy + 5.7)}" width="2.2" height="0.7" rx="0.3" fill="#CBD5E1" opacity="0.5"/>`);
  ctx.add(`<rect x="${f(sx + 1.4)}" y="${f(sy + 7.3)}" width="2.6" height="0.7" rx="0.3" fill="#7DD3FC" opacity="0.55"/>`);
  // 主编辑区发光代码行
  const lines = [
    [6.6, 4.1, 10.5, "#FDE047"],
    [8.0, 5.9, 14.8, "#7DD3FC"],
    [8.0, 7.7, 9.2, "#FCA5A5"],
    [6.6, 9.5, 13.0, "#E0F2FE"],
    [8.0, 11.3, 8.0, "#86EFAC"],
  ];
  for (const [lx, ly, lw, col] of lines) {
    ctx.add(`<rect x="${f(sx + lx)}" y="${f(sy + ly)}" width="${f(lw)}" height="0.95" rx="0.45" fill="${col}"/>`);
  }
  // 屏幕微光边缘高光
  ctx.add(`<rect x="${f(sx)}" y="${f(sy)}" width="${f(sw)}" height="${f(sh)}" rx="0.8" fill="none" stroke="#93C5FD" stroke-opacity="${ctx.dark ? "0.65" : "0.38"}" stroke-width="0.55"/>`);
}

/** 五爪滑轮底盘（远/近排椅共用）。 */
function drawChairBase(ctx, cy = 2) {
  const P = ctx.pal;
  ctx.shadow(0, cy + 2.5, 13, 5.2, 0.09, 0.34);
  const arms = [
    [-11, -3],
    [11, -3],
    [-8, 5.5],
    [8, 5.5],
    [0, 6.8],
  ];
  for (const [ax, ay] of arms) {
    ctx.add(`<line x1="0" y1="${f(cy - 1)}" x2="${f(ax)}" y2="${f(cy + ay)}" stroke="${P.frameMid}" stroke-width="2.1" stroke-linecap="round"/>`);
    ctx.add(`<circle cx="${f(ax)}" cy="${f(cy + ay + 0.8)}" r="1.45" fill="${P.frameDark}"/>`);
    ctx.add(`<circle cx="${f(ax - 0.3)}" cy="${f(cy + ay + 0.5)}" r="0.55" fill="${P.frameHi}" opacity="0.5"/>`);
  }
  // 气压棒
  ctx.add(`<rect x="-1.8" y="${f(cy - 13)}" width="3.6" height="12.5" rx="0.9" fill="${P.metalFrontB}"/>`);
  ctx.add(`<rect x="-1.2" y="${f(cy - 13)}" width="1.1" height="12" rx="0.5" fill="${P.metalTopA}" opacity="0.55"/>`);
}

/** 远排人体工学椅（高靠背在人后，锚点在地板 (0,0)）。 */
function buildChairFar(ctx) {
  const P = ctx.pal;
  drawChairBase(ctx, 2);
  // 扶手支架与软垫
  for (const sx of [-1, 1]) {
    ctx.add(`<path d="M${f(sx * 9.5)} -14L${f(sx * 12.2)} -16L${f(sx * 12.2)} -24" fill="none" stroke="${P.frameDark}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`);
    ctx.slab({
      x: sx < 0 ? -14.6 : 9.8,
      y: -25.4,
      w: 4.8,
      d: 2.2,
      h: 1.4,
      rx: 0.9,
      topA: P.frameTop,
      frontA: P.frameMid,
      frontB: P.frameDark,
      hiOp: 0.3,
    });
  }
  // 坐垫
  ctx.slab({
    x: -11.5,
    y: -17.5,
    w: 23,
    d: 7.5,
    h: 3.4,
    rx: 2.6,
    topA: P.sofaSeatA,
    topB: P.sofaSeatB,
    frontA: P.sofaFrontA,
    frontB: P.sofaFrontB,
    border: P.frameDark,
    borderOp: 0.25,
    hiOp: 0.35,
  });
  // 网布高靠背（在远排人背后）
  const meshBg = ctx.lin(0, -40, 0, -15, [[0, P.frameTop], [1, P.frameDark]]);
  ctx.add(`<rect x="-10.8" y="-39.5" width="21.6" height="23.5" rx="4.5" fill="${P.frameDark}"/>`);
  ctx.add(`<rect x="-9.2" y="-37.8" width="18.4" height="20.2" rx="3.4" fill="${meshBg}"/>`);
  // 透气横向网布纹理
  for (let y = -34.5; y <= -20.5; y += 2.6) {
    ctx.add(`<line x1="-8" y1="${f(y)}" x2="8" y2="${f(y)}" stroke="${P.frameHi}" stroke-opacity="0.32" stroke-width="0.65"/>`);
  }
  // 顶部腰靠/头枕软条
  ctx.add(`<rect x="-7.4" y="-44" width="14.8" height="4.8" rx="2.2" fill="${P.frameMid}" stroke="${P.frameDark}" stroke-width="0.5"/>`);
  ctx.add(`<line x1="-5" y1="-42.8" x2="5" y2="-42.8" stroke="${P.frameHi}" stroke-opacity="0.4" stroke-width="0.7" stroke-linecap="round"/>`);
  // 人体工学腰托弧线
  ctx.add(`<path d="M-8.5 -24Q0 -22.2 8.5 -24" fill="none" stroke="${P.frameHi}" stroke-opacity="0.5" stroke-width="1.3" stroke-linecap="round"/>`);
}

/** 近排人体工学椅坐垫 + 五爪底座。 */
function buildChairSeat(ctx) {
  const P = ctx.pal;
  drawChairBase(ctx, 2);
  // 左右小扶手
  for (const sx of [-1, 1]) {
    ctx.add(`<path d="M${f(sx * 9.5)} -12L${f(sx * 12)} -13.5L${f(sx * 12)} -19.5" fill="none" stroke="${P.frameDark}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`);
    ctx.add(`<rect x="${f(sx < 0 ? -14.3 : 9.7)}" y="-20.8" width="4.6" height="2.4" rx="1" fill="${P.frameTop}"/>`);
  }
  // 圆润坐垫
  ctx.slab({
    x: -11.5,
    y: -15.5,
    w: 23,
    d: 7.5,
    h: 3.4,
    rx: 2.8,
    topA: P.sofaSeatA,
    topB: P.sofaSeatB,
    frontA: P.sofaFrontA,
    frontB: P.sofaFrontB,
    border: P.frameDark,
    borderOp: 0.28,
    hiOp: 0.36,
  });
}

/** 近排高靠背（压在背坐员工身前遮挡腰背）。 */
function buildChairBackNear(ctx) {
  const P = ctx.pal;
  // 底部连接脊杆（向下延伸至坐垫背面）
  ctx.add(`<path d="M-2.2 -12L-2.2 2Q0 3.2 2.2 2L2.2 -12Z" fill="${P.frameDark}"/>`);
  ctx.add(`<rect x="-1.2" y="-11" width="1.1" height="11.5" rx="0.5" fill="${P.frameHi}" opacity="0.38"/>`);
  // 靠背外框
  ctx.add(`<rect x="-12" y="-34.5" width="24" height="24" rx="4.8" fill="${P.frameDark}"/>`);
  // 透气背板渐变
  const bg = ctx.lin(0, -33, 0, -11, [[0, P.frameTop], [0.55, P.frameMid], [1, P.frameDark]]);
  ctx.add(`<rect x="-10.3" y="-32.8" width="20.6" height="20.6" rx="3.4" fill="${bg}"/>`);
  // 背面 Y 型现代人体工学脊骨骨架
  ctx.add(`<path d="M-7.5 -24.5L0 -18.5L7.5 -24.5M0 -18.5L0 -12" fill="none" stroke="${P.frameHi}" stroke-opacity="0.45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`);
  // 横向透气网线
  for (let y = -30; y <= -16; y += 3) {
    ctx.add(`<line x1="-8.8" y1="${f(y)}" x2="8.8" y2="${f(y)}" stroke="${P.frameDark}" stroke-opacity="0.35" stroke-width="0.65"/>`);
  }
  // 顶边圆润高光 & 可调节头枕
  ctx.add(`<rect x="-7.6" y="-39.5" width="15.2" height="5.2" rx="2.4" fill="${P.frameMid}" stroke="${P.frameDark}" stroke-width="0.55"/>`);
  ctx.add(`<line x1="-5.2" y1="-38.3" x2="5.2" y2="-38.3" stroke="${P.hi}" stroke-opacity="${ctx.dark ? "0.22" : "0.42"}" stroke-width="0.75" stroke-linecap="round"/>`);
}

/** 现代协作答疑台：顶左锚点 (0,0)，宽 124.8px，深 30.4px（浅橡木竖格栅+哑光白+双屏+笔记本+小绿植）。 */
function buildHelpDesk(ctx) {
  const P = ctx.pal;
  const W = 124.8;
  const D = 30.4;
  const H = 30;
  const deskY = -H; // -30

  // 接触阴影
  ctx.rectShadow(1.5, 4, W - 3, D - 3, 6, 0.09, 0.36);

  // 底部深炭灰踢脚槽
  ctx.add(`<rect x="3" y="${f(D - 4.5)}" width="${f(W - 6)}" height="4.5" rx="1" fill="${P.frameDark}"/>`);

  // 前立面主柜体（浅木竖格栅面板 + 右侧哑光白接待挡板）
  const frontTopY = deskY + D; // +0.4
  const bodyH = H - 3.5; // 26.5
  ctx.slab({
    x: 0,
    y: frontTopY,
    w: W,
    d: 0,
    h: bodyH,
    rx: 2.2,
    topA: P.oakTopA,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: ctx.dark ? 0.55 : 0.3,
    hiOp: 0,
  });
  // 浅橡木竖格栅（左段 x=4..82，精细建筑韵律）
  for (let sx = 4.5; sx <= 81.5; sx += 4.2) {
    ctx.add(`<rect x="${f(sx)}" y="${f(frontTopY + 1.5)}" width="2.4" height="${f(bodyH - 3.2)}" rx="0.6" fill="${ctx.lin(sx, frontTopY, sx, frontTopY + bodyH, [[0, P.oakSlatA], [1, P.oakSlatB]])}"/>`);
    ctx.add(`<line x1="${f(sx + 2.65)}" y1="${f(frontTopY + 1.8)}" x2="${f(sx + 2.65)}" y2="${f(frontTopY + bodyH - 1.8)}" stroke="${P.oakEdge}" stroke-opacity="${ctx.dark ? "0.65" : "0.35"}" stroke-width="0.6"/>`);
  }
  // 右侧哑光白协作区与底部暖光灯带
  ctx.slab({
    x: 84,
    y: frontTopY + 0.5,
    w: 39.5,
    d: 0,
    h: bodyH - 0.5,
    rx: 1.5,
    topA: P.whiteTopA,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: 0.4,
    hiOp: 0,
  });
  // 右侧面板上的极简几何标识徽章（禁止 <text>）
  ctx.add(`<rect x="92" y="${f(frontTopY + 8)}" width="23.5" height="9.5" rx="2.2" fill="${ctx.dark ? "#1E293B" : "#F0F4FA"}" stroke="${ctx.dark ? "#3B82F6" : "#93C5FD"}" stroke-width="0.7" stroke-opacity="0.75"/>`);
  ctx.add(`<circle cx="97" cy="${f(frontTopY + 12.75)}" r="2.2" fill="${ctx.dark ? P.glowCyan : P.sky}"/>`);
  ctx.add(`<rect x="101.2" y="${f(frontTopY + 11.1)}" width="11" height="1.3" rx="0.6" fill="${ctx.dark ? "#CBD5E1" : "#475569"}"/>`);
  ctx.add(`<rect x="101.2" y="${f(frontTopY + 13.4)}" width="7.2" height="1.1" rx="0.5" fill="${ctx.dark ? "#64748B" : "#94A3B8"}"/>`);
  // 踢脚线柔和灯带（暗色尤为精致）
  ctx.add(`<rect x="6" y="${f(D - 4.4)}" width="${f(W - 12)}" height="1.4" rx="0.7" fill="${ctx.dark ? "#FFE099" : "#F5DFB0"}" opacity="${ctx.dark ? "0.48" : "0.25"}"/>`);

  // 顶面哑光暖白台面（宽 124.8px, 深 30.4px）
  ctx.slab({
    x: -1.5,
    y: deskY,
    w: W + 3,
    d: D,
    h: 3.4,
    rx: 2.8,
    topA: P.whiteTopA,
    topB: P.whiteTopB,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: ctx.dark ? 0.6 : 0.45,
    hiOp: 0.58,
  });
  // 左段稍高的接待置物台眉（浅橡木）
  ctx.slab({
    x: 0,
    y: deskY - 6,
    w: 78,
    d: 8.5,
    h: 2.8,
    rx: 1.8,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: 0.38,
    hiOp: 0.48,
  });

  // 桌面双联屏（背朝观众，拉开间距更透气）
  ctx.drawMonitor({ cx: 26, baseY: deskY + 12.5, w: 26.5, h: 14.5, back: true });
  ctx.drawMonitor({ cx: 59, baseY: deskY + 12.5, w: 26.5, h: 14.5, back: true });

  // 银灰笔记本电脑（正面微开合，位于右侧白台面）
  const lx = 87.5, ly = deskY + 14.5;
  ctx.add(`<rect x="${f(lx)}" y="${f(ly)}" width="20.5" height="9.5" rx="1.2" fill="${P.metalTopB}" stroke="${P.metalDark}" stroke-width="0.45"/>`);
  // 键区
  ctx.add(`<rect x="${f(lx + 1.8)}" y="${f(ly + 1.7)}" width="16.8" height="4.5" rx="0.6" fill="${P.frameMid}" opacity="0.72"/>`);
  // 触控板
  ctx.add(`<rect x="${f(lx + 7.2)}" y="${f(ly + 6.9)}" width="6" height="2" rx="0.4" fill="${P.metalFrontB}"/>`);
  // 掀起的显示屏背壳（精致微扁比例）
  ctx.slab({
    x: lx,
    y: ly - 11.4,
    w: 20.5,
    d: 1.1,
    h: 10.6,
    rx: 1.1,
    topA: P.metalTopA,
    frontA: P.metalFrontA,
    frontB: P.metalFrontB,
    border: P.metalDark,
    borderOp: 0.35,
    hiOp: 0.44,
    frontExtra: `<circle cx="${f(lx + 10.25)}" cy="${f(ly - 5.2)}" r="1.15" fill="${P.hi}" opacity="${ctx.dark ? "0.3" : "0.62"}"/>`,
  });

  // 左侧台面小绿植与精致问询指示小立牌
  ctx.miniPlant(9, deskY - 2.4, 0.92);
  ctx.add(`<rect x="112" y="${f(deskY + 19.6)}" width="8.5" height="1.5" rx="0.6" fill="${P.frameMid}"/>`);
  ctx.slab({
    x: 112.8,
    y: deskY + 14.5,
    w: 6.9,
    d: 1.5,
    h: 4.2,
    rx: 0.9,
    topA: P.coralSoft,
    frontA: P.coral,
    frontB: mix(P.coral, "#000000", 0.14),
    hiOp: 0.35,
    frontExtra: `<rect x="114.2" y="${f(deskY + 17.5)}" width="4.1" height="0.9" rx="0.4" fill="#FFFFFF" opacity="0.72"/>`,
  });
}

/** 现代三人布艺沙发：顶左锚点 (0,0)，宽 153.6px，深 35.2px（3座对齐 x=31.2 / 76.8 / 122.4）。 */
function buildSofa(ctx) {
  const P = ctx.pal;
  const W = 153.6;
  const D = 35.2;
  const seatCenters = [31.2, 76.8, 122.4];

  // 接触阴影
  ctx.rectShadow(2, 5, W - 4, D - 2, 7, 0.1, 0.38);

  // 4 根北欧圆锥橡木矮腿
  for (const lx of [11, 56, 97, W - 11]) {
    ctx.add(`<path d="M${f(lx - 2.4)} ${f(D - 7)}L${f(lx - 1.5)} ${f(D + 2.2)}L${f(lx + 1.5)} ${f(D + 2.2)}L${f(lx + 2.4)} ${f(D - 7)}Z" fill="${P.oakFrontB}"/>`);
  }

  // 底座木质外框裙边
  ctx.slab({
    x: 0,
    y: 12,
    w: W,
    d: D - 17,
    h: 5.2,
    rx: 3,
    topA: P.oakTopB,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: ctx.dark ? 0.5 : 0.3,
    hiOp: 0.25,
  });

  // 高厚柔软靠背（顶边 y = -36，背厚 12px）
  ctx.slab({
    x: 1,
    y: -36,
    w: W - 2,
    d: 12.5,
    h: 22,
    rx: 5.2,
    topA: P.sofaBackA,
    topB: P.sofaBackB,
    frontA: P.sofaSeatA,
    frontB: P.sofaFrontB,
    border: P.sofaSeam,
    borderOp: 0.35,
    hiOp: 0.38,
  });

  // 3 块饱满靠背抱枕垫（对齐 x=31.2 / 76.8 / 122.4）
  const cW = 43.2;
  for (const cx of seatCenters) {
    ctx.slab({
      x: cx - cW / 2,
      y: -31,
      w: cW,
      d: 7,
      h: 17,
      rx: 4.5,
      topA: mix(P.sofaBackA, "#FFFFFF", ctx.dark ? 0.04 : 0.08),
      topB: P.sofaBackB,
      frontA: P.sofaSeatA,
      frontB: P.sofaSeatB,
      border: P.sofaSeam,
      borderOp: 0.3,
      hiOp: 0.32,
      frontExtra: `<circle cx="${f(cx)}" cy="${f(-16.5)}" r="1.1" fill="${P.sofaSeam}" opacity="0.45"/>`,
    });
  }

  // 3 块坐垫（对齐 x=31.2 / 76.8 / 122.4，前缘 y=20.5，厚 9.5px）
  for (const cx of seatCenters) {
    ctx.slab({
      x: cx - cW / 2,
      y: -14,
      w: cW,
      d: 34.5,
      h: 10.5,
      rx: 4.2,
      topA: P.sofaSeatA,
      topB: P.sofaSeatB,
      frontA: P.sofaFrontA,
      frontB: P.sofaFrontB,
      border: P.sofaSeam,
      borderOp: 0.35,
      hiOp: 0.42,
      frontExtra: `<line x1="${f(cx - cW / 2 + 4)}" y1="26" x2="${f(cx + cW / 2 - 4)}" y2="26" stroke="${P.sofaSeam}" stroke-opacity="0.32" stroke-width="0.6" stroke-dasharray="3 2"/>`,
    });
  }

  // 两侧精致莫兰迪抱枕（内收避开扶手轮廓）
  const drawPillow = (cx, cy, rot, fillA, fillB) => {
    ctx.add(
      `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${rot})"><rect x="-8" y="-8" width="16" height="15" rx="3.8" fill="${ctx.lin(-8, -8, 8, 7, [[0, fillA], [1, fillB]])}" stroke="${P.inkLine}" stroke-opacity="0.16" stroke-width="0.5"/><line x1="-4.5" y1="-5.8" x2="4.5" y2="-5.8" stroke="${P.hi}" stroke-opacity="0.28" stroke-width="0.7" stroke-linecap="round"/></g>`,
    );
  };
  drawPillow(23.5, -13, -10, P.coralSoft, P.coral);
  drawPillow(130.5, -13, 10, P.mustard, mix(P.mustard, "#7A5B14", 0.25));
  drawPillow(118.5, -16, -6, P.cream, mix(P.cream, "#A89C89", 0.25));

  // 左右宽扶手（x=0..10 与 x=143.6..153.6）
  for (const ax of [0, W - 10.6]) {
    ctx.slab({
      x: ax,
      y: -21,
      w: 10.6,
      d: 44,
      h: 9,
      rx: 3.4,
      topA: P.sofaBackA,
      topB: P.sofaBackB,
      frontA: P.sofaFrontA,
      frontB: P.sofaFrontB,
      border: P.sofaSeam,
      borderOp: 0.4,
      hiOp: 0.44,
    });
  }
}

/** 现代原木圆角茶几：中心锚点 (0,0)，托盘+拿铁/冰美式+设计杂志+柑橘。 */
function buildCoffeeTable(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 7, 31, 10.5, 0.1, 0.36);

  // 4 根细长外撇橡木腿
  const legs = [
    [-26, 7, -28.5, 16.5],
    [26, 7, 28.5, 16.5],
    [-22, 1, -23.5, 10],
    [22, 1, 23.5, 10],
  ];
  for (const [x1, y1, x2, y2] of legs) {
    ctx.add(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${P.oakEdge}" stroke-width="2.9" stroke-linecap="round"/>`);
  }

  // 圆角原木桌面
  ctx.slab({
    x: -33,
    y: -17,
    w: 66,
    d: 25,
    h: 3.8,
    rx: 6.5,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: ctx.dark ? 0.55 : 0.35,
    hiOp: 0.5,
    topExtra: `<line x1="-22" y1="-9" x2="18" y2="-9" stroke="${P.oakGrain}" stroke-opacity="0.34" stroke-width="0.6"/>`,
  });

  // 设计杂志（纯色块几何排版封面，严禁 <text>）
  ctx.add(`<rect x="-24" y="-12" width="17" height="12.5" rx="0.9" fill="${ctx.dark ? "#2E3A4D" : "#FFFFFF"}" stroke="${P.whiteBorder}" stroke-width="0.45"/>`);
  ctx.add(`<rect x="-22" y="-10" width="6.5" height="6.5" rx="0.6" fill="${P.coral}"/>`);
  ctx.add(`<circle cx="-11.5" cy="-6.8" r="2.6" fill="${P.sky}"/>`);
  ctx.add(`<rect x="-22" y="-2.1" width="12.5" height="0.9" rx="0.4" fill="${ctx.dark ? "#7C8AA1" : "#64748B"}"/>`);

  // 哑光米白圆角托盘
  ctx.slab({
    x: -2,
    y: -13.5,
    w: 27,
    d: 14.5,
    h: 1.6,
    rx: 3.2,
    topA: P.whiteTopA,
    topB: P.whiteTopB,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: 0.45,
    hiOp: 0.35,
  });

  // 热拿铁咖啡杯（带奶泡拉花心形）
  ctx.cylinder({
    cx: 5.5,
    yTop: -10.5,
    rx: 3.4,
    ry: 1.6,
    h: 4.5,
    topFill: P.coffee,
    sideA: P.cream,
    sideB: mix(P.cream, "#A89B87", 0.2),
    rim: P.hi,
    rimOp: 0.4,
  });
  ctx.add(`<circle cx="5.5" cy="-10.5" r="1.1" fill="${P.latte}" opacity="0.9"/>`);

  // 冰美式玻璃杯 + 吸管
  ctx.cylinder({
    cx: 15.5,
    yTop: -12.5,
    rx: 2.8,
    ry: 1.2,
    h: 7.5,
    topFill: P.skySoft,
    sideA: P.coffee,
    sideB: mix(P.coffee, "#1A0D07", 0.3),
    rim: P.hi,
    rimOp: 0.45,
  });
  ctx.add(`<line x1="16.2" y1="-12.5" x2="18.2" y2="-17.5" stroke="${P.coral}" stroke-width="1" stroke-linecap="round"/>`);

  // 小白碟上的两颗新鲜柑橘
  ctx.add(`<ellipse cx="10.5" cy="-2.2" rx="5.2" ry="2.2" fill="${P.whiteFrontA}" stroke="${P.whiteBorder}" stroke-width="0.4"/>`);
  ctx.add(`<circle cx="8.8" cy="-3.2" r="2.3" fill="${P.citrus}"/>`);
  ctx.add(`<circle cx="12.2" cy="-2.8" r="2.1" fill="${mix(P.citrus, "#FFC15A", 0.22)}"/>`);
  ctx.add(`<circle cx="8.1" cy="-3.9" r="0.6" fill="#FFFFFF" opacity="0.4"/>`);
}

/** 圆润 2.5D 现代豆袋沙发与前缘遮挡层（中心锚点 (0,0)）。 */
function buildBeanbag(ctx, color, frontOnly = false) {
  const P = ctx.pal;
  const topA = color === "yellow" ? P.bbYellowTopA : P.bbBlueTopA;
  const topB = color === "yellow" ? P.bbYellowTopB : P.bbBlueTopB;
  const lip = color === "yellow" ? P.bbYellowLip : P.bbBlueLip;
  const dip = color === "yellow" ? P.bbYellowDip : P.bbBlueDip;
  const hi = color === "yellow" ? "#FFF0B3" : "#CFE4FA";

  if (!frontOnly) {
    ctx.shadow(0, 6, 22, 10, 0.1, 0.35);
    const bodyGrad = ctx.lin(0, -21, 0, 14, [[0, topA], [0.58, topB], [1, lip]]);
    ctx.add(
      `<path d="M-21 1C-21 -12 -16 -20.5 0 -20.5C16 -20.5 21 -12 21 1C21 10 13 15 0 15C-13 15 -21 10 -21 1Z" fill="${bodyGrad}"/>`,
    );
    // 凹陷坐窝与柔和饱满高光
    const dipGrad = ctx.lin(0, -14, 0, 5, [[0, dip], [1, lip]]);
    ctx.add(`<ellipse cx="0" cy="-4.5" rx="13.5" ry="7.2" fill="${dipGrad}" opacity="0.92"/>`);
    ctx.add(`<ellipse cx="-5.5" cy="-12.5" rx="6.2" ry="2.2" fill="${hi}" opacity="${ctx.dark ? "0.1" : "0.24"}"/>`);
    // 缝线与顶部柔软高光
    ctx.add(`<path d="M-12 -14.5Q0 -18 12 -14.5" fill="none" stroke="${hi}" stroke-opacity="${ctx.dark ? "0.26" : "0.65"}" stroke-width="1.1" stroke-linecap="round"/>`);
    ctx.add(`<path d="M-14 -2Q-15.5 6 -10 12.2" fill="none" stroke="${lip}" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>`);
    ctx.add(`<path d="M14 -2Q15.5 6 10 12.2" fill="none" stroke="${lip}" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>`);
    // 侧边织物小标签（稳妥置于 -front 上沿上方，避免拼缝露半边）
    ctx.add(`<rect x="17.2" y="-8.5" width="3.2" height="1.9" rx="0.45" fill="${P.cream}" opacity="0.82"/>`);
    return;
  }

  // 前缘遮挡层：仅覆盖 y=-6..+15 的前包边，无缝贴合坐姿人物下半身
  const fGrad = ctx.lin(0, -6, 0, 15, [[0, topA], [0.55, topB], [1, lip]]);
  ctx.add(
    `<path d="M-20.8 -4.5C-21.2 -0.5 -21.2 2 -21 4C-20 11 -12 15 0 15C12 15 20 11 21 4C21.2 2 21.2 -0.5 20.8 -4.5Q0 3.2 -20.8 -4.5Z" fill="${fGrad}"/>`,
  );
  ctx.add(`<path d="M-20.4 -4.1Q0 3.4 20.4 -4.1" fill="none" stroke="${hi}" stroke-opacity="${ctx.dark ? "0.2" : "0.52"}" stroke-width="0.9" stroke-linecap="round"/>`);
  ctx.add(`<path d="M-13.5 0.2Q-14 7 -10 12.2M13.5 0.2Q14 7 10 12.2" fill="none" stroke="${lip}" stroke-opacity="0.4" stroke-width="0.85" stroke-linecap="round"/>`);
}

/** 现代意式咖啡 / 即热直饮水吧台（中心锚点 (0,0)）。 */
function buildDrinkTap(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 11, 20, 7.2, 0.1, 0.36);

  // 底层哑光白+橡木柜
  ctx.slab({
    x: -18.5,
    y: -26,
    w: 37,
    d: 14,
    h: 27,
    rx: 2,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: ctx.dark ? 0.55 : 0.4,
    hiOp: 0.48,
    frontExtra: [
      `<line x1="0" y1="-9" x2="0" y2="12" stroke="${P.whiteBorder}" stroke-width="0.7"/>`,
      // 精致底部木饰面横条与抽屉细缝
      `<line x1="-16.5" y1="-7.5" x2="16.5" y2="-7.5" stroke="${P.whiteBorder}" stroke-opacity="0.55" stroke-width="0.55"/>`,
      `<rect x="-13.5" y="-4.5" width="7.2" height="5.2" rx="0.8" fill="${P.oakTopB}" opacity="0.5"/>`,
      `<rect x="-12.2" y="-2.6" width="4.6" height="1.1" rx="0.4" fill="${P.cream}" opacity="0.7"/>`,
      `<rect x="-3.2" y="-5" width="1.1" height="5" rx="0.5" fill="${P.frameMid}"/>`,
      `<rect x="2.1" y="-5" width="1.1" height="5" rx="0.5" fill="${P.frameMid}"/>`,
      `<rect x="-16" y="13" width="32" height="2.2" rx="0.6" fill="${P.frameDark}"/>`,
    ].join(""),
  });

  // 左侧意式半自动咖啡机（拉丝不锈钢 + 双冲煮头）
  ctx.slab({
    x: -16.5,
    y: -46,
    w: 18.5,
    d: 8,
    h: 17,
    rx: 1.5,
    topA: P.metalTopA,
    topB: P.metalTopB,
    frontA: P.metalFrontA,
    frontB: P.metalFrontB,
    border: P.metalDark,
    borderOp: 0.45,
    hiOp: 0.5,
    frontExtra: [
      // 深灰冲煮腔
      `<rect x="-14.5" y="-32" width="14.5" height="9.5" rx="0.8" fill="${P.frameDark}"/>`,
      // 沥水金属托盘
      `<rect x="-15" y="-22.6" width="15.5" height="1.8" rx="0.4" fill="${P.metalTopB}"/>`,
      // 冲煮头与手柄
      `<rect x="-10.6" y="-32.5" width="5.2" height="3.2" rx="0.5" fill="${P.metalFrontA}"/>`,
      `<line x1="-8" y1="-30.2" x2="-4" y2="-28.6" stroke="${P.oakEdge}" stroke-width="1.6" stroke-linecap="round"/>`,
      // 浓缩咖啡杯
      `<rect x="-10.5" y="-26.2" width="4.4" height="3.6" rx="0.5" fill="${P.cream}"/>`,
      // 压力小仪表与微光 LED
      `<circle cx="-12.5" cy="-35.4" r="1.4" fill="${ctx.dark ? "#1E293B" : "#F8FAFC"}" stroke="${P.metalDark}" stroke-width="0.4"/>`,
      `<circle cx="-4.2" cy="-35.4" r="0.85" fill="${ctx.dark ? P.glowGreen : "#22C55E"}"/>`,
    ].join(""),
  });
  // 咖啡机顶部温杯架叠放的两个陶瓷杯
  ctx.cylinder({ cx: -11, yTop: -50.8, rx: 2.3, ry: 0.9, h: 4.4, topFill: P.cream, sideA: P.whiteTopA, sideB: P.whiteFrontB });
  ctx.cylinder({ cx: -4.5, yTop: -50.8, rx: 2.3, ry: 0.9, h: 4.4, topFill: P.coralSoft, sideA: P.coralSoft, sideB: P.coral });

  // 右侧极简即热直饮水龙头塔（深炭灰机身 + 蓝/琥珀温控灯）
  ctx.slab({
    x: 4.5,
    y: -53,
    w: 11.5,
    d: 5.5,
    h: 25,
    rx: 1.8,
    topA: P.frameTop,
    frontA: P.frameMid,
    frontB: P.frameDark,
    border: P.frameDark,
    borderOp: 0.45,
    hiOp: 0.35,
    frontExtra: [
      `<rect x="6" y="-45.5" width="8.5" height="14" rx="1" fill="${P.frameDark}"/>`,
      // 出水口
      `<rect x="9.3" y="-45" width="1.9" height="4.2" rx="0.5" fill="${P.metalTopA}"/>`,
      // 柔和冷水/热水 LED
      `<circle cx="8.2" cy="-49.5" r="1.05" fill="${ctx.dark ? P.glowCyan : P.sky}"/>`,
      `<circle cx="12.2" cy="-49.5" r="1.05" fill="${ctx.dark ? P.glowAmber : P.coral}"/>`,
      // 接水盘与透明水杯
      `<rect x="6.2" y="-32.8" width="8.1" height="1.3" rx="0.3" fill="${P.metalFrontA}"/>`,
      `<rect x="8.6" y="-38" width="3.4" height="5.1" rx="0.6" fill="${P.skySoft}" opacity="${ctx.dark ? "0.45" : "0.65"}"/>`,
    ].join(""),
  });
}

/** 炭灰钢架 + 浅橡木 3 层零食饮料架（中心锚点 (0,0)）。 */
function buildSnackShelf(ctx) {
  const P = ctx.pal;
  ctx.rectShadow(-38, 10, 76, 7.2, 4, 0.1, 0.38);

  const L = -38, R = 38, W = 76;
  // 后背交叉加强筋与深色微背板
  ctx.add(`<rect x="${L + 2}" y="-69" width="${W - 4}" height="81" rx="1.5" fill="${P.frameDark}" opacity="${ctx.dark ? "0.45" : "0.06"}"/>`);
  ctx.add(`<line x1="${L + 3}" y1="-64" x2="${R - 3}" y2="6" stroke="${P.frameMid}" stroke-opacity="0.28" stroke-width="1"/>`);
  ctx.add(`<line x1="${R - 3}" y1="-64" x2="${L + 3}" y2="6" stroke="${P.frameMid}" stroke-opacity="0.28" stroke-width="1"/>`);

  // 四根炭灰方钢立柱（后两根稍暗）
  for (const px of [L + 1, R - 3.5]) {
    ctx.add(`<rect x="${px}" y="-70" width="2.5" height="84" rx="0.6" fill="${P.frameDark}"/>`);
  }

  // 三层橡木层板 + 顶部收口板
  const shelves = [-68, -44, -20, 4];
  for (const sy of shelves) {
    ctx.slab({
      x: L,
      y: sy,
      w: W,
      d: 7,
      h: 3.4,
      rx: 1.0,
      topA: P.oakTopA,
      topB: P.oakTopB,
      frontA: P.oakFrontA,
      frontB: P.oakFrontB,
      border: P.oakEdge,
      borderOp: ctx.dark ? 0.5 : 0.32,
      hiOp: 0.42,
    });
  }

  // —— 顶层 (-44 上方)：蓬松薯片袋 ×3 + 玻璃坚果罐 ×2 + 陶瓷罐 ——
  const chips = [
    [-33, P.mustard, "#FFF3C4"],
    [-22, P.coral, "#FFD6CE"],
    [-11, P.sage, "#DDF2E5"],
  ];
  for (const [cx, col, stripe] of chips) {
    ctx.add(`<rect x="${cx}" y="-61.5" width="8.5" height="17" rx="1.6" fill="${col}"/>`);
    ctx.add(`<rect x="${cx + 0.8}" y="-56" width="6.9" height="4.5" rx="0.6" fill="${stripe}" opacity="${ctx.dark ? "0.45" : "0.85"}"/>`);
    ctx.add(`<line x1="${cx}" y1="-60.5" x2="${cx + 8.5}" y2="-60.5" stroke="${P.inkLine}" stroke-opacity="0.22" stroke-width="0.6"/>`);
  }
  // 玻璃储物罐（曲奇/坚果）
  for (const [jx, fill] of [[4, P.kraftA], [16, P.citrus]]) {
    ctx.add(`<rect x="${jx}" y="-57.5" width="9" height="13" rx="2" fill="${ctx.dark ? "#2E3B4E" : "#EAF3FA"}" stroke="${P.metalTopB}" stroke-width="0.6"/>`);
    ctx.add(`<rect x="${jx + 1.2}" y="-51" width="6.6" height="5.5" rx="1.1" fill="${fill}" opacity="0.88"/>`);
    ctx.add(`<rect x="${jx + 0.8}" y="-59.6" width="7.4" height="2.4" rx="0.6" fill="${P.oakFrontA}"/>`);
  }
  // 最右侧小白罐
  ctx.cylinder({ cx: 31, yTop: -57, rx: 4.2, ry: 1.2, h: 12.6, topFill: P.oakFrontA, sideA: P.whiteTopA, sideB: P.whiteFrontB });

  // —— 中层 (-20 上方)：燕麦奶盒、杯面、苏打易拉罐排排站 ——
  for (const [bx, col] of [[-33, P.cream], [-25.5, P.skySoft]]) {
    ctx.add(`<rect x="${bx}" y="-38.5" width="6.2" height="18.2" rx="0.8" fill="${col}" stroke="${P.inkLine}" stroke-opacity="0.16" stroke-width="0.45"/>`);
    ctx.add(`<rect x="${bx + 1}" y="-34" width="4.2" height="3.2" rx="0.4" fill="${bx === -33 ? P.sage : P.sky}"/>`);
  }
  // 泡面杯 ×2
  for (const [rx, col] of [[-13, P.coral], [-3.5, P.mustard]]) {
    ctx.add(`<path d="M${rx} -32.5L${rx + 1.1} -20.2L${rx + 6.9} -20.2L${rx + 8} -32.5Z" fill="${P.cream}"/>`);
    ctx.add(`<rect x="${rx + 0.6}" y="-28.8" width="6.8" height="3.8" rx="0.4" fill="${col}"/>`);
    ctx.add(`<ellipse cx="${rx + 4}" cy="-32.5" rx="4.2" ry="1.1" fill="${col}"/>`);
  }
  // 彩色易拉罐 ×5
  const cans = [
    [9, P.coral],
    [14.8, P.sky],
    [20.6, P.sage],
    [26.4, P.mustard],
    [32.2, P.coralSoft],
  ];
  for (const [cx, col] of cans) {
    ctx.add(`<rect x="${cx}" y="-32.5" width="4.6" height="12.2" rx="0.9" fill="${col}"/>`);
    ctx.add(`<rect x="${cx + 0.7}" y="-31.5" width="0.9" height="9.8" rx="0.4" fill="#FFFFFF" opacity="0.32"/>`);
    ctx.add(`<rect x="${cx + 0.4}" y="-33.2" width="3.8" height="1" rx="0.3" fill="${P.metalTopA}"/>`);
  }

  // —— 底层 (+4 上方)：瓶装气泡水箱 & 编织零食篮 ——
  ctx.slab({
    x: -33,
    y: -8,
    w: 28,
    d: 3.5,
    h: 12,
    rx: 1.5,
    topA: P.kraftA,
    frontA: P.kraftA,
    frontB: P.kraftB,
    border: P.oakEdge,
    borderOp: 0.35,
    hiOp: 0.25,
    frontExtra: [
      `<line x1="-29" y1="-2" x2="-9" y2="-2" stroke="${P.oakEdge}" stroke-opacity="0.35" stroke-width="0.7" stroke-dasharray="2.4 1.6"/>`,
      `<line x1="-29" y1="1.2" x2="-9" y2="1.2" stroke="${P.oakEdge}" stroke-opacity="0.35" stroke-width="0.7" stroke-dasharray="2.4 1.6"/>`,
    ].join(""),
  });
  // 篮中露出的零食小包
  ctx.add(`<rect x="-29" y="-14" width="6.5" height="6.5" rx="1" fill="${P.coralSoft}"/>`);
  ctx.add(`<rect x="-21" y="-13" width="7" height="5.5" rx="1" fill="${P.mustard}"/>`);
  ctx.add(`<rect x="-12.5" y="-15" width="5.5" height="7.5" rx="1" fill="${P.skySoft}"/>`);

  // 玻璃苏打水瓶 ×4
  for (let i = 0; i < 4; i++) {
    const bx = 4 + i * 7.8;
    const col = i % 2 === 0 ? P.sage : P.sky;
    ctx.add(`<rect x="${bx}" y="-11" width="4.8" height="14.5" rx="1.2" fill="${col}"/>`);
    ctx.add(`<rect x="${bx + 1.3}" y="-15" width="2.2" height="4.2" rx="0.5" fill="${col}"/>`);
    ctx.add(`<rect x="${bx + 1.1}" y="-15.8" width="2.6" height="1.2" rx="0.3" fill="${P.whiteFrontA}"/>`);
    ctx.add(`<rect x="${bx + 0.8}" y="-6.2" width="3.2" height="4.2" rx="0.4" fill="${P.cream}" opacity="0.88"/>`);
  }

  // 最前景两根立柱
  for (const px of [L, R - 2.6]) {
    ctx.add(`<rect x="${px}" y="-67" width="2.6" height="83" rx="0.6" fill="${P.frameMid}"/>`);
    ctx.add(`<line x1="${px + 0.8}" y1="-66" x2="${px + 0.8}" y2="14" stroke="${P.frameHi}" stroke-opacity="0.38" stroke-width="0.6"/>`);
    ctx.add(`<rect x="${px - 0.6}" y="14.5" width="3.8" height="2" rx="0.5" fill="${P.frameDark}"/>`);
  }
}

/** 高脚圆吧台：中心锚点 (0,0)，手冲壶+奶茶+冰美式。 */
function buildBarTable(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 12, 16.5, 5.8, 0.11, 0.36);

  // 圆盘重金属底座
  ctx.cylinder({
    cx: 0,
    yTop: 10.2,
    rx: 13.5,
    ry: 4.5,
    h: 3.4,
    topFill: P.frameTop,
    sideA: P.frameMid,
    sideB: P.frameDark,
    rim: P.hi,
    rimOp: 0.28,
  });
  // 中央细高立柱
  ctx.add(`<rect x="-2.2" y="-29" width="4.4" height="40.5" rx="1" fill="${ctx.lin(-2.2, 0, 2.2, 0, [[0, P.frameDark], [0.4, P.frameTop], [1, P.frameDark]])}"/>`);
  // 小脚踏环
  ctx.add(`<ellipse cx="0" cy="-3" rx="8.8" ry="2.8" fill="none" stroke="${P.metalFrontB}" stroke-width="1.3"/>`);

  // 圆橡木高台面（厚 3.2px）
  ctx.cylinder({
    cx: 0,
    yTop: -35.5,
    rx: 22.5,
    ry: 8.8,
    h: 3.6,
    topFill: ctx.lin(-22, -44, 22, -26, [[0, P.oakTopA], [1, P.oakTopB]]),
    sideA: P.oakFrontA,
    sideB: P.oakFrontB,
    rim: P.hi,
    rimOp: 0.45,
  });

  // 细口手冲咖啡壶（哑光炭黑 + 鹅颈壶嘴 + 木柄）
  ctx.add(`<path d="M-13 -37.5C-16 -38 -17.5 -43 -18.5 -47" fill="none" stroke="${P.frameDark}" stroke-width="1.5" stroke-linecap="round"/>`);
  ctx.add(`<path d="M-4 -42.5C-1 -42.5 -1 -37.2 -3.8 -37.2" fill="none" stroke="${P.oakEdge}" stroke-width="1.6" stroke-linecap="round"/>`);
  ctx.cylinder({ cx: -8.8, yTop: -45.5, rx: 4.6, ry: 1.6, h: 9.2, topFill: P.frameTop, sideA: P.frameMid, sideB: P.frameDark, rim: P.frameHi, rimOp: 0.35 });
  ctx.add(`<circle cx="-8.8" cy="-47" r="1.25" fill="${P.oakFrontA}"/>`);

  // 冰美式透明杯
  ctx.cylinder({ cx: 2.5, yTop: -43.5, rx: 3.1, ry: 1.2, h: 8.2, topFill: P.skySoft, sideA: P.coffee, sideB: mix(P.coffee, "#140A05", 0.3), rim: P.hi, rimOp: 0.45 });
  ctx.add(`<line x1="3.4" y1="-43.5" x2="5.4" y2="-49" stroke="${P.coral}" stroke-width="1" stroke-linecap="round"/>`);

  // 奶茶杯（圆穹盖 + 吸管）
  ctx.cylinder({ cx: 11.8, yTop: -42.5, rx: 3.4, ry: 1.3, h: 8.6, topFill: P.cream, sideA: P.kraftA, sideB: P.oakFrontB });
  ctx.add(`<path d="M8.4 -42.5A3.4 3.4 0 0 1 15.2 -42.5Z" fill="${P.hi}" opacity="${ctx.dark ? "0.28" : "0.6"}"/>`);
  ctx.add(`<line x1="12.2" y1="-45.2" x2="13.8" y2="-50.5" stroke="${P.sage}" stroke-width="1.25" stroke-linecap="round"/>`);
}

/** 北欧极简金属落地灯（中心锚点 (0,0)，暗色带柔和暖光晕，半径严格收于 [-46..46]）。 */
function buildLamp(ctx) {
  const P = ctx.pal;
  if (ctx.dark) {
    // 暗色：柔和暖黄地面光池 + 围绕灯罩大半径羽化光晕（提前归零避免裁边）
    const floorGlow = ctx.rad(0, 2, 34, [
      [0, "#FFE08F", 0.28],
      [0.5, "#FFB94D", 0.11],
      [0.92, "#FFB94D", 0],
      [1, "#FFB94D", 0],
    ]);
    ctx.add(`<ellipse cx="0" cy="2" rx="34" ry="10.5" fill="${floorGlow}"/>`);
    const shadeGlow = ctx.rad(0, -82, 42, [
      [0, "#FFF2C2", 0.52],
      [0.32, "#FFD275", 0.24],
      [0.64, "#FFB347", 0.08],
      [0.9, "#FFB347", 0],
      [1, "#FFB347", 0],
    ]);
    ctx.add(`<circle cx="0" cy="-76" r="42" fill="${shadeGlow}"/>`);
  } else {
    const shadeWarm = ctx.rad(0, -84, 30, [
      [0, "#FFEAB0", 0.22],
      [0.6, "#FFE6A6", 0.06],
      [1, "#FFE6A6", 0],
    ]);
    ctx.add(`<circle cx="0" cy="-84" r="30" fill="${shadeWarm}"/>`);
    const subtlePool = ctx.rad(0, 2, 24, [
      [0, "#FFE6A6", 0.14],
      [1, "#FFE6A6", 0],
    ]);
    ctx.add(`<ellipse cx="0" cy="2" rx="24" ry="7.2" fill="${subtlePool}"/>`);
  }

  ctx.shadow(0, 4.5, 11.5, 3.8, 0.12, 0.3);

  // 圆形哑光石材底座
  ctx.cylinder({
    cx: 0,
    yTop: 1.5,
    rx: 10.5,
    ry: 3.4,
    h: 3.2,
    topFill: P.frameTop,
    sideA: P.frameMid,
    sideB: P.frameDark,
    rim: P.hi,
    rimOp: 0.3,
  });

  // 纤细拉丝金属灯杆（带小脚踏黄铜环）
  const stemCol = ctx.dark ? "#5E6B80" : "#3A4252";
  ctx.add(`<line x1="0" y1="-96" x2="0" y2="2" stroke="${stemCol}" stroke-width="2.4" stroke-linecap="round"/>`);
  ctx.add(`<rect x="-2.2" y="-102" width="4.4" height="7" rx="1.2" fill="${ctx.dark ? "#B89352" : "#CFA355"}"/>`);

  // 下方透出暖白光锥（平滑消散至地板，无生硬截断线）
  const coneGrad = ctx.lin(0, -83, 0, 2, [
    [0, "#FFE8A8", ctx.dark ? 0.3 : 0.1],
    [0.55, "#FFD888", ctx.dark ? 0.09 : 0.02],
    [1, "#FFD075", 0],
  ]);
  ctx.add(`<polygon points="-11.5,-83 11.5,-83 32,2 -32,2" fill="${coneGrad}"/>`);

  // 简约锥筒亚麻灯罩
  const shadeGrad = ctx.lin(-16, -98, 16, -98, ctx.dark
    ? [[0, "#F5D99A"], [0.45, "#FFF3CC"], [1, "#E0B972"]]
    : [[0, "#F7F3EA"], [0.4, "#FFFFFF"], [1, "#E3DCD0"]]);
  ctx.add(`<path d="M-10.5 -103.5L10.5 -103.5L15.5 -84L-15.5 -84Z" fill="${shadeGrad}" stroke="${ctx.dark ? "#D6B067" : "#D4CCC0"}" stroke-width="0.6" stroke-linejoin="round"/>`);
  // 顶部与底部圆环
  ctx.add(`<ellipse cx="0" cy="-103.5" rx="10.5" ry="2.2" fill="${ctx.dark ? "#FFE7AC" : "#FAF6EE"}" stroke="${ctx.dark ? "#C8A054" : "#CFC6B9"}" stroke-width="0.5"/>`);
  ctx.add(`<ellipse cx="0" cy="-84" rx="15.5" ry="3.2" fill="${ctx.dark ? "#FFF2C2" : "#FFF6DA"}"/>`);
  ctx.add(`<ellipse cx="0" cy="-84" rx="5.2" ry="1.6" fill="#FFFFFF" opacity="${ctx.dark ? "0.95" : "0.7"}"/>`);
}

/** 快递纸箱 + 亮黄/亮蓝外卖袋（中心锚点 (0,0)）。 */
function buildParcels(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 10, 24, 7.8, 0.1, 0.36);

  // 大号底箱
  ctx.slab({
    x: -22,
    y: -14,
    w: 26,
    d: 9,
    h: 17,
    rx: 1.2,
    topA: P.kraftA,
    topB: mix(P.kraftA, P.oakFrontA, 0.2),
    frontA: P.kraftA,
    frontB: P.kraftB,
    border: P.oakEdge,
    borderOp: 0.45,
    hiOp: 0.32,
    topExtra: `<rect x="-10.5" y="-14" width="3" height="9" fill="${P.cream}" opacity="0.5"/>`,
    frontExtra: [
      `<rect x="-10.5" y="-5" width="3" height="5" fill="${P.cream}" opacity="0.5"/>`,
      `<rect x="-19" y="1" width="8.5" height="6.5" rx="0.6" fill="${P.cream}" opacity="0.88"/>`,
      `<line x1="-17.5" y1="3.2" x2="-12" y2="3.2" stroke="${P.frameMid}" stroke-width="0.6"/>`,
      `<line x1="-17.5" y1="5.2" x2="-13.5" y2="5.2" stroke="${P.frameMid}" stroke-width="0.6"/>`,
    ].join(""),
  });

  // 叠在上面的小快递盒
  ctx.slab({
    x: -18,
    y: -29,
    w: 17,
    d: 6,
    h: 10.5,
    rx: 1.0,
    topA: mix(P.kraftA, "#FFFFFF", ctx.dark ? 0.06 : 0.12),
    frontA: P.kraftA,
    frontB: P.kraftB,
    border: P.oakEdge,
    borderOp: 0.45,
    hiOp: 0.35,
    frontExtra: `<rect x="-10.5" y="-23" width="2.2" height="3.2" fill="${P.coral}" opacity="0.85"/>`,
  });

  // 亮黄外卖袋（右侧前）
  const yBag = ctx.dark ? "#B58D2E" : "#F6C545";
  const yBagD = ctx.dark ? "#8F6D20" : "#DDA929";
  ctx.add(`<path d="M5.5 -19C5.5 -25 11.5 -25 11.5 -19" fill="none" stroke="${ctx.dark ? "#D6AC47" : "#C9961D"}" stroke-width="1.3" stroke-linecap="round"/>`);
  ctx.slab({
    x: 1,
    y: -20,
    w: 15,
    d: 4.5,
    h: 22,
    rx: 1.4,
    topA: yBag,
    frontA: yBag,
    frontB: yBagD,
    border: yBagD,
    borderOp: 0.45,
    hiOp: 0.4,
    frontExtra: [
      `<circle cx="8.5" cy="-6" r="3.2" fill="#FFFFFF" opacity="${ctx.dark ? "0.28" : "0.7"}"/>`,
      `<rect x="11.2" y="-15" width="3.2" height="6.8" rx="0.4" fill="${P.cream}" opacity="0.9"/>`,
    ].join(""),
  });

  // 亮蓝外卖袋（后中右偏）
  const bBag = ctx.dark ? "#356199" : "#4D8FF0";
  const bBagD = ctx.dark ? "#264873" : "#3570CC";
  ctx.add(`<path d="M13 -28C13 -34 19 -34 19 -28" fill="none" stroke="${bBagD}" stroke-width="1.3" stroke-linecap="round"/>`);
  ctx.slab({
    x: 8.5,
    y: -29,
    w: 14.5,
    d: 4.5,
    h: 24,
    rx: 1.4,
    topA: bBag,
    frontA: bBag,
    frontB: bBagD,
    border: bBagD,
    borderOp: 0.45,
    hiOp: 0.4,
    frontExtra: `<rect x="11.5" y="-18" width="8.5" height="3.2" rx="0.7" fill="#FFFFFF" opacity="${ctx.dark ? "0.22" : "0.65"}"/>`,
  });
}

/** 折叠平衡车 + 通勤头盔（中心锚点 (0,0)）。 */
function buildSkateboard(ctx) {
  const P = ctx.pal;
  ctx.shadow(-3, 7, 21, 5.2, 0.1, 0.34);

  // 折叠电动滑板/平衡车踏板
  ctx.slab({
    x: -22,
    y: 0,
    w: 32,
    d: 6,
    h: 2.8,
    rx: 2.2,
    topA: P.frameTop,
    frontA: P.frameMid,
    frontB: P.frameDark,
    border: P.frameDark,
    borderOp: 0.4,
    hiOp: 0.35,
    topExtra: `<rect x="-18" y="1.4" width="24" height="3.2" rx="1" fill="${P.frameDark}" opacity="0.65"/>`,
  });
  // 左右橡胶小轮
  for (const wx of [-17.5, 5.5]) {
    ctx.add(`<circle cx="${wx}" cy="8.5" r="3.6" fill="${P.frameDark}"/>`);
    ctx.add(`<circle cx="${wx}" cy="8.5" r="1.4" fill="${P.metalTopB}"/>`);
  }
  // 折叠斜收的立杆与横把
  ctx.add(`<path d="M5 1L-11 -9" fill="none" stroke="${P.frameMid}" stroke-width="2.6" stroke-linecap="round"/>`);
  ctx.add(`<circle cx="5" cy="1" r="2" fill="${P.coral}"/>`);
  ctx.add(`<line x1="-13.5" y1="-11.5" x2="-8.5" y2="-6.5" stroke="${P.frameDark}" stroke-width="2.4" stroke-linecap="round"/>`);

  // 现代圆润通勤头盔（右侧微错开，避免与后轮贴死）
  ctx.shadow(15, 7.5, 9, 3.2, 0.1, 0.32);
  ctx.add(`<path d="M7.5 4.5A8 8 0 0 1 23.5 4.5L22.8 6.8Q15.5 9 8.2 6.8Z" fill="${ctx.lin(8, -4, 23, 8, [[0, P.coralSoft], [1, P.coral]])}"/>`);
  // 透气孔
  ctx.add(`<ellipse cx="13.8" cy="-0.8" rx="1.6" ry="0.68" fill="${P.frameDark}" opacity="0.65"/>`);
  ctx.add(`<ellipse cx="18.4" cy="-0.5" rx="1.5" ry="0.68" fill="${P.frameDark}" opacity="0.65"/>`);
  // 黑色帽檐
  ctx.add(`<path d="M8.4 5.2Q15.5 8.4 23 5.2L24 6.5Q15.5 10 7.8 6.5Z" fill="${P.frameDark}"/>`);
}

/** 现代电动升降桌 + 笔记本（中心锚点 (0,0)）。 */
function buildStandingDesk(ctx) {
  const P = ctx.pal;
  ctx.rectShadow(-31, 6, 62, 10, 5, 0.09, 0.34);

  // T 型电动升降双立柱 + 接地脚板
  for (const lx of [-24, 20]) {
    ctx.add(`<rect x="${lx - 2.5}" y="11" width="9.5" height="3.2" rx="1.1" fill="${P.frameDark}"/>`);
    ctx.add(`<rect x="${lx}" y="-14" width="4.4" height="25.5" rx="0.8" fill="${P.frameMid}"/>`);
    ctx.add(`<rect x="${lx + 0.6}" y="-14" width="1.2" height="25" rx="0.4" fill="${P.frameHi}" opacity="0.38"/>`);
  }
  // 底部横向线缆槽
  ctx.add(`<rect x="-20" y="-12.5" width="40" height="2.6" rx="0.6" fill="${P.frameDark}"/>`);

  // 桌面橡木台面
  ctx.slab({
    x: -32,
    y: -36,
    w: 64,
    d: 20,
    h: 3.4,
    rx: 2.6,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.oakFrontA,
    frontB: P.oakFrontB,
    border: P.oakEdge,
    borderOp: ctx.dark ? 0.55 : 0.34,
    hiOp: 0.5,
    topExtra: `<rect x="-22" y="-31" width="38" height="11.5" rx="1.8" fill="${ctx.dark ? "#283244" : "#E5E8EE"}"/>`,
    frontExtra: [
      // 升降控制数字小面板
      `<rect x="19" y="-15.2" width="7.5" height="2.4" rx="0.6" fill="${P.frameDark}"/>`,
      `<rect x="20.6" y="-14.4" width="2.8" height="0.8" rx="0.3" fill="${ctx.dark ? P.glowCyan : P.sky}"/>`,
      `<circle cx="24.8" cy="-14" r="0.45" fill="${P.hi}" opacity="0.7"/>`,
    ].join(""),
  });

  // 笔记本电脑（展开）
  const lx = -13.5, ly = -29;
  ctx.add(`<rect x="${lx}" y="${ly}" width="19.5" height="8.5" rx="1" fill="${P.metalTopB}" stroke="${P.metalDark}" stroke-width="0.4"/>`);
  ctx.add(`<rect x="${lx + 1.8}" y="${ly + 1.4}" width="15.8" height="4.2" rx="0.5" fill="${P.frameMid}" opacity="0.75"/>`);
  ctx.slab({
    x: lx,
    y: ly - 12.2,
    w: 19.5,
    d: 1.0,
    h: 11.4,
    rx: 1.0,
    topA: P.frameTop,
    frontA: P.frameMid,
    frontB: P.frameDark,
    hiOp: 0.32,
    frontExtra: [
      `<rect x="${lx + 1}" y="${ly - 10.6}" width="17.5" height="9.4" rx="0.6" fill="${ctx.lin(lx, ly - 10.6, lx + 17.5, ly - 1.2, [[0, P.glassTop], [1, P.glassBot]])}"/>`,
      `<rect x="${lx + 3}" y="${ly - 8.4}" width="8" height="0.9" rx="0.4" fill="${ctx.dark ? P.glowCyan : P.skySoft}" opacity="${ctx.dark ? "0.75" : "0.5"}"/>`,
      `<rect x="${lx + 3}" y="${ly - 6.2}" width="11" height="0.8" rx="0.4" fill="#CBD5E1" opacity="${ctx.dark ? "0.45" : "0.3"}"/>`,
    ].join(""),
  });

  // 右侧咖啡杯与小多肉
  ctx.mug(21.5, -24, P.coralSoft, true);
  ctx.miniPlant(-25.5, -23.5, 0.72);
}

/** 现代矮储物柜 + 打印机 / 小绿植（中心锚点 (0,0)）。 */
function buildCabinet(ctx) {
  const P = ctx.pal;
  ctx.rectShadow(-22, 10, 44, 9, 4, 0.1, 0.36);

  // 短木腿 ×4
  for (const lx of [-18, 14]) {
    ctx.add(`<rect x="${lx}" y="13" width="3.6" height="5.2" rx="0.8" fill="${P.oakEdge}"/>`);
  }

  // 哑光暖白双门储物柜
  ctx.slab({
    x: -22,
    y: -25,
    w: 44,
    d: 14,
    h: 25,
    rx: 2,
    topA: P.oakTopA,
    topB: P.oakTopB,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: ctx.dark ? 0.55 : 0.4,
    hiOp: 0.46,
    frontExtra: [
      `<line x1="0" y1="-9" x2="0" y2="12" stroke="${P.whiteBorder}" stroke-width="0.75"/>`,
      // 顶部抽屉缝
      `<line x1="-20" y1="-1.5" x2="20" y2="-1.5" stroke="${P.whiteBorder}" stroke-width="0.65"/>`,
      // 内凹木质拉手
      `<rect x="-6" y="-6.2" width="12" height="1.5" rx="0.7" fill="${P.oakFrontB}"/>`,
      `<rect x="-3.4" y="2.2" width="1.3" height="5.5" rx="0.6" fill="${P.oakFrontB}"/>`,
      `<rect x="2.1" y="2.2" width="1.3" height="5.5" rx="0.6" fill="${P.oakFrontB}"/>`,
    ].join(""),
  });

  // 现代激光打印机（左上）
  ctx.slab({
    x: -17.5,
    y: -36,
    w: 24,
    d: 10,
    h: 11.5,
    rx: 1.6,
    topA: P.whiteTopA,
    topB: P.whiteTopB,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.frameMid,
    borderOp: 0.35,
    hiOp: 0.42,
    topExtra: `<rect x="-13.5" y="-33.5" width="15" height="5" rx="0.7" fill="${P.frameDark}"/>`,
    frontExtra: [
      // 出纸口与一叠带打印微线的白纸
      `<rect x="-13.5" y="-22" width="15.5" height="2.4" rx="0.4" fill="${P.frameDark}"/>`,
      `<polygon points="-12,-21.2 0.5,-21.2 2,-17 -10.5,-17" fill="${ctx.dark ? "#CBD5E1" : "#FFFFFF"}" opacity="0.94"/>`,
      `<line x1="-9.8" y1="-19.8" x2="-1" y2="-19.8" stroke="${P.metalDark}" stroke-opacity="0.45" stroke-width="0.55"/>`,
      `<line x1="-9.1" y1="-18.4" x2="-2.5" y2="-18.4" stroke="${P.metalDark}" stroke-opacity="0.35" stroke-width="0.5"/>`,
      // 就绪指示灯
      `<circle cx="3.2" cy="-24" r="1.0" fill="${ctx.dark ? P.glowGreen : "#22C55E"}"/>`,
    ].join(""),
  });

  // 右侧垂坠小绿植
  ctx.miniPlant(14.5, -18.5, 0.96);
}

/** 纵向长条现代绿植隔断槽（中心锚点 (0,0)，[-14, -54, 14, 54]）。 */
function buildPlanter(ctx) {
  const P = ctx.pal;
  ctx.rectShadow(-11, -18, 22, 68, 5, 0.1, 0.36);

  // 槽体（哑光水泥暖白矩形长箱）
  ctx.slab({
    x: -11,
    y: -26,
    w: 22,
    d: 62,
    h: 14,
    rx: 2.2,
    topA: P.whiteTopB,
    topB: P.whiteFrontA,
    frontA: P.whiteFrontA,
    frontB: P.whiteFrontB,
    border: P.whiteBorder,
    borderOp: ctx.dark ? 0.55 : 0.42,
    hiOp: 0.45,
    topExtra: `<rect x="-8.6" y="-23.6" width="17.2" height="57.2" rx="1.2" fill="${P.soil}"/>`,
    frontExtra: `<rect x="-9.5" y="47.2" width="19" height="2.5" rx="0.5" fill="${P.frameDark}" opacity="0.72"/>`,
  });

  // 沿纵向槽口错落排布的茂密绿植簇（严格收于 x:-13..13, y:-52..34）
  const tufts = [-17, -4, 9, 22];
  for (let idx = 0; idx < tufts.length; idx++) {
    const ty = tufts[idx];
    const c1 = idx % 2 === 0 ? P.leafDark : P.leafMid;
    const c2 = idx % 2 === 0 ? P.leafMid : P.leafLight;
    const c3 = P.leafLight;
    ctx.add(`<path d="M0 ${ty}C-8 ${ty - 2} -12.5 ${ty - 11} -7.5 ${ty - 16.5}C-3.5 ${ty - 13} -1 ${ty - 6} 0 ${ty}Z" fill="${c1}"/>`);
    ctx.add(`<path d="M0 ${ty}C8 ${ty - 2} 12.5 ${ty - 10} 8 ${ty - 15.5}C3.5 ${ty - 12} 1 ${ty - 6} 0 ${ty}Z" fill="${c2}"/>`);
    ctx.add(`<path d="M0 ${ty + 1}C-4 ${ty - 7} -3.5 ${ty - 18} 0 ${ty - 23}C3.5 ${ty - 18} 4 ${ty - 7} 0 ${ty + 1}Z" fill="${c3}"/>`);
    ctx.add(`<line x1="0" y1="${ty - 1}" x2="0" y2="${ty - 19}" stroke="${P.leafVein}" stroke-opacity="0.55" stroke-width="0.6" stroke-linecap="round"/>`);
  }
}

/** 正交侧视现代城市通勤单车（中心锚点 (0,0)）。 */
function buildBike(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 10.5, 36, 4.4, 0.1, 0.34);

  const r = 13.5;
  const wy = -4;
  const lx = -24.5;
  const rx = 24.5;
  const frameCol = ctx.dark ? "#4F7D70" : "#5D9685";
  const tire = P.frameDark;
  const rim = P.metalTopB;

  // 双轮（外胎 + 金属轮圈 + 极简辐条 + 花鼓）
  for (const wx of [lx, rx]) {
    ctx.add(`<circle cx="${wx}" cy="${wy}" r="${r}" fill="none" stroke="${tire}" stroke-width="2.9"/>`);
    ctx.add(`<circle cx="${wx}" cy="${wy}" r="${r - 1.9}" fill="none" stroke="${rim}" stroke-width="0.9"/>`);
    for (let a = 0; a < 180; a += 45) {
      const rad = (a * Math.PI) / 180;
      const dx = Math.cos(rad) * (r - 2);
      const dy = Math.sin(rad) * (r - 2);
      ctx.add(`<line x1="${f(wx - dx)}" y1="${f(wy - dy)}" x2="${f(wx + dx)}" y2="${f(wy + dy)}" stroke="${rim}" stroke-opacity="0.55" stroke-width="0.55"/>`);
    }
    ctx.add(`<circle cx="${wx}" cy="${wy}" r="2.1" fill="${P.frameMid}"/>`);
  }

  // 停车支架
  ctx.add(`<line x1="-6" y1="-3" x2="-11" y2="11" stroke="${P.frameMid}" stroke-width="1.3" stroke-linecap="round"/>`);

  // 车架三角形
  ctx.add(
    `<path d="M${lx} ${wy}L-4.5 -3.5L-11 -26L${lx} ${wy}ZM-11 -26L14 -24L-4.5 -3.5M14 -24L${rx} ${wy}M-11 -26L-12.5 -31M14 -24L12.5 -34" fill="none" stroke="${frameCol}" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  // 牙盘与脚踏
  ctx.add(`<circle cx="-4.5" cy="-3.5" r="4.2" fill="none" stroke="${P.frameMid}" stroke-width="1.2"/>`);
  ctx.add(`<line x1="-4.5" y1="-3.5" x2="-1.5" y2="2" stroke="${P.frameDark}" stroke-width="1.3" stroke-linecap="round"/>`);

  // 棕色皮革车座
  ctx.add(`<path d="M-19 -32Q-12 -34.2 -7.5 -31.8Q-10 -29.5 -17.5 -30.5Z" fill="${P.oakEdge}"/>`);
  // 弯把与棕色把套
  ctx.add(`<path d="M12.5 -34L9 -35.5Q7 -36 5.5 -33.5" fill="none" stroke="${P.metalFrontA}" stroke-width="1.8" stroke-linecap="round"/>`);
  ctx.add(`<line x1="7" y1="-35.2" x2="4.5" y2="-33.2" stroke="${P.oakEdge}" stroke-width="2.4" stroke-linecap="round"/>`);

  // 前置金属小车筐（布袋稳稳落在筐内）
  ctx.add(`<rect x="19" y="-33.5" width="12.5" height="9.2" rx="1.2" fill="none" stroke="${P.metalFrontB}" stroke-width="1.15"/>`);
  ctx.add(`<rect x="21.4" y="-34.2" width="7.6" height="8.6" rx="1" fill="${P.cream}" stroke="${P.kraftB}" stroke-width="0.5"/>`);
  ctx.add(`<line x1="19" y1="-29" x2="31.5" y2="-29" stroke="${P.metalFrontB}" stroke-opacity="0.6" stroke-width="0.7"/>`);
}

/** 极简现代吊灯（中心锚点 (0,0)，[-18, -88, 18, 14]，暗色带微光）。 */
function buildPendant(ctx) {
  const P = ctx.pal;
  if (ctx.dark) {
    // 柔润羽化光晕，杜绝折角突变
    const glow = ctx.rad(0, -34, 16.5, [
      [0, "#FFF2C2", 0.5],
      [0.4, "#FFD275", 0.2],
      [0.82, "#FFB347", 0.04],
      [1, "#FFB347", 0],
    ]);
    ctx.add(`<circle cx="0" cy="-34" r="16.5" fill="${glow}"/>`);
    const beam = ctx.rad(0, -18, 16, [
      [0, "#FFE5A3", 0.16],
      [0.65, "#FFD275", 0.05],
      [1, "#FFD275", 0],
    ]);
    ctx.add(`<ellipse cx="0" cy="-14" rx="15" ry="22" fill="${beam}"/>`);
  }
  // 天花板吸盘 + 细吊线
  ctx.add(`<ellipse cx="0" cy="-86" rx="5.5" ry="1.6" fill="${P.frameMid}"/>`);
  ctx.add(`<line x1="0" y1="-85" x2="0" y2="-52" stroke="${P.frameMid}" stroke-width="1.1"/>`);
  // 黄铜灯颈
  ctx.add(`<rect x="-2.4" y="-53" width="4.8" height="6.2" rx="1" fill="${ctx.dark ? "#C49C56" : "#D6AE60"}"/>`);
  // 现代飞碟弧面哑光灯罩
  const shade = ctx.lin(-15, -47, 15, -47, ctx.dark
    ? [[0, "#3D495E"], [0.45, "#5A6882"], [1, "#2A3344"]]
    : [[0, "#ECEFF3"], [0.45, "#FFFFFF"], [1, "#D5DBE3"]]);
  ctx.add(`<path d="M-15.5 -38C-14.5 -46.5 -6.5 -48.5 0 -48.5C6.5 -48.5 14.5 -46.5 15.5 -38Z" fill="${shade}" stroke="${P.whiteBorder}" stroke-width="0.5"/>`);
  ctx.add(`<ellipse cx="0" cy="-38" rx="15.5" ry="3.1" fill="${ctx.dark ? "#FFF2C2" : "#FFF8E1"}"/>`);
  ctx.add(`<ellipse cx="0" cy="-36.5" rx="4.8" ry="2.6" fill="#FFFFFF" opacity="${ctx.dark ? "0.95" : "0.75"}"/>`);
}

/** 白瓷盆龟背竹（[-28, -68, 28, 14]）。 */
function buildPlantWhite(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 6.5, 16, 5.2, 0.1, 0.34);

  // 原木交叉矮花架
  ctx.add(`<path d="M-12 0L-13.5 9.5M12 0L13.5 9.5M-11 2L11 2" fill="none" stroke="${P.oakEdge}" stroke-width="2.1" stroke-linecap="round"/>`);

  // 白瓷圆筒花盆
  ctx.cylinder({
    cx: 0,
    yTop: -21,
    rx: 12.2,
    ry: 3.4,
    h: 22.5,
    topFill: P.soil,
    sideA: P.potWhiteA,
    sideB: P.potWhiteB,
    rim: P.hi,
    rimOp: 0.45,
  });
  // 竖条肌理微线
  for (let x = -8; x <= 8; x += 4) {
    ctx.add(`<line x1="${x}" y1="-17.8" x2="${x}" y2="0.5" stroke="${P.whiteBorder}" stroke-opacity="0.35" stroke-width="0.55"/>`);
  }

  // 龟背竹叶柄与开裂大叶（真实带裂口轮廓，无 <mask>）
  const stems = [
    [-2, -21, -10.5, -38],
    [1, -21, 11.2, -35],
    [0, -21, -4.5, -49],
    [2, -21, 8.2, -46],
    [0, -21, 0, -39],
  ];
  for (const [x1, y1, x2, y2] of stems) {
    ctx.add(`<path d="M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - 4} ${x2} ${y2}" fill="none" stroke="${P.leafDark}" stroke-width="1.35" stroke-linecap="round"/>`);
  }
  const monsteraLeaf = (cx, cy, rot, sc, fill) => {
    const path =
      "M0 8C-6 7 -11 2 -11 -4L-5.5 -2.5L-10.2 -6.5C-8.5 -10.5 -4.5 -12.5 -1 -12.8" +
      "C-0.3 -13 0.3 -13 1 -12.8C4.5 -12.5 8.5 -10.5 10.2 -6.5L5.5 -2.5L11 -4" +
      "C11 2 6 7 0 8Z";
    ctx.add(
      `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${rot}) scale(${f(sc)})"><path d="${path}" fill="${fill}"/><line x1="0" y1="7" x2="0" y2="-10.5" stroke="${P.leafVein}" stroke-opacity="0.55" stroke-width="0.7" stroke-linecap="round"/><path d="M0 -5L-5 -8M0 -1L5 -4" stroke="${P.leafVein}" stroke-opacity="0.4" stroke-width="0.55"/></g>`,
    );
  };
  monsteraLeaf(-10.8, -38.5, -24, 0.9, P.leafDark);
  monsteraLeaf(11.4, -35.5, 22, 0.88, P.leafDark);
  monsteraLeaf(-4.8, -49.5, -10, 0.96, P.leafMid);
  monsteraLeaf(8.2, -46.5, 16, 0.9, P.leafLight);
  monsteraLeaf(0, -36.5, 2, 0.86, P.leafLight);
}

/** 哑光陶盆琴叶榕（[-26, -64, 26, 14]）。 */
function buildPlantTerra(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 6.5, 14.5, 4.8, 0.1, 0.34);

  ctx.taperPot({
    cx: 0,
    yTop: -17,
    rxTop: 11.2,
    ryTop: 3.1,
    rxBot: 7.8,
    ryBot: 2.3,
    h: 22.5,
    sideA: P.potTerraA,
    sideB: P.potTerraB,
    rimA: P.potTerraRim,
    rimB: P.potTerraB,
  });

  // 纤瘦木质主干与分枝
  ctx.add(`<path d="M0 -17Q-1 -31 0 -47M-0.5 -29Q-6 -33 -10 -37M0 -34Q6 -36 10.5 -41" fill="none" stroke="${P.oakEdge}" stroke-width="1.8" stroke-linecap="round"/>`);

  // 琴叶榕小提琴形厚叶
  const figLeaf = (cx, cy, rot, sc, fill) => {
    const d = "M0 7C-4.5 6.5 -6 2.5 -4.2 -1C-6.2 -4.5 -5 -9.5 0 -11.5C5 -9.5 6.2 -4.5 4.2 -1C6 2.5 4.5 6.5 0 7Z";
    ctx.add(
      `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${rot}) scale(${f(sc)})"><path d="${d}" fill="${fill}"/><line x1="0" y1="6" x2="0" y2="-9" stroke="${P.leafVein}" stroke-opacity="0.52" stroke-width="0.65" stroke-linecap="round"/></g>`,
    );
  };
  figLeaf(-11.5, -39, -38, 1.0, P.leafDark);
  figLeaf(11.5, -42, 34, 1.0, P.leafDark);
  figLeaf(-7, -48, -22, 1.02, P.leafMid);
  figLeaf(7.5, -50, 22, 0.96, P.leafMid);
  figLeaf(-1.5, -51.5, -4, 1.05, P.leafLight);
  figLeaf(2, -37, 14, 0.86, P.leafLight);
}

/** 现代灰粉盆绿植（橡皮树/竹芋，[-26, -64, 26, 14]）。 */
function buildPlantCoral(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 6.5, 14.5, 4.8, 0.1, 0.34);

  ctx.taperPot({
    cx: 0,
    yTop: -17,
    rxTop: 11.4,
    ryTop: 3.1,
    rxBot: 8.6,
    ryBot: 2.4,
    h: 22.5,
    sideA: P.potCoralA,
    sideB: P.potCoralB,
    rimA: P.potCoralRim,
    rimB: P.potCoralB,
  });

  // 优雅舒展的椭圆斑纹叶
  const ovalLeaf = (cx, cy, rot, rx, ry, fill) => {
    ctx.add(
      `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${rot})"><ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="${fill}"/><line x1="0" y1="${ry - 1.2}" x2="0" y2="${-ry + 1.8}" stroke="${P.leafVar}" stroke-opacity="0.62" stroke-width="0.65" stroke-linecap="round"/><path d="M0 -1L-3 -3.5M0 -1L3 -3.5M0 2.5L-2.5 0.5M0 2.5L2.5 0.5" stroke="${P.leafVar}" stroke-opacity="0.35" stroke-width="0.45"/></g>`,
    );
  };
  ctx.add(`<path d="M0 -17Q-5 -28 -11 -35M0 -17Q6 -27 11 -35M0 -17L0 -43" fill="none" stroke="${P.leafDark}" stroke-width="1.2"/>`);
  ovalLeaf(-12.5, -36, -42, 6.2, 10.5, P.leafDark);
  ovalLeaf(12.2, -36, 40, 6.2, 10.5, P.leafDark);
  ovalLeaf(-6.5, -45, -18, 6.5, 11, P.leafMid);
  ovalLeaf(7, -45, 19, 6.5, 10.8, P.leafMid);
  ovalLeaf(0, -49, 0, 6.4, 11.4, P.leafLight);
  ovalLeaf(-1, -33, 6, 5.2, 8.2, P.leafLight);
}

/** 纤巧虎皮兰盆栽（[-16, -54, 16, 12]）。 */
function buildPlantSnake(ctx) {
  const P = ctx.pal;
  ctx.shadow(0, 5.5, 10.5, 3.6, 0.1, 0.34);

  ctx.cylinder({
    cx: 0,
    yTop: -17.5,
    rx: 8.6,
    ry: 2.5,
    h: 22.5,
    topFill: P.soil,
    sideA: P.potStoneA,
    sideB: P.potStoneB,
    rim: P.hi,
    rimOp: 0.32,
  });

  // 虎皮兰直立剑形叶片（带亮黄绿镶边与横向虎纹）
  const blades = [
    [-4.5, -18, -9.5, -41, -6.2, P.leafDark],
    [4.5, -18, 9.8, -39, 6.4, P.leafDark],
    [-2.5, -18, -3.2, -50, -0.2, P.leafMid],
    [2.8, -18, 4.2, -47, 1.2, P.leafMid],
    [0, -18, 0.2, -44, 0, P.leafLight],
  ];
  for (const [bx, by, tx, ty, midOff, fill] of blades) {
    ctx.add(
      `<path d="M${f(bx - 2.3)} ${by}Q${f(bx + midOff * 0.4 - 2.6)} ${(by + ty) / 2} ${tx} ${ty}Q${f(bx + midOff * 0.4 + 2.6)} ${(by + ty) / 2} ${f(bx + 2.3)} ${by}Z" fill="${fill}" stroke="${P.leafVar}" stroke-width="0.65" stroke-linejoin="round"/>`,
    );
    // 横向虎皮斑纹
    for (let t = 0.28; t <= 0.72; t += 0.22) {
      const y = by + (ty - by) * t;
      const x = bx + (tx - bx) * t;
      ctx.add(`<line x1="${f(x - 1.5)}" y1="${f(y)}" x2="${f(x + 1.5)}" y2="${f(y + 0.5)}" stroke="${P.leafDark}" stroke-opacity="0.45" stroke-width="0.7" stroke-linecap="round"/>`);
    }
  }
}

/** 正交现代乒乓球台（中心锚点 (0,0)，[-64, -44, 64, 36]）。 */
function buildPingPong(ctx) {
  const P = ctx.pal;
  ctx.rectShadow(-54, 14, 108, 16, 6, 0.1, 0.38);

  // 现代炭灰斜撑桌腿 ×4
  for (const lx of [-42, 38]) {
    ctx.add(`<rect x="${lx}" y="10" width="4.4" height="20" rx="0.8" fill="${P.frameMid}"/>`);
    ctx.add(`<rect x="${lx - 2}" y="27.5" width="8.4" height="3" rx="0.8" fill="${P.frameDark}"/>`);
  }
  ctx.add(`<line x1="-40" y1="22" x2="40" y2="22" stroke="${P.frameDark}" stroke-width="2.2"/>`);

  // 乒乓台面（深蓝灰现代哑光球台）
  const surfA = ctx.dark ? "#224663" : "#3E7096";
  const surfB = ctx.dark ? "#18334A" : "#2D597B";
  ctx.slab({
    x: -54,
    y: -26,
    w: 108,
    d: 36,
    h: 3.6,
    rx: 1.8,
    topA: surfA,
    topB: surfB,
    frontA: P.frameMid,
    frontB: P.frameDark,
    border: P.frameDark,
    borderOp: 0.45,
    hiOp: 0.48,
    topExtra: [
      `<rect x="-51.5" y="-23.5" width="103" height="31" fill="none" stroke="${ctx.dark ? "#C8DDF0" : "#FFFFFF"}" stroke-width="1.05" stroke-opacity="0.88"/>`,
      `<line x1="-51.5" y1="-8" x2="51.5" y2="-8" stroke="${ctx.dark ? "#C8DDF0" : "#FFFFFF"}" stroke-width="0.9" stroke-opacity="0.85"/>`,
    ].join(""),
  });

  // 中央网架与立体细密网格
  ctx.add(`<rect x="-1.2" y="-31.5" width="2.4" height="44" rx="0.6" fill="${P.frameDark}"/>`);
  ctx.add(`<rect x="-3" y="-32.5" width="6" height="2.2" rx="0.6" fill="${P.metalTopA}"/>`);
  ctx.add(`<rect x="-3" y="10.8" width="6" height="2.4" rx="0.6" fill="${P.metalTopA}"/>`);
  ctx.add(`<line x1="-0.8" y1="-31" x2="-0.8" y2="11" stroke="${ctx.dark ? "#E2E8F0" : "#FFFFFF"}" stroke-opacity="0.72" stroke-width="0.7" stroke-dasharray="1.4 1.1"/>`);
  ctx.add(`<line x1="0.8" y1="-31" x2="0.8" y2="11" stroke="${ctx.dark ? "#E2E8F0" : "#FFFFFF"}" stroke-opacity="0.52" stroke-width="0.7" stroke-dasharray="1.4 1.1"/>`);

  // 两只球拍与小白球
  ctx.add(`<ellipse cx="-26" cy="-14" rx="4.2" ry="3.4" fill="${P.coral}"/>`);
  ctx.add(`<line x1="-22.5" y1="-12" x2="-19" y2="-9.8" stroke="${P.oakEdge}" stroke-width="2" stroke-linecap="round"/>`);
  ctx.add(`<ellipse cx="29" cy="1" rx="4.2" ry="3.4" fill="${P.frameDark}"/>`);
  ctx.add(`<line x1="25.5" y1="-0.8" x2="22" y2="-2.8" stroke="${P.oakEdge}" stroke-width="2" stroke-linecap="round"/>`);
  ctx.add(`<circle cx="-11" cy="2" r="1.8" fill="#FFFFFF"/>`);
}

// ---------------------------------------------------------------------------
// Dispatch map & bake runner
// ---------------------------------------------------------------------------
const BUILDERS = {
  "island-0": (ctx) => buildIsland(ctx, "coral", 0),
  "island-1": (ctx) => buildIsland(ctx, "blue", 1),
  "island-2": (ctx) => buildIsland(ctx, "wheat", 2),
  "island-3": (ctx) => buildIsland(ctx, "coral", 3),
  "island-4": (ctx) => buildIsland(ctx, "blue", 4),
  "island-5": (ctx) => buildIsland(ctx, "wheat", 5),
  "island-idle": (ctx) => buildIsland(ctx, "idle", 0),
  "screen-on": buildScreenOn,
  "chair-far": buildChairFar,
  "chair-seat": buildChairSeat,
  "chair-back-near": buildChairBackNear,
  "help-desk": buildHelpDesk,
  "sofa": buildSofa,
  "coffee-table": buildCoffeeTable,
  "beanbag-yellow": (ctx) => buildBeanbag(ctx, "yellow", false),
  "beanbag-yellow-front": (ctx) => buildBeanbag(ctx, "yellow", true),
  "beanbag-blue": (ctx) => buildBeanbag(ctx, "blue", false),
  "beanbag-blue-front": (ctx) => buildBeanbag(ctx, "blue", true),
  "drink-tap": buildDrinkTap,
  "snack-shelf": buildSnackShelf,
  "bar-table": buildBarTable,
  "lamp": buildLamp,
  "parcels": buildParcels,
  "skateboard": buildSkateboard,
  "standing-desk": buildStandingDesk,
  "cabinet": buildCabinet,
  "planter": buildPlanter,
  "bike": buildBike,
  "pendant": buildPendant,
  "plant-white": buildPlantWhite,
  "plant-terra": buildPlantTerra,
  "plant-coral": buildPlantCoral,
  "plant-snake": buildPlantSnake,
  "ping-pong": buildPingPong,
};

// Strict validation rules matching GPUI pure-vector requirements
const FORBIDDEN_RE = /<\s*(?:[a-zA-Z0-9_-]+:)?(filter|mask|text|clipPath|image)\b/i;
const BARE_AMP_RE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const ALLOWED_TAGS = new Set([
  "svg", "defs", "linearGradient", "radialGradient", "stop",
  "g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line",
]);

function validateSvg(relPath, content, bbox) {
  const errs = [];
  if (!content.includes('xmlns="http://www.w3.org/2000/svg"')) {
    errs.push(`${relPath}: missing xmlns`);
  }
  if (FORBIDDEN_RE.test(content)) {
    errs.push(`${relPath}: forbidden tag ${content.match(FORBIDDEN_RE)[1]}`);
  }
  if (BARE_AMP_RE.test(content)) {
    errs.push(`${relPath}: bare '&'`);
  }
  if (/\b(NaN|undefined)\b/.test(content)) {
    errs.push(`${relPath}: contains NaN or undefined`);
  }
  const [x0, y0, x1, y1] = bbox;
  const w = x1 - x0;
  const h = y1 - y0;
  const expVb = `${x0} ${y0} ${w} ${h}`;
  const vb = content.match(/\bviewBox="([^"]+)"/)?.[1];
  const aw = content.match(/\bwidth="([^"]+)"/)?.[1];
  const ah = content.match(/\bheight="([^"]+)"/)?.[1];
  if (vb !== expVb) errs.push(`${relPath}: viewBox="${vb}" expected "${expVb}"`);
  if (aw !== String(w * 2)) errs.push(`${relPath}: width="${aw}" expected "${w * 2}"`);
  if (ah !== String(h * 2)) errs.push(`${relPath}: height="${ah}" expected "${h * 2}"`);

  // Check XML tag balance & allowed tags
  const stack = [];
  const tagRe = /<(\/)?([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/)?>/g;
  let m;
  while ((m = tagRe.exec(content)) !== null) {
    const [, closing, tag, , selfClose] = m;
    if (!ALLOWED_TAGS.has(tag)) errs.push(`${relPath}: disallowed tag <${tag}>`);
    if (closing) {
      const top = stack.pop();
      if (top !== tag) errs.push(`${relPath}: mismatched </${tag}> (expected </${top}>)`);
    } else if (!selfClose) {
      stack.push(tag);
    }
  }
  if (stack.length) errs.push(`${relPath}: unclosed tags ${stack.join(",")}`);

  // Check gradientUnits & unique IDs & references
  const gradRe = /<(linearGradient|radialGradient)\b([^>]*)>/g;
  while ((m = gradRe.exec(content)) !== null) {
    const units = m[2].match(/\bgradientUnits="([^"]+)"/)?.[1];
    if (units !== "userSpaceOnUse") {
      errs.push(`${relPath}: <${m[1]}> missing gradientUnits="userSpaceOnUse"`);
    }
  }
  const ids = new Set();
  for (const im of content.matchAll(/\bid="([^"]+)"/g)) {
    if (ids.has(im[1])) errs.push(`${relPath}: duplicate id="${im[1]}"`);
    ids.add(im[1]);
  }
  for (const um of content.matchAll(/url\(#([^)]+)\)/g)) {
    if (!ids.has(um[1])) errs.push(`${relPath}: dangling url(#${um[1]})`);
  }
  return errs;
}

function main() {
  const names = Object.keys(ORTHO_SPRITES);
  if (names.length !== 34) {
    throw new Error(`Expected 34 sprites, got ${names.length}`);
  }
  const missingBuilders = names.filter((n) => !BUILDERS[n]);
  if (missingBuilders.length) {
    throw new Error(`Missing builders: ${missingBuilders.join(", ")}`);
  }

  let totalBytes = 0;
  let count = 0;
  const allErrors = [];

  for (const theme of ["light", "dark"]) {
    const outDir = join(ROOT, "mods/studio-office/art", theme);
    mkdirSync(outDir, { recursive: true });
    for (const name of names) {
      const ctx = new SvgCtx(name, theme);
      BUILDERS[name](ctx);
      const svg = ctx.toSvg();
      const outPath = join(outDir, `${name}.svg`);
      writeFileSync(outPath, svg, "utf8");
      const rel = `mods/studio-office/art/${theme}/${name}.svg`;
      const written = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
      allErrors.push(...validateSvg(rel, written, ORTHO_SPRITES[name]));
      totalBytes += Buffer.byteLength(svg, "utf8");
      count++;
    }
  }

  if (allErrors.length) {
    console.error(`Validation failed (${allErrors.length} error(s)):`);
    for (const e of allErrors) console.error("  - " + e);
    process.exit(1);
  }
  console.log(
    `OK: baked & verified ${count} ortho 2.5D SVGs (${names.length} sprites × 2 themes, ${(totalBytes / 1024).toFixed(1)} KB total).`,
  );
}

main();
