// tools/bake/bake-people.mjs — Run with: bun tools/bake/bake-people.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { toDarkHex, shiftLum, mixHex } from "./color.mjs";
import { ROSTER, SKIN_TONES, HAIR_COLORS, PANT_SHOE } from "./roster.mjs";

const ROOT = resolve(import.meta.dir, "../..");
const POSES = ["stand", "sit", "back", "wave", "cheer", "cup"];

class Defs {
  constructor(mapColor) {
    this.items = [];
    this.mapColor = mapColor;
  }
  linear(x1, y1, x2, y2, stops) {
    const id = `g${this.items.length}`;
    const body = stops
      .map(
        ([off, col, op]) =>
          `<stop offset="${off}" stop-color="${this.mapColor(col)}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`,
      )
      .join("");
    this.items.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${body}</linearGradient>`,
    );
    return `url(#${id})`;
  }
  radial(cx, cy, r, stops) {
    const id = `g${this.items.length}`;
    const body = stops
      .map(
        ([off, col, op]) =>
          `<stop offset="${off}" stop-color="${this.mapColor(col)}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`,
      )
      .join("");
    this.items.push(
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${body}</radialGradient>`,
    );
    return `url(#${id})`;
  }
  toString() {
    return `<defs>${this.items.join("")}</defs>`;
  }
}

// Rear hair silhouette rendered behind torso (visible framing face/neck/shoulders).
function hairBackSvg(style, fill, shadeRaw, hiRaw, lanyardRaw, c) {
  const shade = c(shadeRaw);
  const hi = c(hiRaw);
  const lan = c(lanyardRaw);
  const lanHi = c(mixHex(lanyardRaw, "#FFFFFF", 0.35));
  if (style === "long_straight") {
    return `<path d="M-22.2 -84Q-23.4 -105.4 0 -105.4Q23.4 -105.4 22.2 -84Q23.6 -67 23.2 -54Q22.8 -46 13.8 -46L-13.8 -46Q-22.8 -46 -23.2 -54Q-23.6 -67 -22.2 -84Z" fill="${fill}"/>`
      + `<path d="M-21 -66Q-21.8 -53.5 -17.6 -48.6M21 -66Q21.8 -53.5 17.6 -48.6" fill="none" stroke="${shade}" stroke-width="1.15" stroke-linecap="round" opacity=".32"/>`;
  }
  if (style === "bob_bangs") {
    return `<path d="M-21.4 -84Q-22.6 -104.8 0 -104.8Q22.6 -104.8 21.4 -84Q22.6 -72.5 21 -65.2Q19.8 -59.2 12.2 -59.2L-12.2 -59.2Q-19.8 -59.2 -21 -65.2Q-22.6 -72.5 -21.4 -84Z" fill="${fill}"/>`;
  }
  if (style === "clip_bob") {
    return `<path d="M-21.0 -84Q-22.0 -104.6 0 -104.6Q22.0 -104.6 21.0 -84Q22.0 -74 20.6 -68.2Q19.4 -63.0 11.8 -63.0L-11.8 -63.0Q-19.4 -63.0 -20.6 -68.2Q-22.0 -74 -21.0 -84Z" fill="${fill}"/>`;
  }
  if (style === "half_bun") {
    return `<circle cx="0" cy="-105.2" r="7.8" fill="${fill}"/>`
      + `<path d="M-3.8 -108.4Q0 -111.2 4 -108" fill="none" stroke="${c("#FFFFFF")}" stroke-opacity=".34" stroke-width="1.4" stroke-linecap="round"/>`
      + `<ellipse cx="0" cy="-98.4" rx="6.2" ry="2.2" fill="${lan}"/>`
      + `<path d="M-3 -98.8Q0 -99.8 3 -98.8" fill="none" stroke="${lanHi}" stroke-width="0.9" stroke-linecap="round" opacity=".75"/>`
      + `<path d="M-21.8 -84Q-22.8 -104.2 0 -104.2Q22.8 -104.2 21.8 -84L21.5 -59.5Q20.6 -54.8 12.8 -54.8L-12.8 -54.8Q-20.6 -54.8 -21.5 -59.5Z" fill="${fill}"/>`;
  }
  if (style === "low_ponytail") {
    // Low tail peeking gently behind shoulders on front view
    return `<ellipse cx="0" cy="-84" rx="21.2" ry="20.2" fill="${fill}"/>`
      + `<path d="M-7.2 -67.5Q-12.2 -55.5 -6.2 -46.2Q0 -42.4 6.2 -46.2Q12.2 -55.5 7.2 -67.5Z" fill="${shade}"/>`
      + `<path d="M-19.8 -76Q-17.2 -69.5 -11.5 -67.5M19.8 -76Q17.2 -69.5 11.5 -67.5" fill="none" stroke="${hi}" stroke-width="1.2" stroke-linecap="round" opacity=".24"/>`;
  }
  return "";
}

// Front bangs and crown detailing rendered over forehead and upper brow area (keeps eyes/glasses clear).
function hairFrontSvg(style, fill, shineOp, lanyardRaw, c, shadeRaw) {
  const white = c("#FFFFFF");
  const lan = c(lanyardRaw);
  const lanHi = c(mixHex(lanyardRaw, "#FFFFFF", 0.55));
  const shade = c(shadeRaw);

  if (style === "buzz") {
    return `<path d="M-19.5 -84.2Q-19.2 -103.5 0 -103.6Q19.2 -103.5 19.5 -84.2L18.6 -86.2L17.9 -90.4Q13.6 -94.2 0 -94.5Q-13.6 -94.2 -17.9 -90.4L-18.6 -86.2Z" fill="${fill}"/>`
      + `<path d="M-10.2 -99.2Q0 -102.6 10.2 -99" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.65).toFixed(2)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<path d="M-13.6 -94.5Q0 -95.8 13.6 -94.5" fill="none" stroke="${shade}" stroke-opacity=".28" stroke-width="1.0" stroke-linecap="round"/>`;
  }
  if (style === "short_fluffy") {
    // Soft airy layered fringe with gentle center breath (微分碎盖)
    return `<path d="M-20.4 -82.2Q-21.8 -105 0 -105.2Q21.8 -105 20.4 -82.2Q19.4 -87.4 16.4 -88.8Q13.6 -86 10.6 -86.6Q8.8 -89.4 6 -90.2Q3.2 -87.2 0.8 -86.6Q0 -90.2 -1 -90.2Q-3 -87 -6 -86.6Q-8.8 -89.4 -11.4 -89.8Q-14 -87 -16.6 -88.2Q-19 -86.8 -20.4 -82.2Z" fill="${fill}"/>`
      + `<path d="M-9.6 -99.8Q0.4 -104 10.6 -98.8Q14.8 -96.2 16.6 -92" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.75" stroke-linecap="round"/>`
      + `<path d="M-6.4 -92.4Q-3.2 -89.4 -1 -90.2M1.2 -91Q4 -88.8 7 -90.2" fill="none" stroke="${shade}" stroke-opacity=".3" stroke-width="0.9" stroke-linecap="round"/>`;
  }
  if (style === "side_part") {
    // Clean 3:7 side part sweeping gracefully to the right forehead (三七分短发)
    return `<path d="M-20.4 -82.4Q-21.6 -103.6 -11.4 -104.0Q-8.8 -102.6 -6.6 -104.4Q21.8 -104.6 20.6 -82.4Q19.4 -88 14.6 -89.4Q4.6 -86.8 -5.8 -92.6Q-8.6 -94.2 -11.2 -91.8Q-13.6 -88.2 -17.4 -86.8Q-19.6 -85.6 -20.4 -82.4Z" fill="${fill}"/>`
      + `<path d="M-6.2 -100.2Q4.4 -103.2 14.2 -96.2Q17 -93.6 18.2 -89.4" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.8" stroke-linecap="round"/>`
      + `<path d="M-9 -101.6Q-8.4 -97.6 -7.8 -94.2" fill="none" stroke="${shade}" stroke-opacity=".42" stroke-width="1.1" stroke-linecap="round"/>`;
  }
  if (style === "bob_bangs") {
    // Wispy 3-tuft air bangs + smooth cheek-framing inward bob (空气刘海波波头)
    return `<path d="M-20.8 -76.5Q-22.2 -104.6 0 -104.8Q22.2 -104.6 20.8 -76.5Q20.4 -71.5 18.2 -66.8Q17.6 -66.2 16.8 -67.8Q18.4 -74.5 17.8 -84Q15.6 -88.6 12.2 -89.6Q10.8 -85.8 8.2 -85.6Q5.8 -88.8 4 -89.6Q2 -85.8 0 -85.4Q-2 -85.8 -4 -89.6Q-5.8 -88.8 -8.2 -85.6Q-10.8 -85.8 -12.2 -89.6Q-15.6 -88.6 -17.8 -84Q-18.4 -74.5 -16.8 -67.8Q-17.6 -66.2 -18.2 -66.8Q-20.4 -71.5 -20.8 -76.5Z" fill="${fill}"/>`
      + `<path d="M-9.2 -99.4Q0.6 -103.8 10.6 -98.4Q16.2 -94.6 17.8 -88.2" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.8" stroke-linecap="round"/>`;
  }
  if (style === "clip_bob") {
    // Side-swept ear-length bob with smooth curved ends & candy acrylic hair clip (发卡短发)
    return `<path d="M-20.6 -77Q-21.8 -104.4 0 -104.5Q21.8 -104.4 20.6 -77Q20 -72.8 18.2 -69Q17.6 -68.4 17.0 -69.8Q18.6 -76.8 17.4 -84.2Q14 -88.4 7.2 -89.6Q-1.8 -90.6 -9.8 -90.2Q-14.6 -88.4 -17.6 -84Q-18.6 -76.8 -17.0 -69.8Q-17.6 -68.4 -18.2 -69Q-20 -72.8 -20.6 -77Z" fill="${fill}"/>`
      + `<path d="M-6.4 -99.8Q2.4 -103.2 11.8 -97.6Q16 -94.4 17.6 -88.8" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.75" stroke-linecap="round"/>`
      + `<rect x="-15.4" y="-92.2" width="7.8" height="2.6" rx="1.2" transform="rotate(-17 -11.5 -90.9)" fill="${lan}"/>`
      + `<line x1="-14.1" y1="-91.4" x2="-9.1" y2="-91.4" transform="rotate(-17 -11.5 -90.9)" stroke="${lanHi}" stroke-width=".75" stroke-linecap="round"/>`;
  }
  if (style === "half_bun") {
    // Soft parted bangs + visible top bun + scrunchie ring (半扎丸子头)
    return `<circle cx="0" cy="-105.2" r="7.8" fill="${fill}"/>`
      + `<path d="M-3.8 -108.4Q0 -111.2 4 -108" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.8).toFixed(2)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<ellipse cx="0" cy="-98.4" rx="6.2" ry="2.2" fill="${lan}"/>`
      + `<path d="M-3 -98.8Q0 -99.8 3 -98.8" fill="none" stroke="${lanHi}" stroke-width="0.9" stroke-linecap="round" opacity=".85"/>`
      + `<path d="M-20.4 -81.2Q-21.6 -103.4 0 -103.6Q21.6 -103.4 20.4 -81.2Q19 -87.4 13 -88.8Q6.2 -90.2 0 -93.2Q-6.2 -90.2 -13 -88.8Q-19 -87.4 -20.4 -81.2Z" fill="${fill}"/>`
      + `<path d="M-19.6 -82Q-18.8 -75.4 -16.2 -71.8M19.6 -82Q18.8 -75.4 16.2 -71.8" fill="none" stroke="${fill}" stroke-width="2.0" stroke-linecap="round"/>`
      + `<path d="M-8.8 -98.6Q0.4 -102.4 9.8 -97.6" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.7" stroke-linecap="round"/>`;
  }
  if (style === "low_ponytail") {
    // Gentle curtain bangs + delicate wispy cheek strands (低马尾)
    return `<path d="M-20.4 -81.4Q-21.8 -103.8 0 -104Q21.8 -103.8 20.4 -81.4Q18.8 -86.6 12.6 -88.8Q4.8 -90.6 0 -94.2Q-4.8 -90.6 -12.6 -88.8Q-18.8 -86.6 -20.4 -81.4Z" fill="${fill}"/>`
      + `<path d="M-19.4 -81.8Q-18.8 -74.6 -15.6 -70.6M19.4 -81.8Q18.8 -74.6 15.6 -70.6" fill="none" stroke="${fill}" stroke-width="2.0" stroke-linecap="round"/>`
      + `<path d="M-8.8 -99Q0.6 -103.4 10.2 -98Q15.8 -94.2 17.4 -87.6" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.8" stroke-linecap="round"/>`;
  }
  // long_straight — sleek crown with soft center parting and framing side wisps
  return `<path d="M-20.4 -81.6Q-21.8 -103.6 0 -103.8Q21.8 -103.6 20.4 -81.6Q19.4 -88 14.8 -89Q6 -90.4 0 -92.6Q-6 -90.4 -14.8 -89Q-19.4 -88 -20.4 -81.6Z" fill="${fill}"/>`
    + `<path d="M-19.5 -81.6Q-18.8 -73.8 -17.2 -69.5M19.5 -81.6Q18.8 -73.8 17.2 -69.5" fill="none" stroke="${fill}" stroke-width="2.3" stroke-linecap="round"/>`
    + `<path d="M-8.9 -98.8Q0.6 -103.6 10.2 -98Q16.6 -93.6 17.7 -85" fill="none" stroke="${white}" stroke-opacity="${shineOp}" stroke-width="1.9" stroke-linecap="round"/>`;
}

// Back-view head & hair layering with clean depth cues for all 8 hairstyles.
function hairRearOverlaySvg(style, fill, backLongFill, shadeRaw, lanyardRaw, hiRaw, shineOp, c) {
  const shade = c(shadeRaw);
  const lan = c(lanyardRaw);
  const lanHi = c(mixHex(lanyardRaw, "#FFFFFF", 0.45));
  const white = c("#FFFFFF");
  let out = `<ellipse cx="0" cy="-84" rx="20.6" ry="19.6" fill="${fill}"/>`;

  if (style === "long_straight") {
    out += `<path d="M-21.6 -84Q-23.4 -66.5 -22.6 -54Q-22 -46.2 -13.2 -46.2Q0 -44.8 13.2 -46.2Q22 -46.2 22.6 -54Q23.4 -66.5 21.6 -84Z" fill="${backLongFill}"/>`
      + `<path d="M-11.2 -78Q-12.2 -62 -10.8 -48.6M11.2 -78Q12.2 -62 10.8 -48.6" fill="none" stroke="${shade}" stroke-opacity=".28" stroke-width="1.2" stroke-linecap="round"/>`
      + `<path d="M-11.8 -51.6Q0 -48.4 11.8 -51.6" fill="none" stroke="${white}" stroke-opacity=".22" stroke-width="1.3" stroke-linecap="round"/>`;
  } else if (style === "bob_bangs") {
    out += `<path d="M-21 -84Q-22.4 -72.5 -20.8 -66Q-19.6 -59 -12 -59L12 -59Q19.6 -59 20.8 -66Q22.4 -72.5 21 -84Z" fill="${backLongFill}"/>`
      + `<path d="M-12.6 -64.4Q0 -61.2 12.6 -64.4" fill="none" stroke="${white}" stroke-opacity=".24" stroke-width="1.4" stroke-linecap="round"/>`;
  } else if (style === "clip_bob") {
    out += `<path d="M-20.6 -84Q-21.8 -74 -20.4 -68Q-19.2 -62.8 -11.5 -62.8L11.5 -62.8Q19.2 -62.8 20.4 -68Q21.8 -74 20.6 -84Z" fill="${backLongFill}"/>`
      + `<path d="M-11.2 -67.8Q0 -65 11.2 -67.8" fill="none" stroke="${white}" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>`
      + `<rect x="11.2" y="-82" width="5.2" height="2.2" rx="1" transform="rotate(14 13.8 -80.9)" fill="${lan}"/>`
      + `<line x1="12.2" y1="-81.2" x2="15.4" y2="-81.2" transform="rotate(14 13.8 -80.9)" stroke="${lanHi}" stroke-width=".6" stroke-linecap="round"/>`;
  } else if (style === "half_bun") {
    out += `<circle cx="0" cy="-105.2" r="8.0" fill="${fill}"/>`
      + `<path d="M-3.8 -108.4Q0 -111.4 4.2 -108" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.8).toFixed(2)}" stroke-width="1.4" stroke-linecap="round"/>`
      + `<path d="M-21 -84Q-22.4 -70 -21.2 -60.5Q-20.2 -54.8 -12.5 -54.8Q0 -53.6 12.5 -54.8Q20.2 -54.8 21.2 -60.5Q22.4 -70 21 -84Z" fill="${backLongFill}"/>`
      + `<ellipse cx="0" cy="-98.4" rx="6.4" ry="2.2" fill="${lan}"/>`
      + `<path d="M-3 -98.8Q0 -99.8 3 -98.8" fill="none" stroke="${lanHi}" stroke-width=".85" stroke-linecap="round"/>`
      + `<path d="M10.4 -94.8Q16.2 -91.4 17.6 -83.4" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.65).toFixed(2)}" stroke-width="1.6" stroke-linecap="round"/>`
      + `<path d="M-11.6 -59.8Q0 -57.2 11.6 -59.8" fill="none" stroke="${white}" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>`;
    void hiRaw;
    return out;
  } else if (style === "low_ponytail") {
    out += `<path d="M-15.6 -70Q0 -64.4 15.6 -70" fill="none" stroke="${shade}" stroke-opacity=".28" stroke-width="1.4" stroke-linecap="round"/>`
      + `<ellipse cx="0" cy="-68.5" rx="5.4" ry="2.4" fill="${lan}"/>`
      + `<path d="M-2.4 -69.2Q0 -70 2.4 -69.2" fill="none" stroke="${lanHi}" stroke-width=".85" stroke-linecap="round"/>`
      + `<path d="M-5.6 -67.2Q-10.4 -54.8 -4.8 -44.2Q0 -40.8 4.8 -44.2Q10.4 -54.8 5.6 -67.2Z" fill="${backLongFill}"/>`
      + `<path d="M-2.6 -61.8Q-4.4 -54.2 -1.2 -46.8" fill="none" stroke="${white}" stroke-opacity=".22" stroke-width="1.2" stroke-linecap="round"/>`;
  } else if (style === "buzz") {
    out = `<ellipse cx="0" cy="-84.5" rx="19.5" ry="18.5" fill="${fill}"/>`
      + `<path d="M-15.4 -71.2Q0 -66.2 15.4 -71.2L13.2 -67.2Q0 -64 -13.2 -67.2Z" fill="${shade}" opacity=".42"/>`;
  } else if (style === "side_part") {
    out = `<ellipse cx="0" cy="-84" rx="20.4" ry="19.4" fill="${fill}"/>`
      + `<path d="M-15.2 -69.8Q0 -65.4 15.2 -69.8" fill="none" stroke="${shade}" stroke-opacity=".35" stroke-width="2.0" stroke-linecap="round"/>`
      + `<path d="M-12.5 -98.2Q2 -103.6 13.8 -95.2" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.85).toFixed(2)}" stroke-width="1.7" stroke-linecap="round"/>`;
    return out;
  } else if (style === "short_fluffy") {
    out = `<ellipse cx="0" cy="-84.2" rx="20.6" ry="19.5" fill="${fill}"/>`
      + `<path d="M-16.2 -71.6L-12.6 -68.2L-7.2 -69.8L-2.4 -66.8L2.8 -69.6L7.6 -67.4L12.8 -69.4L16.2 -71.6" fill="none" stroke="${shade}" stroke-opacity=".38" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;
  }

  out += `<path d="M-9.4 -99.6Q0.6 -104.2 10.6 -98.8Q16.6 -94.2 17.8 -85.4" fill="none" stroke="${white}" stroke-opacity="${(shineOp * 0.82).toFixed(2)}" stroke-width="1.8" stroke-linecap="round"/>`;
  // Suppress unused warning on hiRaw while keeping signature clear for future rim tints
  void hiRaw;
  return out;
}

// 6 workplace garment styles with clean silhouettes and edge-aligned seams (no clipPath).
function topDetailSvg(style, topHex, isBack, c) {
  const white = c("#FFFFFF");
  const deep = c(shiftLum(topHex, 0.72));
  const softLight = c(mixHex(topHex, "#FFFFFF", 0.34));
  const shoulderHi = `<path d="M7.4 -66.5Q13.6 -65.8 14 -57.4" fill="none" stroke="${white}" stroke-opacity=".46" stroke-width="1.45" stroke-linecap="round"/>`;

  if (style === "hoodie") {
    return isBack
      ? `<path d="M-13.2 -67Q0 -54.2 13.2 -67Q9.2 -50.8 0 -50Q-9.2 -50.8 -13.2 -67Z" fill="${deep}" opacity=".62"/>`
        + `<path d="M-9.4 -64.4Q0 -55.4 9.4 -64.4" fill="none" stroke="${softLight}" stroke-opacity=".32" stroke-width="1.2" stroke-linecap="round"/>`
        + shoulderHi
      : `<path d="M-11.2 -67.2Q0 -58.6 11.2 -67.2" fill="none" stroke="${deep}" stroke-width="2.4" stroke-linecap="round"/>`
        + `<path d="M-4.3 -62.2L-4.6 -50.8M4.3 -62.2L4.6 -50.8" fill="none" stroke="${white}" stroke-width="1.25" stroke-linecap="round" opacity=".9"/>`
        + `<circle cx="-4.6" cy="-50.4" r=".95" fill="${c("#D6D9E2")}"/><circle cx="4.6" cy="-50.4" r=".95" fill="${c("#D6D9E2")}"/>`
        + `<path d="M-10.2 -39.5L10.2 -39.5L12 -28.6L-12 -28.6Z" fill="${deep}" opacity=".2"/>`
        + `<path d="M-10.2 -39.5L10.2 -39.5" fill="none" stroke="${deep}" stroke-opacity=".34" stroke-width="1.0" stroke-linecap="round"/>`
        + shoulderHi;
  }
  if (isBack) return shoulderHi;

  if (style === "jacket") {
    return `<path d="M-6.6 -67.5L0 -61.8L6.6 -67.5" fill="none" stroke="${deep}" stroke-width="2.3" stroke-linejoin="round"/>`
      + `<line x1="0" y1="-61.8" x2="0" y2="-24.6" stroke="${deep}" stroke-width="1.55" opacity=".78"/>`
      + `<rect x="-0.8" y="-58.6" width="1.6" height="2.8" rx="0.5" fill="${c("#D0D5DE")}"/>`
      + `<rect x="5.4" y="-56.4" width="4.6" height="1.9" rx="0.6" fill="${white}" opacity=".8"/>`
      + `<path d="M-11.2 -46Q-9.2 -37 -10.8 -29.5M11.2 -46Q9.2 -37 10.8 -29.5" fill="none" stroke="${deep}" stroke-opacity=".24" stroke-width="1.0" stroke-linecap="round"/>`
      + shoulderHi;
  }
  if (style === "plaid") {
    return `<line x1="-15.2" y1="-50.5" x2="15.2" y2="-50.5" stroke="${deep}" stroke-width="1.25" opacity=".24"/>`
      + `<line x1="-16.1" y1="-39.5" x2="16.1" y2="-39.5" stroke="${deep}" stroke-width="1.25" opacity=".24"/>`
      + `<line x1="-16.6" y1="-30.5" x2="16.6" y2="-30.5" stroke="${softLight}" stroke-width="1.0" opacity=".26"/>`
      + `<line x1="-7.6" y1="-66.6" x2="-8.3" y2="-24.8" stroke="${deep}" stroke-width="1.25" opacity=".24"/>`
      + `<line x1="7.6" y1="-66.6" x2="8.3" y2="-24.8" stroke="${deep}" stroke-width="1.25" opacity=".24"/>`
      + `<path d="M-6.4 -67.4L0 -57.8L6.4 -67.4Z" fill="${white}" opacity=".94"/>`
      + `<circle cx="0" cy="-47" r="1.0" fill="${white}" opacity=".85"/><circle cx="0" cy="-35.8" r="1.0" fill="${white}" opacity=".85"/>`
      + shoulderHi;
  }
  if (style === "cardigan") {
    return `<path d="M-7.4 -67.4L0 -45.2L7.4 -67.4Z" fill="${white}" opacity=".92"/>`
      + `<path d="M-7.6 -67.2L0 -45.2L7.6 -67.2" fill="none" stroke="${deep}" stroke-opacity=".46" stroke-width="1.5" stroke-linejoin="round"/>`
      + `<line x1="0" y1="-45.2" x2="0" y2="-24.6" stroke="${deep}" stroke-width="1.3" opacity=".55"/>`
      + `<circle cx="2.7" cy="-41.5" r="1.2" fill="${deep}"/><circle cx="2.7" cy="-34.5" r="1.2" fill="${deep}"/><circle cx="2.7" cy="-27.8" r="1.2" fill="${deep}"/>`
      + `<path d="M-13.5 -27.2L13.5 -27.2" fill="none" stroke="${deep}" stroke-opacity=".2" stroke-width="1.2" stroke-linecap="round"/>`
      + shoulderHi;
  }
  if (style === "polo") {
    return `<path d="M-7.6 -67.2L-1.6 -59.6L-9.4 -61.8Z" fill="${deep}" opacity=".68"/>`
      + `<path d="M7.6 -67.2L1.6 -59.6L9.4 -61.8Z" fill="${deep}" opacity=".68"/>`
      + `<rect x="-1.4" y="-61.4" width="2.8" height="10.8" rx="0.8" fill="${deep}" opacity=".34"/>`
      + `<circle cx="0" cy="-57.4" r="1.0" fill="${white}"/><circle cx="0" cy="-53.2" r="1.0" fill="${white}"/>`
      + shoulderHi;
  }
  // tee
  return `<path d="M-7.2 -67Q0 -61 7.2 -67" fill="none" stroke="${deep}" stroke-width="1.9" stroke-linecap="round"/>`
    + `<path d="M-12.2 -27.5L12.2 -27.5" fill="none" stroke="${white}" stroke-opacity=".28" stroke-width="1.2" stroke-linecap="round"/>`
    + shoulderHi;
}

// Tech-company lanyard & vertical ID badge (pure vector shapes, zero <text>).
function lanyardSvg(color, isBack, c) {
  const lan = c(color);
  if (isBack) {
    return `<path d="M-7.2 -66Q0 -61.5 7.2 -66" fill="none" stroke="${lan}" stroke-width="1.5" stroke-linecap="round"/>`;
  }
  return `<path d="M-4.6 -66.8L-0.9 -50.6M4.6 -66.8L0.9 -50.6" fill="none" stroke="${lan}" stroke-width="1.5" stroke-linecap="round"/>`
    + `<rect x="-1.2" y="-51.4" width="2.4" height="2.0" rx="0.5" fill="${c("#B4B8C4")}"/>`
    + `<rect x="-3.6" y="-49.6" width="7.2" height="10.2" rx="1.1" fill="${c("#FFFFFF")}" stroke="${c("#D8D4CE")}" stroke-width=".5"/>`
    + `<rect x="-3.6" y="-49.6" width="7.2" height="2.4" rx="0.6" fill="${lan}"/>`
    + `<circle cx="0" cy="-44.8" r="1.25" fill="${c("#B8BEC9")}"/>`
    + `<line x1="-2.1" y1="-41.8" x2="2.1" y2="-41.8" stroke="${c("#C6CAD2")}" stroke-width=".9" stroke-linecap="round"/>`;
}

// Lightweight transparent eyewear (never blocks eyes; omitted on back pose).
function glassesSvg(type, c) {
  if (type === "black-square") {
    const stroke = c("#26242C");
    return `<rect x="-12.4" y="-84.8" width="10" height="7.6" rx="1.8" fill="none" stroke="${stroke}" stroke-width="1.45"/>`
      + `<rect x="2.4" y="-84.8" width="10" height="7.6" rx="1.8" fill="none" stroke="${stroke}" stroke-width="1.45"/>`
      + `<path d="M-2.4 -81.2L2.4 -81.2M-12.4 -82.4L-18.8 -81.6M12.4 -82.4L18.8 -81.6" fill="none" stroke="${stroke}" stroke-width="1.3" stroke-linecap="round"/>`;
  }
  if (type === "gold-round") {
    const stroke = c("#B89352");
    return `<circle cx="-7.3" cy="-80.9" r="5.1" fill="none" stroke="${stroke}" stroke-width="1.15"/>`
      + `<circle cx="7.3" cy="-80.9" r="5.1" fill="none" stroke="${stroke}" stroke-width="1.15"/>`
      + `<path d="M-2.2 -81.2Q0 -82.8 2.2 -81.2M-12.4 -81.5L-18.8 -81.2M12.4 -81.5L18.8 -81.2" fill="none" stroke="${stroke}" stroke-width="1.1" stroke-linecap="round"/>`;
  }
  if (type === "half-rim") {
    const stroke = c("#333640");
    return `<path d="M-12.4 -81.2L-12.4 -83.4Q-12.4 -85 -10.8 -85L-4 -85Q-2.4 -85 -2.4 -83.4L-2.4 -81.2" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round"/>`
      + `<path d="M2.4 -81.2L2.4 -83.4Q2.4 -85 4 -85L10.8 -85Q12.4 -85 12.4 -83.4L12.4 -81.2" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round"/>`
      + `<path d="M-12.4 -81.2L-12.4 -78.8Q-7.4 -76.4 -2.4 -78.8L-2.4 -81.2M2.4 -81.2L2.4 -78.8Q7.4 -76.4 12.4 -78.8L12.4 -81.2" fill="none" stroke="${stroke}" stroke-opacity=".35" stroke-width=".9"/>`
      + `<path d="M-2.4 -82.6L2.4 -82.6M-12.4 -82.4L-18.8 -81.6M12.4 -82.4L18.8 -81.6" fill="none" stroke="${stroke}" stroke-width="1.2"/>`;
  }
  return "";
}

function browSvg(brow, colorRaw, c) {
  const stroke = c(colorRaw);
  if (brow === "straight") {
    return `<path d="M-11.2 -86.2L-4.2 -86.6M4.2 -86.6L11.2 -86.2" fill="none" stroke="${stroke}" stroke-width="1.45" stroke-linecap="round"/>`;
  }
  return `<path d="M-11.2 -85.8Q-7.7 -87.8 -4.2 -86.2M4.2 -86.2Q7.7 -87.8 11.2 -85.8" fill="none" stroke="${stroke}" stroke-width="1.25" stroke-linecap="round"/>`;
}

// 4 localized drink cups positioned at x in [-10, +9.5], y in [-58, -42] (straw tip lightly extends).
function cupSvg(kind, lanyardRaw, c, defs) {
  if (kind === "thermos") {
    const body = defs.linear(-8.2, 0, 2.4, 0, [[0, "#9DA6B4"], [0.45, "#ECEFF4"], [1, "#AEB6C4"]]);
    return `<rect x="-8.2" y="-55.8" width="10.6" height="13.4" rx="2.2" fill="${body}"/>`
      + `<rect x="-8.2" y="-58" width="10.6" height="3.0" rx="1.1" fill="${c("#323846")}"/>`
      + `<line x1="-6.6" y1="-56.5" x2="0.8" y2="-56.5" stroke="${c("#6B7280")}" stroke-width=".75" stroke-linecap="round"/>`
      + `<rect x="-6.3" y="-53.4" width="1.6" height="9.2" rx="0.8" fill="${c("#FFFFFF")}" opacity=".48"/>`;
  }
  if (kind === "milktea") {
    const tea = defs.linear(0, -55, 0, -42.6, [[0, "#F0D7B4"], [0.42, "#DFBA90"], [1, "#C99F72"]]);
    return `<rect x="-8.4" y="-55.2" width="11.2" height="12.6" rx="2.0" fill="${tea}" stroke="${c("#D9C5AB")}" stroke-width=".9"/>`
      + `<path d="M-8.4 -54.2Q-2.8 -58.8 2.8 -54.2L2.8 -52.2L-8.4 -52.2Z" fill="${c("#FFF6E8")}" stroke="${c("#D4C4AC")}" stroke-width=".65"/>`
      + `<circle cx="-6.0" cy="-44.2" r="1.15" fill="${c("#422820")}"/><circle cx="-3.1" cy="-43.9" r="1.15" fill="${c("#422820")}"/>`
      + `<circle cx="-0.1" cy="-44.3" r="1.15" fill="${c("#422820")}"/><circle cx="-4.6" cy="-46.0" r="1.0" fill="${c("#422820")}"/>`
      + `<circle cx="-6.3" cy="-44.5" r=".35" fill="${c("#8D6E63")}"/><circle cx="-3.4" cy="-44.2" r=".35" fill="${c("#8D6E63")}"/>`
      + `<path d="M-1.8 -55.4L0.6 -61.6" stroke="${c(lanyardRaw)}" stroke-width="2.1" stroke-linecap="round"/>`;
  }
  if (kind === "greentea") {
    const liquid = defs.linear(0, -52.2, 0, -43.6, [[0, "#D4E8A9"], [1, "#A8CA7B"]]);
    return `<rect x="-8.6" y="-54.6" width="11.4" height="12.0" rx="2.2" fill="${c("#EDF6F0")}" opacity=".88" stroke="${c("#B8CFC2")}" stroke-width=".9"/>`
      + `<rect x="-7.6" y="-52.2" width="9.4" height="8.6" rx="1.4" fill="${liquid}" opacity=".82"/>`
      + `<ellipse cx="-5.0" cy="-44.8" rx="1.8" ry="0.7" fill="${c("#4C7847")}"/>`
      + `<ellipse cx="-1.6" cy="-45.2" rx="1.5" ry="0.65" fill="${c("#5B8A53")}"/>`
      + `<ellipse cx="-3.4" cy="-46.2" rx="1.2" ry="0.55" fill="${c("#426A3E")}"/>`
      + `<rect x="-6.8" y="-52.8" width="1.2" height="8.0" rx="0.6" fill="${c("#FFFFFF")}" opacity=".42"/>`
      + `<path d="M2.8 -51.8q4.2 0 4.2 3.2t-4.2 3.2" fill="none" stroke="${c("#D3E3DA")}" stroke-width="1.8"/>`;
  }
  // mug
  const body = defs.linear(-9, 0, 4, 0, [[0, "#FFFFFF"], [1, "#E9E2DA"]]);
  return `<rect x="-9.4" y="-54" width="13.4" height="11.4" rx="2.6" fill="${body}"/>`
    + `<rect x="-9.4" y="-49.4" width="13.4" height="3.3" fill="${c(lanyardRaw)}"/>`
    + `<path d="M4 -51.4q5.2 0 5.2 3.6t-5.2 3.6" fill="none" stroke="${c("#FFFFFF")}" stroke-width="2.3"/>`
    + `<ellipse cx="-2.7" cy="-54" rx="6.7" ry="1.8" fill="${c("#6A3A30")}"/>`
    + `<path d="M-4.6 -56.4Q-5.4 -58.2 -4.2 -59.6M-1 -56.2Q-0.2 -57.8 -1.2 -59.2" fill="none" stroke="${c("#FFFFFF")}" stroke-opacity=".5" stroke-width=".9" stroke-linecap="round"/>`;
}

function renderCharacter(p, pose, theme, faceMode = false) {
  const isDark = theme === "dark" && !faceMode;
  const c = (hex) => (isDark ? toDarkHex(hex) : hex);
  const defs = new Defs(c);
  const skin = SKIN_TONES[p.skin];
  const hair = HAIR_COLORS[p.hairColor];
  const isBack = pose === "back";
  const isCup = pose === "cup";
  const openMouth = pose === "wave" || pose === "cheer";

  const pantFill = defs.linear(0, isCup ? -31 : -29, 0, isCup ? -14 : -4, [[0, p.pants], [1, shiftLum(p.pants, 1.04)]]);
  const hairBackFill = defs.linear(0, -100, 0, -46, [[0, hair.base], [1, hair.shade]]);
  const hairFrontFill = defs.linear(-6, -104, 6, -86, [[0, hair.hi], [1, hair.base]]);
  const backLongFill = defs.linear(0, -84, 0, -44, [[0, hair.base], [1, hair.shade]]);
  const topFill = defs.linear(-10, -67, 10, -25, [[0, p.top], [1, shiftLum(p.top, 0.82)]]);
  const faceFill = defs.radial(-5.5, -90, 27, [[0, skin.hi], [0.62, skin.base], [1, skin.shade]]);
  const armStroke = c(shiftLum(p.top, 0.92));
  const shoeCol = c(PANT_SHOE[p.pants]);
  const browRaw = mixHex(hair.base, "#2B2430", 0.2);
  const parts = [];

  // Legs & shoes (omitted for sit and back poses)
  if (!isBack && pose !== "sit") {
    const legY = isCup ? -31 : -29;
    const legH = isCup ? 17 : 25;
    const shoeY = isCup ? -11.5 : -3.6;
    parts.push(`<rect x="-10.6" y="${legY}" width="9.6" height="${legH}" rx="4.6" fill="${pantFill}"/>`);
    parts.push(`<rect x="1" y="${legY}" width="9.6" height="${legH}" rx="4.6" fill="${pantFill}"/>`);
    parts.push(`<ellipse cx="-6.7" cy="${shoeY}" rx="7.7" ry="4.7" fill="${shoeCol}"/>`);
    parts.push(`<ellipse cx="6.7" cy="${shoeY}" rx="7.7" ry="4.7" fill="${shoeCol}"/>`);
    parts.push(`<ellipse cx="-7.4" cy="${shoeY - 1.5}" rx="3.4" ry="1.5" fill="${c("#FFFFFF")}" opacity=".16"/>`);
    parts.push(`<ellipse cx="6" cy="${shoeY - 1.5}" rx="3.4" ry="1.5" fill="${c("#FFFFFF")}" opacity=".16"/>`);
  }

  // Rear hair layer behind torso
  const hb = hairBackSvg(p.hair, hairBackFill, hair.shade, hair.hi, p.lanyard, c);
  if (hb) parts.push(hb);

  // Back arms sit behind torso
  if (isBack) {
    parts.push(`<path d="M-15 -59Q-18.4 -50 -16.6 -41" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<path d="M15 -59Q18.4 -50 16.6 -41" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
  }

  // Torso, garment details, lanyard badge & neck
  parts.push(`<path d="M-14.6 -60Q-14.6 -67.6 -6.6 -67.6L6.6 -67.6Q14.6 -67.6 14.6 -60L16.9 -33Q17.5 -24.4 8.6 -24.4L-8.6 -24.4Q-17.5 -24.4 -16.9 -33Z" fill="${topFill}"/>`);
  parts.push(`<path d="M-16.7 -35.4Q0 -29.4 16.7 -35.4L16.9 -33Q17.5 -24.4 8.6 -24.4L-8.6 -24.4Q-17.5 -24.4 -16.9 -33Z" fill="${c(shiftLum(p.top, 0.7))}" opacity=".28"/>`);
  parts.push(topDetailSvg(p.topStyle, p.top, isBack, c));
  parts.push(lanyardSvg(p.lanyard, isBack, c));
  parts.push(`<ellipse cx="0" cy="${isBack ? -66.4 : -67.2}" rx="5.6" ry="${isBack ? 3.6 : 3.5}" fill="${c(skin.shade)}"/>`);

  // Front arms & hands (+ cup)
  if (pose === "stand") {
    parts.push(`<path d="M-15 -59Q-19 -50 -19.4 -36" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="-19.6" cy="-33.6" r="5.1" fill="${c(skin.base)}"/>`);
    parts.push(`<path d="M15 -59Q19 -50 19.4 -36" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="19.6" cy="-33.6" r="5.1" fill="${c(skin.base)}"/>`);
  } else if (pose === "sit") {
    parts.push(`<path d="M-15 -59Q-18 -48 -10.4 -40.4" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="-9" cy="-38.6" r="5.1" fill="${c(skin.base)}"/>`);
    parts.push(`<path d="M15 -59Q18 -48 10.4 -40.4" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="9" cy="-38.6" r="5.1" fill="${c(skin.base)}"/>`);
  } else if (pose === "wave") {
    parts.push(`<path d="M-15 -59Q-20 -49 -23 -36" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="-23.2" cy="-33.6" r="5.1" fill="${c(skin.base)}"/>`);
    parts.push(`<path d="M14.4 -59.4Q22.6 -62 26 -82" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<path d="M18 -63.6Q21.4 -66.4 22.8 -80" fill="none" stroke="${c("#FFFFFF")}" stroke-opacity=".38" stroke-width="1.4" stroke-linecap="round"/>`);
    parts.push(`<circle cx="26.6" cy="-86.6" r="5.1" fill="${c(skin.base)}"/>`);
  } else if (pose === "cheer") {
    parts.push(`<path d="M-15 -59Q-20 -49 -23 -36" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="-23.2" cy="-33.6" r="5.1" fill="${c(skin.base)}"/>`);
    parts.push(`<path d="M14.4 -59.6Q25 -66 27.4 -90" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<path d="M18.4 -65Q22.6 -70.6 24.2 -88" fill="none" stroke="${c("#FFFFFF")}" stroke-opacity=".38" stroke-width="1.4" stroke-linecap="round"/>`);
    parts.push(`<circle cx="28" cy="-95.6" r="5.1" fill="${c(skin.base)}"/>`);
  } else if (pose === "cup") {
    parts.push(`<path d="M15 -59Q19 -50 18.6 -37" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="18.8" cy="-34.6" r="5.1" fill="${c(skin.base)}"/>`);
    parts.push(cupSvg(p.cup, p.lanyard, c, defs));
    parts.push(`<path d="M-15 -59Q-20 -49 -11.6 -45.4" fill="none" stroke="${armStroke}" stroke-width="9.6" stroke-linecap="round"/>`);
    parts.push(`<circle cx="-10.4" cy="-45" r="5.1" fill="${c(skin.base)}"/>`);
  }

  // Ears
  parts.push(`<circle cx="-19.3" cy="-81.4" r="3.7" fill="${c(skin.shade)}"/>`);
  parts.push(`<circle cx="19.3" cy="-81.4" r="3.7" fill="${c(skin.shade)}"/>`);

  if (isBack) {
    parts.push(hairRearOverlaySvg(p.hair, hairFrontFill, backLongFill, hair.shade, p.lanyard, hair.hi, hair.shine, c));
  } else {
    parts.push(`<ellipse cx="0" cy="-83" rx="19.6" ry="18.3" fill="${faceFill}"/>`);
    parts.push(`<circle cx="-12.6" cy="-75.4" r="4.2" fill="${c(skin.blush)}" opacity=".38"/>`);
    parts.push(`<circle cx="12.6" cy="-75.4" r="4.2" fill="${c(skin.blush)}" opacity=".38"/>`);
    parts.push(browSvg(p.brow, browRaw, c));
    parts.push(`<ellipse cx="-7.3" cy="-80.8" rx="2.1" ry="2.8" fill="${c("#2B2430")}"/>`);
    parts.push(`<ellipse cx="7.3" cy="-80.8" rx="2.1" ry="2.8" fill="${c("#2B2430")}"/>`);
    parts.push(`<circle cx="-6.5" cy="-82" r=".72" fill="${c("#FFFFFF")}"/>`);
    parts.push(`<circle cx="8.1" cy="-82" r=".72" fill="${c("#FFFFFF")}"/>`);
    if (openMouth) {
      parts.push(`<path d="M-4.2 -75Q0 -68.4 4.2 -75Q0 -73.6 -4.2 -75Z" fill="${c(skin.mouth)}"/>`);
    } else {
      parts.push(`<path d="M-3.3 -74Q0 -70.8 3.3 -74" fill="none" stroke="${c(skin.mouth)}" stroke-width="1.5" stroke-linecap="round"/>`);
    }
    const gl = glassesSvg(p.glasses, c);
    if (gl) parts.push(gl);
    parts.push(hairFrontSvg(p.hair, hairFrontFill, hair.shine, p.lanyard, c, hair.shade));
  }

  if (faceMode) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="-30 -110 60 60">${defs.toString()}<rect x="-30" y="-110" width="60" height="60" rx="14" fill="${p.faceBg}"/><g transform="translate(0 4)">${parts.join("")}</g></svg>\n`;
  }
  const transform = isCup ? "scale(0.64) translate(0 25)" : "scale(0.64)";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-27 -76 57 92" width="114" height="184">${defs.toString()}<g transform="${transform}">${parts.join("")}</g></svg>\n`;
}

const outDirs = [
  join(ROOT, "mods/studio-office/art/light/people"),
  join(ROOT, "mods/studio-office/art/dark/people"),
  join(ROOT, "mods/studio-bar/faces"),
];
for (const d of outDirs) mkdirSync(d, { recursive: true });

for (const person of ROSTER) {
  for (const theme of ["light", "dark"]) {
    for (const pose of POSES) {
      writeFileSync(
        join(ROOT, `mods/studio-office/art/${theme}/people/${person.id}-${pose}.svg`),
        renderCharacter(person, pose, theme, false),
        "utf8",
      );
    }
  }
  const face = renderCharacter(person, "stand", "light", true);
  writeFileSync(join(ROOT, `mods/studio-bar/faces/${person.id}.svg`), face, "utf8");
}

console.log(`Baked ${ROSTER.length * POSES.length * 2} people SVGs + ${ROSTER.length} face SVGs.`);
