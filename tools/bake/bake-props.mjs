// tools/bake/bake-props.mjs — 8 modern Chinese R&D office props axonometric SVG baker.
// Run with: bun tools/bake/bake-props.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

// Verified Light -> Dark ambient matrix (Design Spec §2.3.4, self-contained).
function parseHex(hex) {
  const s = String(hex).trim().replace(/^#/, "");
  const full = s.length === 3 ? s.split("").map((x) => x + x).join("") : s;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toHex = (r, g, b) =>
  "#" + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, "0")).join("").toUpperCase();
function toDarkHex(hex) {
  const [r, g, b] = parseHex(hex);
  return toHex(0.68493 * r + 1.319, 0.69469 * g + 1.641, 0.85550 * b + 4.040);
}
function mixHex(a, b, t) {
  const pa = parseHex(a);
  const pb = parseHex(b);
  return toHex(
    pa[0] + (pb[0] - pa[0]) * t,
    pa[1] + (pb[1] - pa[1]) * t,
    pa[2] + (pb[2] - pa[2]) * t,
  );
}

// Exact axonometric basis from mods/studio-office/scene-data.js (proj.{cx,cy,ix,iy} / T).
const CX = 1.15085;
const CY = 0.241845;
const IX = -0.418875;
const IY = 0.664463;
const pt = (c, i, z = 0) => [c * CX + i * IX, c * CY + i * IY - z];
const fnum = (n) => Number(n.toFixed(2));
const frontMat = (tx, ty) => `matrix(${CX} ${CY} 0 1 ${fnum(tx)} ${fnum(ty)})`;
const sideMat = (tx, ty) => `matrix(${-IX} ${-IY} 0 1 ${fnum(tx)} ${fnum(ty)})`;
const topMat = (tx, ty) => `matrix(${CX} ${CY} ${IX} ${IY} ${fnum(tx)} ${fnum(ty)})`;

class PropCtx {
  constructor(theme) {
    this.dark = theme === "dark";
    this.defs = [];
  }
  col(hex, glow = false) {
    if (!this.dark || glow) return hex;
    return toDarkHex(hex);
  }
  lin(x1, y1, x2, y2, stops, glow = false) {
    const id = `g${this.defs.length}`;
    const body = stops
      .map(
        ([o, h, op]) =>
          `<stop offset="${o}" stop-color="${this.col(h, glow)}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`,
      )
      .join("");
    this.defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fnum(x1)}" y1="${fnum(y1)}" x2="${fnum(x2)}" y2="${fnum(y2)}">${body}</linearGradient>`,
    );
    return `url(#${id})`;
  }
  rad(cx, cy, r, stops, glow = true) {
    const id = `g${this.defs.length}`;
    const body = stops
      .map(
        ([o, h, op]) =>
          `<stop offset="${o}" stop-color="${this.col(h, glow)}"${op !== undefined ? ` stop-opacity="${op}"` : ""}/>`,
      )
      .join("");
    this.defs.push(
      `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fnum(cx)}" cy="${fnum(cy)}" r="${fnum(r)}">${body}</radialGradient>`,
    );
    return `url(#${id})`;
  }
  box({
    c,
    i,
    z = 0,
    w,
    d,
    h,
    front,
    side,
    top,
    frontExtra = "",
    sideExtra = "",
    topExtra = "",
    edge = "#FFFFFF",
    edgeOp = 0.45,
    rx = 1.0,
    strokeW = null,
    noEdge = false,
  }) {
    const p00 = pt(c, i + d, z);
    const p10 = pt(c + w, i + d, z);
    const p11 = pt(c + w, i, z);
    const t00 = pt(c, i + d, z + h);
    const t10 = pt(c + w, i + d, z + h);
    const t11 = pt(c + w, i, z + h);
    const t01 = pt(c, i, z + h);
    const gf = this.lin(0, -h, 0, 0, [
      [0, front],
      [1, mixHex(front, "#2A2B36", 0.12)],
    ]);
    const gs = this.lin(0, -h, 0, 0, [
      [0, side],
      [1, mixHex(side, "#2A2B36", 0.08)],
    ]);
    const seam = this.col(mixHex(front, side, 0.5));
    const sw = strokeW ?? Math.min(0.9, Math.max(0.24, Math.min(w, d, h) * 0.12));
    const hull = [p00, p10, p11, t11, t01, t00]
      .map(([x, y]) => `${fnum(x)},${fnum(y)}`)
      .join(" ");
    const hiLine = [t00, t10, t11]
      .map(([x, y]) => `${fnum(x)},${fnum(y)}`)
      .join(" ");
    return (
      `<polygon points="${hull}" fill="${seam}" stroke="${seam}" stroke-width="${fnum(sw)}" stroke-linejoin="round"/>` +
      `<g transform="${frontMat(p00[0], p00[1])}"><rect x="0" y="${fnum(-h)}" width="${fnum(w)}" height="${fnum(h)}" rx="${fnum(rx)}" fill="${gf}"/>${frontExtra}</g>` +
      `<g transform="${sideMat(p10[0], p10[1])}"><rect x="0" y="${fnum(-h)}" width="${fnum(d)}" height="${fnum(h)}" rx="${fnum(rx)}" fill="${gs}"/>${sideExtra}</g>` +
      `<g transform="${topMat(t01[0], t01[1])}"><rect x="0" y="0" width="${fnum(w)}" height="${fnum(d)}" rx="${fnum(rx)}" fill="${this.col(top)}"/>${topExtra}</g>` +
      (noEdge
        ? ""
        : `<polyline points="${hiLine}" fill="none" stroke="${this.col(edge)}" stroke-opacity="${edgeOp}" stroke-width="0.75" stroke-linejoin="round" stroke-linecap="round"/>`)
    );
  }
  cyl(cx, cy, rx, ry, h, bodyLeft, bodyMid, bodyRight, topCol, opts = {}) {
    const glow = opts.glow ?? false;
    const g = this.lin(
      cx - rx,
      0,
      cx + rx,
      0,
      [
        [0, bodyLeft],
        [0.52, bodyMid],
        [1, bodyRight],
      ],
      glow,
    );
    const bodyOp = opts.opacity !== undefined ? ` fill-opacity="${opts.opacity}"` : "";
    const topOp = opts.topOpacity !== undefined ? ` fill-opacity="${opts.topOpacity}"` : "";
    const topStroke = opts.topStroke
      ? ` stroke="${this.col(opts.topStroke, glow)}" stroke-width="${fnum(opts.topStrokeW ?? 0.6)}"`
      : "";
    const rim = opts.rimOp
      ? `<path d="M${fnum(cx - rx)} ${fnum(cy - h)}A${fnum(rx)} ${fnum(ry)} 0 0 0 ${fnum(cx + rx)} ${fnum(cy - h)}" fill="none" stroke="${this.col("#FFFFFF", glow)}" stroke-opacity="${opts.rimOp}" stroke-width="0.75" stroke-linecap="round"/>`
      : "";
    return (
      `<path d="M${fnum(cx - rx)} ${fnum(cy - h)}L${fnum(cx - rx)} ${fnum(cy)}A${fnum(rx)} ${fnum(ry)} 0 0 0 ${fnum(cx + rx)} ${fnum(cy)}L${fnum(cx + rx)} ${fnum(cy - h)}Z" fill="${g}"${bodyOp}/>` +
      `<ellipse cx="${fnum(cx)}" cy="${fnum(cy - h)}" rx="${fnum(rx)}" ry="${fnum(ry)}" fill="${this.col(topCol, glow)}"${topOp}${topStroke}/>` +
      rim
    );
  }
  taperCyl(cx, cy, rxBot, rxTop, ryRatio, h, bodyLeft, bodyMid, bodyRight, topCol, opts = {}) {
    const glow = opts.glow ?? false;
    const ryBot = rxBot * ryRatio;
    const ryTop = rxTop * ryRatio;
    const g = this.lin(
      cx - rxTop,
      0,
      cx + rxTop,
      0,
      [
        [0, bodyLeft],
        [0.52, bodyMid],
        [1, bodyRight],
      ],
      glow,
    );
    const bodyOp = opts.opacity !== undefined ? ` fill-opacity="${opts.opacity}"` : "";
    const rim = opts.rimOp
      ? `<path d="M${fnum(cx - rxTop)} ${fnum(cy - h)}A${fnum(rxTop)} ${fnum(ryTop)} 0 0 0 ${fnum(cx + rxTop)} ${fnum(cy - h)}" fill="none" stroke="${this.col("#FFFFFF", glow)}" stroke-opacity="${opts.rimOp}" stroke-width="0.7" stroke-linecap="round"/>`
      : "";
    return (
      `<path d="M${fnum(cx - rxTop)} ${fnum(cy - h)}L${fnum(cx - rxBot)} ${fnum(cy)}A${fnum(rxBot)} ${fnum(ryBot)} 0 0 0 ${fnum(cx + rxBot)} ${fnum(cy)}L${fnum(cx + rxTop)} ${fnum(cy - h)}Z" fill="${g}"${bodyOp}/>` +
      `<ellipse cx="${fnum(cx)}" cy="${fnum(cy - h)}" rx="${fnum(rxTop)}" ry="${fnum(ryTop)}" fill="${this.col(topCol, glow)}"/>` +
      rim
    );
  }
  shadow(cx, cy, rx, ry, op = 0.16) {
    return `<ellipse cx="${fnum(cx)}" cy="${fnum(cy)}" rx="${fnum(rx)}" ry="${fnum(ry)}" fill="${this.col("#4E4742")}" opacity="${op}"/>`;
  }
  wrap(viewBox, w, h, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${w}" height="${h}"><defs>${this.defs.join("")}</defs>${body}</svg>\n`;
  }
}

const PROPS = {
  // 1. 现代直饮咖啡水吧台（浅木+哑光白矮柜、银黑意式咖啡/即热饮水机、极简白电水壶、咖啡豆罐、纸杯架）
  "drink-tap": {
    vb: "-16 -55 55 83",
    w: 110,
    h: 166,
    draw(x) {
      const out = [];
      // Modern matte-white & light-oak cabinet
      out.push(
        x.box({
          c: 0,
          i: 0,
          z: 0,
          w: 28,
          d: 22,
          h: 32.5,
          front: "#EAE5DC",
          side: "#D6B78E",
          top: "#EFE0C8",
          rx: 1.2,
          edgeOp: 0.42,
          frontExtra:
            // Dark slate kick-plate plinth
            `<rect x="0" y="-3.2" width="28" height="3.2" rx="0.4" fill="${x.col("#3E4350")}"/>` +
            // Two minimalist matte-white cabinet doors with vertical slim charcoal pulls
            `<rect x="2.0" y="-29.6" width="11.2" height="24.6" rx="0.8" fill="${x.col("#F4F1EB")}" stroke="${x.col("#D8D1C6")}" stroke-width="0.45"/>` +
            `<rect x="14.8" y="-29.6" width="11.2" height="24.6" rx="0.8" fill="${x.col("#F4F1EB")}" stroke="${x.col("#D8D1C6")}" stroke-width="0.45"/>` +
            `<rect x="11.0" y="-22.6" width="0.95" height="6.2" rx="0.45" fill="${x.col("#474D5C")}"/>` +
            `<rect x="16.05" y="-22.6" width="0.95" height="6.2" rx="0.45" fill="${x.col("#474D5C")}"/>`,
          sideExtra:
            `<rect x="0" y="-3.2" width="22" height="3.2" rx="0.4" fill="${x.col("#494F5E")}"/>` +
            `<line x1="6.5" y1="-29.5" x2="6.5" y2="-4.8" stroke="${x.col("#C6A378")}" stroke-opacity=".28" stroke-width="0.7"/>` +
            `<line x1="14.5" y1="-29.5" x2="14.5" y2="-4.8" stroke="${x.col("#C6A378")}" stroke-opacity=".28" stroke-width="0.7"/>`,
        }),
      );
      // Light natural oak overhanging countertop
      out.push(
        x.box({
          c: -0.8,
          i: -0.8,
          z: 32.5,
          w: 29.6,
          d: 23.6,
          h: 2.0,
          front: "#C49D6E",
          side: "#D6B284",
          top: "#F0DAC0",
          rx: 0.9,
          edgeOp: 0.65,
        }),
      );

      // Matte charcoal airtight coffee-bean canister (back-left, clear of kettle spout)
      const [cn1x, cn1y] = pt(3.6, 4.6, 34.5);
      out.push(x.shadow(cn1x, cn1y + 0.3, 3.4, 1.8, 0.14));
      out.push(x.cyl(cn1x, cn1y, 2.85, 1.6, 8.6, "#393E49", "#4D5361", "#656C7B", "#DFC299", { rimOp: 0.35 }));
      out.push(`<ellipse cx="${fnum(cn1x)}" cy="${fnum(cn1y - 8.6)}" rx="2.8" ry="1.55" fill="${x.col("#D8B98D")}"/>`);
      out.push(`<ellipse cx="${fnum(cn1x)}" cy="${fnum(cn1y - 9.0)}" rx="2.1" ry="1.1" fill="${x.col("#E9D0AC")}"/>`);

      // Minimal matte-white electric gooseneck kettle (back-center)
      const [kx, ky] = pt(10.8, 8.4, 34.5);
      out.push(x.shadow(kx, ky + 0.3, 4.1, 2.1, 0.15));
      out.push(x.cyl(kx, ky, 3.35, 1.75, 1.3, "#3A3F4B", "#525866", "#6A7182", "#474D5C"));
      out.push(
        `<path d="M${fnum(kx - 2.8)} ${fnum(ky - 4.4)}C${fnum(kx - 4.8)} ${fnum(ky - 4.6)} ${fnum(kx - 4.5)} ${fnum(ky - 8.6)} ${fnum(kx - 5.6)} ${fnum(ky - 9.6)}" fill="none" stroke="${x.col("#E6E2DA")}" stroke-width="1.25" stroke-linecap="round"/>`,
      );
      out.push(
        x.taperCyl(kx, ky - 1.3, 3.05, 2.75, 0.54, 7.6, "#DCD7CE", "#F2EFE8", "#FFFFFF", "#FAF7F2", { rimOp: 0.55 }),
      );
      out.push(`<ellipse cx="${fnum(kx)}" cy="${fnum(ky - 8.9)}" rx="2.55" ry="1.32" fill="${x.col("#E3DDD2")}"/>`);
      out.push(`<circle cx="${fnum(kx)}" cy="${fnum(ky - 10.2)}" r="1.0" fill="${x.col("#C7A072")}"/>`);
      out.push(
        `<path d="M${fnum(kx - 5.4)} ${fnum(ky - 11.2)}Q${fnum(kx - 6.5)} ${fnum(ky - 13.6)} ${fnum(kx - 4.9)} ${fnum(ky - 15.6)}" fill="none" stroke="${x.col("#FFFFFF", x.dark)}" stroke-opacity=".5" stroke-width="0.85" stroke-linecap="round"/>`,
      );

      // Sleek silver-and-black automatic espresso / instant-hot water dispenser (back-right)
      out.push(
        x.box({
          c: 15.6,
          i: 4.0,
          z: 34.5,
          w: 11.2,
          d: 9.8,
          h: 15.6,
          front: "#404552",
          side: "#BFC5CF",
          top: "#D9DEE6",
          rx: 0.9,
          edgeOp: 0.45,
          frontExtra:
            // Brushed aluminum lower chassis & recessed dark brewing bay
            `<rect x="0.8" y="-15.0" width="9.6" height="5.2" rx="0.6" fill="${x.col("#2B2F3A")}"/>` +
            `<rect x="1.6" y="-9.2" width="8.0" height="7.4" rx="0.5" fill="${x.col("#232730")}"/>` +
            // Twin chrome espresso/water spout nozzles
            `<rect x="4.0" y="-9.2" width="1.0" height="2.4" rx="0.25" fill="${x.col("#C7CCD6")}"/>` +
            `<rect x="6.2" y="-9.2" width="1.0" height="2.4" rx="0.25" fill="${x.col("#C7CCD6")}"/>` +
            // Tiny espresso cup seated inside bay
            `<rect x="4.1" y="-4.4" width="3.0" height="2.4" rx="0.4" fill="${x.col("#F6F3ED")}"/>` +
            // Dark drip shelf floor
            `<rect x="1.2" y="-2.0" width="8.8" height="1.2" rx="0.3" fill="${x.col("#9DA4B2")}"/>` +
            // Status indicators (glow-whitelisted in dark mode)
            `<rect x="2.2" y="-13.1" width="3.0" height="1.15" rx="0.5" fill="${x.col("#63D5F5", true)}"/>` +
            `<circle cx="7.4" cy="-12.5" r="0.85" fill="${x.col("#FF9D4D", true)}"/>` +
            `<circle cx="8.9" cy="-12.5" r="0.65" fill="${x.col("#7CE89A", true)}"/>`,
          topExtra:
            `<rect x="1.2" y="1.2" width="8.8" height="4.4" rx="0.6" fill="${x.col("#4F5666")}"/>` +
            `<rect x="2.4" y="6.6" width="6.4" height="2.2" rx="0.5" fill="${x.col("#B8C0CC")}"/>`,
        }),
      );
      if (x.dark) {
        const [l1x, l1y] = pt(19.6, 13.8, 47.0);
        const [l2x, l2y] = pt(23.0, 13.8, 47.0);
        out.push(
          `<ellipse cx="${fnum(l1x)}" cy="${fnum(l1y)}" rx="7.5" ry="5.5" fill="${x.rad(l1x, l1y, 7.5, [[0, "#63D5F5", 0.36], [1, "#63D5F5", 0]], true)}"/>`,
        );
        out.push(
          `<circle cx="${fnum(l2x)}" cy="${fnum(l2y)}" r="5.0" fill="${x.rad(l2x, l2y, 5.0, [[0, "#FF9D4D", 0.42], [1, "#FF9D4D", 0]], true)}"/>`,
        );
        // Subtle warm brew-bay spill light
        const [bx, by] = pt(21.2, 13.8, 39.2);
        out.push(
          `<ellipse cx="${fnum(bx)}" cy="${fnum(by)}" rx="9.5" ry="6.5" fill="${x.rad(bx, by, 9.5, [[0, "#FFE4B0", 0.25], [1, "#FFE4B0", 0]], true)}"/>`,
        );
      }

      // Stainless steel service / drip tray at front
      out.push(
        x.box({
          c: 2.0,
          i: 14.8,
          z: 34.5,
          w: 23.6,
          d: 6.0,
          h: 1.25,
          front: "#9CA3B0",
          side: "#B5BCC8",
          top: "#D3D8E0",
          rx: 0.5,
          topExtra:
            `<rect x="2.2" y="1.4" width="19.2" height="3.2" rx="0.4" fill="${x.col("#838B99")}"/>` +
            `<line x1="4.0" y1="2.3" x2="19.6" y2="2.3" stroke="${x.col("#BEC4CE")}" stroke-width="0.55"/>` +
            `<line x1="4.0" y1="3.7" x2="19.6" y2="3.7" stroke="${x.col("#BEC4CE")}" stroke-width="0.55"/>`,
        }),
      );
      // Stacked clean paper cups (left)
      const [cpx, cpy] = pt(6.8, 17.6, 35.75);
      out.push(x.taperCyl(cpx, cpy, 2.2, 2.95, 0.55, 7.2, "#DBD6CD", "#F2EFE8", "#FFFFFF", "#FFFDF9", { rimOp: 0.65 }));
      out.push(`<ellipse cx="${fnum(cpx)}" cy="${fnum(cpy - 5.4)}" rx="2.8" ry="1.48" fill="none" stroke="${x.col("#C7C1B6")}" stroke-width="0.55"/>`);
      out.push(`<ellipse cx="${fnum(cpx)}" cy="${fnum(cpy - 3.7)}" rx="2.65" ry="1.4" fill="none" stroke="${x.col("#C7C1B6")}" stroke-width="0.55"/>`);
      out.push(`<ellipse cx="${fnum(cpx)}" cy="${fnum(cpy - 7.2)}" rx="2.25" ry="1.15" fill="${x.col("#E4DFD6")}"/>`);
      // Ready latte cup & iced cup on tray
      const [rcx, rcy] = pt(14.2, 17.8, 35.75);
      out.push(x.taperCyl(rcx, rcy, 1.8, 2.3, 0.55, 3.8, "#DFDBD3", "#F6F3ED", "#FFFFFF", "#C9986E", { rimOp: 0.5 }));
      const [icx, icy] = pt(20.6, 17.8, 35.75);
      out.push(x.taperCyl(icx, icy, 1.65, 2.15, 0.55, 5.2, "#D2DFE6", "#EAF1F5", "#FFFFFF", "#8C684D", { opacity: 0.85, rimOp: 0.55 }));
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 2. 现代互联网公司零食饮料架（浅橡木+深灰钢架，气泡水、茶饮、咖啡罐、桶面、坚果盒、零食袋）
  "snack-shelf": {
    vb: "-14 -72 94 105",
    w: 188,
    h: 210,
    draw(x) {
      const out = [];
      // Matte-charcoal slim steel back corner uprights
      out.push(x.box({ c: 0, i: 0, z: 0, w: 1.7, d: 1.7, h: 55.5, front: "#3A3F4B", side: "#4F5666", top: "#6A7284", rx: 0.35 }));
      out.push(x.box({ c: 62.3, i: 0, z: 0, w: 1.7, d: 1.7, h: 55.5, front: "#3A3F4B", side: "#4F5666", top: "#6A7284", rx: 0.35 }));
      // Subtle steel back cross-rails & side braces
      for (const rz of [14, 34, 51.5]) {
        out.push(x.box({ c: 1.7, i: 0.25, z: rz, w: 60.6, d: 1.0, h: 1.5, front: "#484F5E", side: "#5B6375", top: "#727A8E", rx: 0.25, noEdge: true }));
        out.push(x.box({ c: 0.25, i: 1.7, z: rz, w: 1.0, d: 14.6, h: 1.4, front: "#484F5E", side: "#5B6375", top: "#727A8E", rx: 0.25, noEdge: true }));
        out.push(x.box({ c: 62.75, i: 1.7, z: rz, w: 1.0, d: 14.6, h: 1.4, front: "#484F5E", side: "#5B6375", top: "#727A8E", rx: 0.25, noEdge: true }));
      }

      const drawShelf = (sz) => {
        out.push(
          x.box({
            c: 0,
            i: 0,
            z: sz,
            w: 64,
            d: 18,
            h: 2.0,
            front: "#C49E70",
            side: "#D7B489",
            top: "#EED6B5",
            rx: 0.65,
            edgeOp: 0.5,
            frontExtra: `<rect x="2" y="-1.0" width="60" height="0.5" rx="0.2" fill="${x.col("#A9845B")}" opacity=".5"/>`,
          }),
        );
      };

      // --- Bottom shelf: modern drip-coffee box, mixed-nuts box & puffed snack bags ---
      drawShelf(7.5);
      // Slate-blue & cream modern drip-coffee / cookie box (replaces crimson-gold gift box)
      out.push(
        x.box({
          c: 4.5,
          i: 5.5,
          z: 9.5,
          w: 15.5,
          d: 10.5,
          h: 11.8,
          front: "#46688A",
          side: "#5D82A8",
          top: "#86A8C9",
          rx: 0.8,
          frontExtra:
            `<rect x="0" y="-8.4" width="15.5" height="4.0" fill="${x.col("#F3EFE8")}"/>` +
            `<rect x="2.4" y="-7.2" width="6.2" height="1.6" rx="0.4" fill="${x.col("#46688A")}" opacity=".8"/>` +
            `<circle cx="11.6" cy="-6.4" r="1.15" fill="${x.col("#E3A84B")}"/>`,
          topExtra: `<rect x="0" y="3.8" width="15.5" height="2.4" fill="${x.col("#F3EFE8")}" opacity=".82"/>`,
        }),
      );
      // Sage-green & warm-white mixed-nuts box
      out.push(
        x.box({
          c: 23.2,
          i: 5.8,
          z: 9.5,
          w: 14.5,
          d: 10.2,
          h: 10.4,
          front: "#5C8A78",
          side: "#74A490",
          top: "#9BC4B2",
          rx: 0.8,
          frontExtra:
            `<rect x="2.8" y="-7.8" width="8.9" height="4.8" rx="0.7" fill="${x.col("#F5F0E4")}"/>` +
            `<circle cx="5.7" cy="-5.4" r="1.1" fill="${x.col("#D49E5A")}"/>` +
            `<circle cx="8.6" cy="-5.4" r="1.1" fill="${x.col("#9C6B43")}"/>`,
        }),
      );
      // Two plump puffed snack bags (golden chips & coral crackers)
      const drawSnackBag = (c, iPos, zBase, wBag, hBag, mainCol, hiCol, bandCol) => {
        const [bx, by] = pt(c, iPos, zBase);
        const topW = wBag * 0.9;
        const g = x.lin(bx - wBag / 2, 0, bx + wBag / 2, 0, [
          [0, mixHex(mainCol, "#2A2B36", 0.14)],
          [0.45, mainCol],
          [1, hiCol],
        ]);
        out.push(x.shadow(bx, by + 0.4, wBag * 0.56, 1.8, 0.14));
        out.push(
          `<path d="M${fnum(bx - wBag / 2)} ${fnum(by - 0.8)}Q${fnum(bx - wBag * 0.6)} ${fnum(by - hBag * 0.5)} ${fnum(bx - topW / 2)} ${fnum(by - hBag)}L${fnum(bx + topW / 2)} ${fnum(by - hBag)}Q${fnum(bx + wBag * 0.6)} ${fnum(by - hBag * 0.5)} ${fnum(bx + wBag / 2)} ${fnum(by - 0.8)}Q${fnum(bx)} ${fnum(by + 0.9)} ${fnum(bx - wBag / 2)} ${fnum(by - 0.8)}Z" fill="${g}"/>`,
        );
        out.push(
          `<rect x="${fnum(bx - topW / 2)}" y="${fnum(by - hBag - 1.5)}" width="${fnum(topW)}" height="1.9" rx="0.4" fill="${x.col(bandCol)}"/>`,
        );
        out.push(
          `<ellipse cx="${fnum(bx)}" cy="${fnum(by - hBag * 0.52)}" rx="${fnum(wBag * 0.34)}" ry="${fnum(hBag * 0.2)}" fill="${x.col("#FFF9EF")}" opacity=".88"/>`,
        );
        out.push(
          `<line x1="${fnum(bx - wBag * 0.28)}" y1="${fnum(by - hBag * 0.85)}" x2="${fnum(bx - wBag * 0.28)}" y2="${fnum(by - hBag * 0.18)}" stroke="${x.col("#FFFFFF")}" stroke-opacity=".35" stroke-width="0.9" stroke-linecap="round"/>`,
        );
      };
      drawSnackBag(44.2, 9.2, 9.5, 8.6, 12.8, "#E8B74B", "#F6D072", "#C99220");
      drawSnackBag(52.4, 11.4, 9.5, 8.2, 11.6, "#E37967", "#F29685", "#BD5342");

      // --- Middle shelf: sparkling waters, teas & seltzers ---
      drawShelf(27.5);
      const bottles = [
        [6.8, "#4A8FE0", "#9BC6F7"],
        [13.2, "#4A8FE0", "#9BC6F7"],
        [20.2, "#5DA886", "#A7D9C0"],
        [26.6, "#5DA886", "#A7D9C0"],
        [33.8, "#E3A74C", "#F6D490"],
        [40.2, "#E3A74C", "#F6D490"],
        [47.5, "#DB7164", "#F2A89F"],
        [54.0, "#6D8FB5", "#B0C7DF"],
      ];
      for (const [bc, col, label] of bottles) {
        const [bx, by] = pt(bc, 10.6, 29.5);
        out.push(x.shadow(bx, by + 0.3, 2.5, 1.3, 0.14));
        out.push(
          x.cyl(bx, by, 2.2, 1.25, 8.2, mixHex(col, "#22242B", 0.16), col, mixHex(col, "#FFFFFF", 0.2), col, {
            rimOp: 0.4,
          }),
        );
        out.push(
          `<rect x="${fnum(bx - 2.2)}" y="${fnum(by - 5.4)}" width="4.4" height="2.6" fill="${x.col(label)}" opacity=".9"/>`,
        );
        out.push(x.taperCyl(bx, by - 8.2, 2.2, 1.0, 0.52, 2.3, mixHex(col, "#22242B", 0.14), col, "#FFFFFF", "#F4F4EE"));
        out.push(x.cyl(bx, by - 10.5, 1.05, 0.56, 1.5, "#DDDAD4", "#F4F2EE", "#FFFFFF", "#FFFFFF"));
      }

      // --- Top shelf: instant noodle buckets & modern coffee/milk cans ---
      drawShelf(46.5);
      const noodles = [
        [9.0, "#D95749", "#F2EFE8", "#FFF3EB"],
        [19.8, "#E6AA3C", "#F2EFE8", "#FFF8EA"],
        [30.6, "#5C996E", "#F2EFE8", "#ECF6EF"],
      ];
      for (const [nc, body, lid, band] of noodles) {
        const [nx, ny] = pt(nc, 10.4, 48.5);
        out.push(x.shadow(nx, ny + 0.4, 4.4, 2.2, 0.15));
        out.push(
          x.taperCyl(
            nx,
            ny,
            3.3,
            4.35,
            0.52,
            8.8,
            mixHex(body, "#24242A", 0.16),
            body,
            mixHex(body, "#FFFFFF", 0.18),
            lid,
            { rimOp: 0.58 },
          ),
        );
        // Clean modern mid stripe
        out.push(
          `<path d="M${fnum(nx - 3.8)} ${fnum(ny - 5.4)}Q${fnum(nx)} ${fnum(ny - 4.4)} ${fnum(nx + 3.8)} ${fnum(ny - 5.4)}L${fnum(nx + 3.6)} ${fnum(ny - 3.1)}Q${fnum(nx)} ${fnum(ny - 2.1)} ${fnum(nx - 3.6)} ${fnum(ny - 3.1)}Z" fill="${x.col(band)}" opacity=".92"/>`,
        );
        out.push(
          `<ellipse cx="${fnum(nx)}" cy="${fnum(ny - 8.8)}" rx="3.2" ry="1.5" fill="none" stroke="${x.col(body)}" stroke-opacity=".45" stroke-width="0.65"/>`,
        );
      }
      // 3 Modern RTD cans (cold-brew charcoal, oat-milk cream, berry-coral milk)
      const cans = [
        [42.2, "#393E4A", "#525868", "#F4EFE6", "#D9A964"],
        [48.8, "#DDD6C8", "#EFEAE0", "#FFFFFF", "#6A829C"],
        [55.4, "#D65A50", "#E87166", "#FFF3EB", "#F2EFE8"],
      ];
      for (const [mc, left, mid, band, accent] of cans) {
        const [mx, my] = pt(mc, 11.2, 48.5);
        out.push(x.shadow(mx, my + 0.35, 2.7, 1.4, 0.15));
        out.push(x.cyl(mx, my, 2.35, 1.35, 7.6, left, mid, mixHex(mid, "#FFFFFF", 0.2), "#D5DAE2", { rimOp: 0.5 }));
        out.push(
          `<rect x="${fnum(mx - 2.35)}" y="${fnum(my - 4.8)}" width="4.7" height="2.6" fill="${x.col(band)}" opacity=".9"/>`,
        );
        out.push(`<circle cx="${fnum(mx)}" cy="${fnum(my - 3.5)}" r="0.85" fill="${x.col(accent)}"/>`);
        out.push(`<ellipse cx="${fnum(mx)}" cy="${fnum(my - 7.6)}" rx="1.85" ry="0.95" fill="${x.col("#ECEFF4")}"/>`);
      }

      // Front slender matte-charcoal steel corner uprights
      out.push(x.box({ c: 0, i: 16.4, z: 0, w: 1.5, d: 1.5, h: 55.5, front: "#3A3F4B", side: "#4F5666", top: "#6A7284", rx: 0.3 }));
      out.push(x.box({ c: 62.5, i: 16.4, z: 0, w: 1.5, d: 1.5, h: 55.5, front: "#3A3F4B", side: "#4F5666", top: "#6A7284", rx: 0.3 }));
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 3. 现代高脚咖啡吧台（手冲壶、冰美式杯、吸管奶茶杯、迷你绿植与杯垫）
  "bar-table": {
    vb: "-35 -74 70 96",
    w: 140,
    h: 192,
    draw(x) {
      const out = [];
      out.push(x.shadow(0, 1.4, 15.5, 8.2, 0.16));
      // Weighted matte-charcoal pedestal base & slender stem
      out.push(x.cyl(0, 0, 12.2, 6.7, 2.0, "#313540", "#454A59", "#5C6273", "#6A7082", { rimOp: 0.35 }));
      out.push(x.cyl(0, -2.0, 5.0, 2.7, 1.2, "#383C4A", "#4F5566", "#6B7284", "#7D8496"));
      out.push(x.cyl(0, -3.2, 1.75, 1.0, 39.2, "#363A48", "#4E5365", "#72788A", "#7D8086"));
      out.push(
        `<line x1="-0.7" y1="-40.5" x2="-0.7" y2="-4.5" stroke="${x.col("#FFFFFF")}" stroke-opacity=".2" stroke-width="0.65" stroke-linecap="round"/>`,
      );
      // Warm light-oak circular tabletop
      out.push(x.cyl(0, -42.4, 24.0, 13.0, 3.0, "#B48C60", "#CBA375", "#E0C49B", "#F0D8B4", { rimOp: 0.6 }));
      out.push(
        `<ellipse cx="0" cy="-45.4" rx="20.6" ry="10.4" fill="none" stroke="${x.col("#CFA97C")}" stroke-opacity=".38" stroke-width="0.7"/>`,
      );
      out.push(`<ellipse cx="-2" cy="-46.2" rx="14.5" ry="6.6" fill="${x.col("#F8E9D0")}" opacity=".28"/>`);

      // Matte-charcoal gooseneck pour-over kettle (back-left)
      out.push(x.shadow(-10.2, -46.4, 6.0, 3.1, 0.16));
      out.push(
        `<path d="M-5.6 -48.2C-2.2 -48.2 -2.4 -54.0 0.4 -55.4" fill="none" stroke="${x.col("#3E4350")}" stroke-width="1.65" stroke-linecap="round"/>`,
      );
      out.push(
        `<path d="M-14.8 -53.4q-3.7 0 -3.7 3.1t3.7 3.1" fill="none" stroke="${x.col("#313540")}" stroke-width="1.7" stroke-linecap="round"/>`,
      );
      out.push(
        x.taperCyl(-10.2, -46.6, 5.1, 4.0, 0.54, 7.6, "#323642", "#484E5E", "#656D80", "#555C6E", { rimOp: 0.42 }),
      );
      out.push(`<ellipse cx="-10.2" cy="-54.2" rx="3.2" ry="1.55" fill="${x.col("#2A2E38")}"/>`);
      out.push(`<circle cx="-10.2" cy="-55.8" r="1.35" fill="${x.col("#D4B082")}"/>`);
      out.push(
        `<path d="M0.6 -57.2Q-0.8 -59.8 0.9 -62.4" fill="none" stroke="${x.col("#FFFFFF")}" stroke-opacity=".55" stroke-width="0.9" stroke-linecap="round"/>`,
      );

      // Iced Americano glass on cork coaster (back-right)
      out.push(x.shadow(11.8, -46.4, 4.0, 2.1, 0.15));
      out.push(x.cyl(11.8, -46.6, 3.5, 1.85, 0.7, "#A47B52", "#C4996E", "#DAB388", "#E3C096"));
      out.push(
        x.taperCyl(11.8, -47.3, 2.1, 2.75, 0.54, 6.8, "#D4DFE5", "#EDF3F6", "#FFFFFF", "#F8FBFD", {
          opacity: 0.78,
          rimOp: 0.6,
        }),
      );
      out.push(
        `<path d="M9.6 -52.4L10.0 -47.5A1.95 1.0 0 0 0 13.6 -47.5L14.0 -52.4Z" fill="${x.col("#5E3929")}" opacity=".82"/>`,
      );
      out.push(`<rect x="10.2" y="-53.2" width="1.7" height="1.5" rx="0.3" fill="${x.col("#E9F3F8")}" opacity=".8"/>`);
      out.push(`<rect x="12.0" y="-52.8" width="1.5" height="1.4" rx="0.3" fill="${x.col("#DCEBF2")}" opacity=".75"/>`);

      // Tiny modern succulent pot (front-left)
      out.push(x.shadow(-10.2, -38.8, 3.2, 1.7, 0.14));
      out.push(x.taperCyl(-10.2, -39.0, 2.0, 2.5, 0.54, 3.3, "#DCD8D0", "#F3F0EA", "#FFFFFF", "#7B6652", { rimOp: 0.5 }));
      out.push(`<ellipse cx="-11.6" cy="-42.8" rx="1.6" ry="2.2" transform="rotate(-24 -11.6 -42.8)" fill="${x.col("#63966F")}"/>`);
      out.push(`<ellipse cx="-8.8" cy="-42.8" rx="1.6" ry="2.2" transform="rotate(24 -8.8 -42.8)" fill="${x.col("#4E8062")}"/>`);
      out.push(`<ellipse cx="-10.2" cy="-43.5" rx="1.5" ry="2.4" fill="${x.col("#7CAE82")}"/>`);

      // Takeaway pearl milk tea cup with slanted straw (front-right)
      out.push(x.shadow(5.4, -39.2, 3.8, 2.0, 0.16));
      out.push(
        x.taperCyl(5.4, -39.4, 2.5, 3.25, 0.54, 8.8, "#CCA379", "#E5C39A", "#F4DCBC", "#FFF8EC", { rimOp: 0.55 }),
      );
      out.push(`<circle cx="4.1" cy="-40.7" r="0.72" fill="${x.col("#422820")}"/>`);
      out.push(`<circle cx="5.6" cy="-40.4" r="0.72" fill="${x.col("#422820")}"/>`);
      out.push(`<circle cx="6.8" cy="-40.8" r="0.65" fill="${x.col("#422820")}"/>`);
      out.push(`<ellipse cx="5.4" cy="-46.6" rx="3.05" ry="1.5" fill="${x.col("#FFF7EA")}"/>`);
      out.push(`<ellipse cx="5.4" cy="-48.2" rx="3.25" ry="1.7" fill="${x.col("#F5EFE6")}" opacity=".85"/>`);
      out.push(
        `<line x1="6.0" y1="-48.4" x2="8.8" y2="-58.0" stroke="${x.col("#DE6859")}" stroke-width="1.75" stroke-linecap="round"/>`,
      );
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 4. 现代极简原木茶几（陶瓷托盘、拉花咖啡、冰美式、小碟水果与极简杂志）
  "coffee-table": {
    vb: "-34 -52 68 74",
    w: 136,
    h: 148,
    draw(x) {
      const out = [];
      // Floor shadow aligned to axonometric top
      out.push(
        `<g transform="${topMat(0, 1.5)}"><rect x="-21" y="-12.5" width="42" height="25" rx="9" fill="${x.col("#4E4742")}" opacity=".14"/></g>`,
      );
      // Four tapered light-oak legs
      for (const [lc, li] of [
        [-11.5, -8.0],
        [11.5, -8.0],
        [-11.5, 8.0],
        [11.5, 8.0],
      ]) {
        const [lx, ly] = pt(lc, li, 0);
        out.push(x.taperCyl(lx, ly, 1.45, 2.15, 0.56, 16.5, "#8E6947", "#AE865E", "#C9A176", "#C9A176"));
      }
      // Subtle under-apron support frame
      out.push(
        `<g transform="${topMat(0, -14.2)}"><rect x="-15" y="-8.5" width="30" height="17" rx="5" fill="${x.col("#9B734E")}" opacity=".85"/></g>`,
      );
      // Beveled light-oak rounded tabletop
      out.push(
        `<g transform="${topMat(0, -16.0)}"><rect x="-20" y="-12" width="40" height="24" rx="8.2" fill="${x.col("#B58D60")}"/></g>`,
      );
      out.push(
        `<g transform="${topMat(0, -17.3)}"><rect x="-20" y="-12" width="40" height="24" rx="8.2" fill="${x.col("#CDA575")}"/></g>`,
      );
      out.push(
        `<g transform="${topMat(0, -18.8)}"><rect x="-20" y="-12" width="40" height="24" rx="8.2" fill="${x.col("#F0D9B5")}"/>` +
          `<rect x="-18.6" y="-10.6" width="37.2" height="21.2" rx="7.0" fill="none" stroke="${x.col("#FFF9EE")}" stroke-opacity=".5" stroke-width="0.7"/>` +
          `<line x1="-13" y1="-6.8" x2="10" y2="-6.8" stroke="${x.col("#D8B88A")}" stroke-opacity=".34" stroke-width="0.6"/>` +
          `<line x1="-12" y1="6.8" x2="8" y2="6.8" stroke="${x.col("#D8B88A")}" stroke-opacity=".34" stroke-width="0.6"/>` +
          `</g>`,
      );

      // Minimalist hardcover design magazine (right-front, zero text)
      out.push(
        `<g transform="${topMat(0, -19.2)}">` +
          `<rect x="4.6" y="-6.2" width="11.2" height="14.2" rx="0.8" fill="${x.col("#D9D4CB")}"/>` +
          `</g>`,
      );
      out.push(
        `<g transform="${topMat(0, -20.1)}">` +
          `<rect x="4.6" y="-6.2" width="11.2" height="14.2" rx="0.8" fill="${x.col("#F7F5F0")}"/>` +
          `<rect x="6.0" y="-4.6" width="8.4" height="6.8" rx="0.5" fill="${x.col("#6385A8")}"/>` +
          `<circle cx="10.2" cy="-1.2" r="2.0" fill="${x.col("#E8C46A")}" opacity=".9"/>` +
          `<line x1="6.2" y1="4.0" x2="12.8" y2="4.0" stroke="${x.col("#888E99")}" stroke-width="0.8"/>` +
          `<line x1="6.2" y1="5.8" x2="10.6" y2="5.8" stroke="${x.col("#B8BDC6")}" stroke-width="0.7"/>` +
          `</g>`,
      );

      // Matte light-grey ceramic serving tray (left-center, shifted slightly back to breathe)
      out.push(
        `<g transform="${topMat(0, -19.2)}"><rect x="-15.4" y="-8.2" width="18.2" height="14.2" rx="2.6" fill="${x.col("#B8BDC6")}"/></g>`,
      );
      out.push(
        `<g transform="${topMat(0, -20.0)}"><rect x="-15.4" y="-8.2" width="18.2" height="14.2" rx="2.6" fill="${x.col("#DFE3E8")}"/>` +
          `<rect x="-14.0" y="-6.8" width="15.4" height="11.4" rx="1.8" fill="${x.col("#EAEDF1")}"/>` +
          `</g>`,
      );

      // Hot latte cup on tray (back-left)
      const [lx, ly] = pt(-9.8, -2.5, 20.2);
      out.push(x.shadow(lx, ly + 0.3, 3.6, 1.9, 0.14));
      out.push(`<path d="M${fnum(lx + 2.8)} ${fnum(ly - 3.6)}q2.0 0 2.0 1.4t-2.0 1.4" fill="none" stroke="${x.col("#F5F2EC")}" stroke-width="1.05"/>`);
      out.push(x.taperCyl(lx, ly, 2.3, 3.05, 0.54, 4.4, "#DCD7CE", "#F5F2EC", "#FFFFFF", "#B8845A", { rimOp: 0.65 }));
      // Subtle cream latte art dot
      out.push(`<ellipse cx="${fnum(lx)}" cy="${fnum(ly - 4.4)}" rx="1.35" ry="0.7" fill="${x.col("#FFF7EA")}" opacity=".9"/>`);
      out.push(
        `<path d="M${fnum(lx - 0.8)} ${fnum(ly - 6.6)}Q${fnum(lx - 2.0)} ${fnum(ly - 9.2)} ${fnum(lx - 0.4)} ${fnum(ly - 11.4)}" fill="none" stroke="${x.col("#FFFFFF")}" stroke-opacity=".55" stroke-width="0.85" stroke-linecap="round"/>`,
      );

      // Iced Americano glass on tray (front-right of tray)
      const [ax, ay] = pt(-2.2, 0.5, 20.2);
      out.push(x.shadow(ax, ay + 0.3, 2.9, 1.5, 0.14));
      out.push(
        x.taperCyl(ax, ay, 1.95, 2.45, 0.54, 6.2, "#D5E0E6", "#ECF2F5", "#FFFFFF", "#F8FBFD", {
          opacity: 0.82,
          rimOp: 0.65,
        }),
      );
      out.push(
        `<path d="M${fnum(ax - 2.1)} ${fnum(ay - 4.6)}L${fnum(ax - 1.85)} ${fnum(ay - 0.4)}A1.85 0.95 0 0 0 ${fnum(ax + 1.85)} ${fnum(ay - 0.4)}L${fnum(ax + 2.1)} ${fnum(ay - 4.6)}Z" fill="${x.col("#633A28")}" opacity=".84"/>`,
      );
      out.push(`<rect x="${fnum(ax - 1.4)}" y="${fnum(ay - 5.2)}" width="1.5" height="1.3" rx="0.25" fill="${x.col("#EBF5FA")}" opacity=".82"/>`);
      out.push(`<rect x="${fnum(ax + 0.2)}" y="${fnum(ay - 4.9)}" width="1.3" height="1.2" rx="0.25" fill="${x.col("#DFECF2")}" opacity=".76"/>`);

      // Small plate with two tangerines / pastries tucked at front-left edge (clear gap from tray)
      const [ox, oy] = pt(-4.2, 7.6, 19.0);
      out.push(x.shadow(ox, oy + 0.25, 4.4, 2.3, 0.14));
      out.push(`<ellipse cx="${fnum(ox)}" cy="${fnum(oy)}" rx="4.2" ry="2.2" fill="${x.col("#E2DDD4")}"/>`);
      out.push(`<ellipse cx="${fnum(ox)}" cy="${fnum(oy - 0.35)}" rx="3.4" ry="1.65" fill="${x.col("#FBF9F5")}"/>`);
      out.push(`<circle cx="${fnum(ox - 1.2)}" cy="${fnum(oy - 1.3)}" r="1.7" fill="${x.col("#EB8E3E")}"/>`);
      out.push(`<circle cx="${fnum(ox + 1.4)}" cy="${fnum(oy - 0.9)}" r="1.55" fill="${x.col("#F2A556")}"/>`);
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 5. 现代快递包裹堆 + 黄/蓝外卖袋（调和浅橡木与微水泥色温）
  parcels: {
    vb: "-18 -36 66 69",
    w: 132,
    h: 138,
    draw(x) {
      const out = [];
      out.push(
        `<g transform="${topMat(0.8, 1.0)}"><rect x="0" y="0" width="28" height="22" rx="1.4" fill="${x.col("#4E4742")}" opacity=".15"/></g>`,
      );
      out.push(
        `<g transform="${topMat(29.0, 9.8)}"><rect x="0" y="0" width="11.2" height="9.2" rx="1.2" fill="${x.col("#4E4742")}" opacity=".14"/></g>`,
      );
      // Large kraft cardboard parcel box (slightly calmer modern beige-kraft)
      out.push(
        x.box({
          c: 0,
          i: 0,
          z: 0,
          w: 27.5,
          d: 21.5,
          h: 14.5,
          front: "#B38C5E",
          side: "#C9A374",
          top: "#DFBF94",
          rx: 0.9,
          frontExtra:
            `<rect x="12.0" y="-14.5" width="3.5" height="14.5" fill="${x.col("#F5F2EB")}" opacity=".48"/>` +
            `<rect x="3.2" y="-10.2" width="7.8" height="4.4" rx="0.5" fill="${x.col("#FFFFFF")}" opacity=".92"/>` +
            `<line x1="4.2" y1="-8.8" x2="9.8" y2="-8.8" stroke="${x.col("#888E99")}" stroke-width="0.6"/>` +
            `<line x1="4.2" y1="-7.3" x2="8.2" y2="-7.3" stroke="${x.col("#A6ACB6")}" stroke-width="0.55"/>`,
          sideExtra:
            `<rect x="9.2" y="-14.5" width="3.0" height="14.5" fill="${x.col("#F5F2EB")}" opacity=".42"/>` +
            `<rect x="2.6" y="-9.6" width="5.4" height="3.6" rx="0.4" fill="${x.col("#FFFFFF")}" opacity=".86"/>`,
          topExtra:
            `<rect x="12.0" y="0" width="3.5" height="21.5" fill="${x.col("#F5F2EB")}" opacity=".52"/>` +
            `<line x1="2.4" y1="3.4" x2="25.0" y2="3.4" stroke="${x.col("#B28C63")}" stroke-opacity=".5" stroke-width="0.8"/>`,
        }),
      );
      // Small stacked kraft parcel on top-left
      out.push(
        x.box({
          c: 1.2,
          i: 2.2,
          z: 14.5,
          w: 14.6,
          d: 12.2,
          h: 9.8,
          front: "#BC9566",
          side: "#D1AC7D",
          top: "#E4C79E",
          rx: 0.8,
          frontExtra:
            `<rect x="6.2" y="-9.8" width="2.2" height="9.8" fill="${x.col("#F5F2EB")}" opacity=".48"/>` +
            `<rect x="1.8" y="-6.8" width="4.2" height="2.8" rx="0.4" fill="${x.col("#FFFFFF")}" opacity=".9"/>` +
            `<path d="M10.4 -3.2L11.4 -5.0L12.4 -3.2M11.4 -5.0L11.4 -1.8" fill="none" stroke="${x.col("#C95C4B")}" stroke-width="0.65" stroke-linecap="round"/>`,
          topExtra: `<rect x="6.2" y="0" width="2.2" height="12.2" fill="${x.col("#F5F2EB")}" opacity=".5"/>`,
        }),
      );
      // Bright yellow insulated takeaway bag (back handle behind bag top)
      const [ybh1x, ybh1y] = pt(20.6, 5.2, 27.2);
      const [ybh2x, ybh2y] = pt(25.6, 5.2, 27.2);
      const [yh1x, yh1y] = pt(20.6, 9.2, 27.4);
      const [yh2x, yh2y] = pt(25.6, 9.2, 27.4);
      out.push(
        `<path d="M${fnum(ybh1x)} ${fnum(ybh1y)}Q${fnum((ybh1x + ybh2x) / 2)} ${fnum(ybh1y - 7.0)} ${fnum(ybh2x)} ${fnum(ybh2y)}" fill="none" stroke="${x.col("#BF8A1A")}" stroke-width="1.5" stroke-linecap="round"/>`,
      );
      out.push(
        x.box({
          c: 17.2,
          i: 4.0,
          z: 14.5,
          w: 10.6,
          d: 8.4,
          h: 13.1,
          front: "#E8B32E",
          side: "#F6CB50",
          top: "#FCE286",
          rx: 0.9,
          frontExtra:
            `<rect x="0" y="-13.1" width="10.6" height="2.4" rx="0.4" fill="${x.col("#D69E1C")}" opacity=".36"/>` +
            `<line x1="0.8" y1="-10.7" x2="9.8" y2="-10.7" stroke="${x.col("#CC9418")}" stroke-opacity=".48" stroke-width="0.55"/>` +
            `<rect x="2.0" y="-9.2" width="6.6" height="4.0" rx="0.5" fill="${x.col("#FFFFFF")}" opacity=".92"/>` +
            `<line x1="3.0" y1="-7.8" x2="7.6" y2="-7.8" stroke="${x.col("#9095A0")}" stroke-width="0.55"/>` +
            `<line x1="3.0" y1="-6.4" x2="6.4" y2="-6.4" stroke="${x.col("#AEB3BC")}" stroke-width="0.5"/>`,
        }),
      );
      out.push(
        `<path d="M${fnum(yh1x)} ${fnum(yh1y)}Q${fnum((yh1x + yh2x) / 2)} ${fnum(yh1y - 6.6)} ${fnum(yh2x)} ${fnum(yh2y)}" fill="none" stroke="${x.col("#D8A124")}" stroke-width="1.6" stroke-linecap="round"/>`,
      );

      // Bright blue takeaway bag standing on floor at right
      const [bbh1x, bbh1y] = pt(31.8, 10.4, 13.6);
      const [bbh2x, bbh2y] = pt(36.8, 10.4, 13.6);
      const [bh1x, bh1y] = pt(31.8, 14.4, 13.7);
      const [bh2x, bh2y] = pt(36.8, 14.4, 13.7);
      out.push(
        `<path d="M${fnum(bbh1x)} ${fnum(bbh1y)}Q${fnum((bbh1x + bbh2x) / 2)} ${fnum(bbh1y - 6.8)} ${fnum(bbh2x)} ${fnum(bbh2y)}" fill="none" stroke="${x.col("#215BB0")}" stroke-width="1.45" stroke-linecap="round"/>`,
      );
      out.push(
        x.box({
          c: 28.6,
          i: 9.2,
          z: 0,
          w: 10.6,
          d: 8.6,
          h: 13.8,
          front: "#367FE0",
          side: "#569DF5",
          top: "#8AC0FF",
          rx: 1.0,
          frontExtra:
            `<rect x="1.8" y="-9.2" width="6.8" height="3.8" rx="0.5" fill="${x.col("#FFFFFF")}" opacity=".92"/>` +
            `<line x1="2.8" y1="-7.9" x2="7.6" y2="-7.9" stroke="${x.col("#8890A0")}" stroke-width="0.55"/>` +
            `<line x1="2.8" y1="-6.6" x2="6.2" y2="-6.6" stroke="${x.col("#ACB3C0")}" stroke-width="0.5"/>` +
            `<line x1="8.8" y1="-12.5" x2="8.8" y2="-1.2" stroke="${x.col("#2562BA")}" stroke-opacity=".28" stroke-width="0.6"/>`,
        }),
      );
      out.push(
        `<path d="M${fnum(bh1x)} ${fnum(bh1y)}Q${fnum((bh1x + bh2x) / 2)} ${fnum(bh1y - 6.2)} ${fnum(bh2x)} ${fnum(bh2y)}" fill="none" stroke="${x.col("#63A6FF")}" stroke-width="1.5" stroke-linecap="round"/>`,
      );
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 6. 现代折叠平衡车 + 通勤头盔（冷灰阳极氧化配色融合现代空间）
  skateboard: {
    vb: "-10 -13 53 33",
    w: 106,
    h: 66,
    draw(x) {
      const out = [];
      out.push(x.shadow(9.5, 11.2, 16.5, 4.6, 0.2));
      out.push(x.shadow(32.8, 11.4, 8.2, 3.0, 0.18));

      const drawWheel = (cx, cy) =>
        `<ellipse cx="${fnum(cx - 1.6)}" cy="${fnum(cy - 0.6)}" rx="4.6" ry="6.2" fill="${x.col("#20232B")}"/>` +
        `<ellipse cx="${fnum(cx)}" cy="${fnum(cy)}" rx="4.8" ry="6.5" fill="${x.col("#2F3440")}"/>` +
        `<ellipse cx="${fnum(cx + 0.2)}" cy="${fnum(cy)}" rx="2.5" ry="3.6" fill="${x.col("#838B9C")}"/>` +
        `<ellipse cx="${fnum(cx + 0.3)}" cy="${fnum(cy)}" rx="1.2" ry="1.8" fill="${x.col("#424857")}"/>`;

      out.push(drawWheel(-1.6, 7.6));

      out.push(
        x.box({
          c: 2.2,
          i: 4.5,
          z: 2.4,
          w: 15.8,
          d: 9.0,
          h: 2.9,
          front: "#3B414E",
          side: "#505868",
          top: "#6D7587",
          rx: 1.0,
          frontExtra:
            `<rect x="3.2" y="-1.95" width="9.4" height="1.0" rx="0.45" fill="${x.col("#5FD4F2", x.dark)}"/>` +
            `<circle cx="1.8" cy="-1.45" r="0.45" fill="${x.col("#7CE89A", x.dark)}"/>`,
          topExtra:
            `<rect x="1.8" y="1.4" width="5.2" height="6.2" rx="0.9" fill="${x.col("#474E5E")}"/>` +
            `<rect x="8.8" y="1.4" width="5.2" height="6.2" rx="0.9" fill="${x.col("#474E5E")}"/>` +
            `<line x1="2.8" y1="3.1" x2="6.0" y2="3.1" stroke="${x.col("#666E80")}" stroke-width="0.6"/>` +
            `<line x1="9.8" y1="3.1" x2="13.0" y2="3.1" stroke="${x.col("#666E80")}" stroke-width="0.6"/>`,
        }),
      );

      out.push(drawWheel(18.6, 11.4));

      // Sleek folded anodized-silver telescopic rod & matte-black grip
      out.push(
        `<path d="M9.6 5.2L12.6 -7.2L16.4 -6.4" fill="none" stroke="${x.col("#C7CFDC")}" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
      out.push(`<circle cx="9.6" cy="5.0" r="1.4" fill="${x.col("#444A58")}"/>`);
      out.push(
        `<line x1="14.6" y1="-6.8" x2="19.6" y2="-5.8" stroke="${x.col("#323642")}" stroke-width="2.9" stroke-linecap="round"/>`,
      );

      // Modern butter-yellow commuter helmet with smoked visor
      const hGrad = x.lin(25.6, -2.2, 39.8, 10.8, [
        [0, "#FFDC75"],
        [0.55, "#F0C148"],
        [1, "#CE9A22"],
      ]);
      out.push(
        `<path d="M25.6 8.6Q25.6 -2.6 32.8 -2.6Q39.8 -2.6 39.8 8.6Q38.6 11.4 32.8 11.6Q26.8 11.4 25.6 8.6Z" fill="${hGrad}"/>`,
      );
      out.push(
        `<path d="M31.5 -2.5Q33.6 -2.4 35.2 -1.3L33.8 1.6Q32.4 1.0 31.0 1.2Z" fill="${x.col("#FFF8E8")}" opacity=".75"/>`,
      );
      out.push(
        `<path d="M25.8 8.4Q32.8 11.0 39.6 8.4L39.0 10.6Q32.8 12.6 26.4 10.6Z" fill="${x.col("#2E3340")}"/>`,
      );
      out.push(
        `<path d="M28.8 4.0Q34.2 2.0 39.4 5.0Q39.2 8.6 34.2 9.1Q29.2 8.6 28.8 4.0Z" fill="${x.col("#2B3547")}" opacity=".88"/>`,
      );
      out.push(
        `<path d="M30.6 5.2Q34.0 3.9 37.6 5.4" fill="none" stroke="${x.col("#A7C4EA")}" stroke-opacity=".5" stroke-width="0.95" stroke-linecap="round"/>`,
      );
      out.push(
        `<path d="M28.4 0.6Q31.0 -1.2 34.2 -0.6" fill="none" stroke="${x.col("#FFFFFF")}" stroke-opacity=".62" stroke-width="1.25" stroke-linecap="round"/>`,
      );
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 7. 现代简约研发协作答疑台（浅橡木竖格栅+哑光白立面、双屏显示器、笔记本、便签、马克杯、绿植）
  "help-desk": {
    vb: "-21 -70 149 122",
    w: 298,
    h: 244,
    draw(x) {
      const out = [];
      // Generate clean vertical light-oak acoustic slats along left-center front panel
      const slats = [];
      for (let sx = 8.0; sx <= 68.0; sx += 5.4) {
        slats.push(
          `<rect x="${fnum(sx)}" y="-32.5" width="3.0" height="25.8" rx="0.5" fill="${x.col("#D8B98E")}"/>`,
        );
        slats.push(
          `<line x1="${fnum(sx + 0.6)}" y1="-32.2" x2="${fnum(sx + 0.6)}" y2="-7.0" stroke="${x.col("#F0D7B2")}" stroke-opacity=".4" stroke-width="0.55"/>`,
        );
      }

      // Main desk body (exact 104x30x38 envelope -> zero occlusion of 5 help.spots)
      out.push(
        x.box({
          c: 0,
          i: 0,
          z: 0,
          w: 104,
          d: 30,
          h: 38,
          front: "#ECE8E1",
          side: "#F5F2EC",
          top: "#FAF8F4",
          rx: 1.4,
          edgeOp: 0.42,
          frontExtra:
            // Recessed dark-slate plinth kick-plate
            `<rect x="0" y="-3.0" width="104" height="3.0" rx="0.4" fill="${x.col("#3D4352")}"/>` +
            // Subtle reveal shadow under countertop
            `<rect x="0" y="-36.2" width="104" height="1.2" fill="${x.col("#C7BFB3")}" opacity=".55"/>` +
            // Minimalist oak acoustic slat panel
            `<rect x="5.5" y="-33.2" width="66.5" height="27.2" rx="1.0" fill="${x.col("#C09B6E")}" opacity=".35"/>` +
            slats.join("") +
            // Clean mist-blue / slate-teal reception accent block (no traditional pattern, no text)
            `<rect x="76.5" y="-33.2" width="21.5" height="27.2" rx="1.6" fill="${x.col("#5B7C99")}"/>` +
            `<circle cx="87.25" cy="-23.6" r="4.4" fill="${x.col("#F5F2EC")}" opacity=".92"/>` +
            `<circle cx="87.25" cy="-23.6" r="1.9" fill="${x.col("#5B7C99")}"/>` +
            `<rect x="81.5" y="-15.4" width="11.5" height="1.8" rx="0.9" fill="${x.col("#F5F2EC")}" opacity=".85"/>` +
            `<rect x="83.5" y="-11.8" width="7.5" height="1.4" rx="0.7" fill="${x.col("#C9D9E6")}" opacity=".8"/>`,
          sideExtra:
            `<rect x="0" y="-3.0" width="30" height="3.0" rx="0.4" fill="${x.col("#4A5161")}"/>` +
            `<rect x="0" y="-36.2" width="30" height="1.2" fill="${x.col("#D2CAC0")}" opacity=".45"/>`,
        }),
      );

      // Overhanging light-oak countertop slab (exact 108x34x2.4 envelope)
      out.push(
        x.box({
          c: -2,
          i: -2,
          z: 38,
          w: 108,
          d: 34,
          h: 2.4,
          front: "#C7A374",
          side: "#DAB98B",
          top: "#EFE0C4",
          rx: 1.2,
          edgeOp: 0.78,
        }),
      );

      // Subtle cool/warm desktop ambient reflection in dark mode
      if (x.dark) {
        const [rx, ry] = pt(36, 14, 40.4);
        out.push(
          `<ellipse cx="${fnum(rx)}" cy="${fnum(ry)}" rx="34" ry="10" fill="${x.rad(rx, ry, 34, [[0, "#A9C8F5", 0.2], [1, "#A9C8F5", 0]], true)}"/>`,
        );
      }

      // Dual monitor stands & necks (back-facing viewer)
      out.push(x.box({ c: 10.5, i: 12.0, z: 40.4, w: 10, d: 5.5, h: 0.6, front: "#9BA2AE", side: "#B2B8C4", top: "#CED3DC", rx: 0.25 }));
      out.push(x.box({ c: 14.2, i: 13.8, z: 41.0, w: 2.6, d: 1.3, h: 3.4, front: "#8F96A4", side: "#A7AEB9", top: "#C4CAD4", rx: 0.3 }));
      out.push(x.box({ c: 34.5, i: 12.2, z: 40.4, w: 8.5, d: 5.0, h: 0.6, front: "#9BA2AE", side: "#B2B8C4", top: "#CED3DC", rx: 0.25 }));
      out.push(x.box({ c: 37.6, i: 13.8, z: 41.0, w: 2.4, d: 1.3, h: 3.2, front: "#8F96A4", side: "#A7AEB9", top: "#C4CAD4", rx: 0.3 }));

      // Primary wide monitor (left)
      out.push(
        x.box({
          c: 2.2,
          i: 14.0,
          z: 42.8,
          w: 25.4,
          d: 1.85,
          h: 15.8,
          front: "#484F61",
          side: "#5D657A",
          top: "#8D93A0",
          rx: 0.9,
          frontExtra:
            `<circle cx="12.7" cy="-8.2" r="1.45" fill="${x.col("#6B748A")}"/>` +
            `<rect x="7.4" y="-3.2" width="10.6" height="1.15" rx="0.45" fill="${x.col("#383E4F")}"/>`,
        }),
      );
      // Secondary monitor (right)
      out.push(
        x.box({
          c: 29.8,
          i: 14.0,
          z: 42.8,
          w: 18.8,
          d: 1.85,
          h: 14.8,
          front: "#484F61",
          side: "#5D657A",
          top: "#8D93A0",
          rx: 0.9,
          frontExtra:
            `<circle cx="9.4" cy="-7.6" r="1.3" fill="${x.col("#6B748A")}"/>` +
            `<rect x="5.2" y="-3.0" width="8.4" height="1.1" rx="0.4" fill="${x.col("#383E4F")}"/>`,
        }),
      );
      // Monitor back green power LEDs (glow-whitelisted)
      const [dl1x, dl1y] = pt(24.8, 16.0, 44.8);
      const [dl2x, dl2y] = pt(45.8, 16.0, 44.8);
      if (x.dark) {
        out.push(
          `<circle cx="${fnum(dl1x)}" cy="${fnum(dl1y)}" r="4.5" fill="${x.rad(dl1x, dl1y, 4.5, [[0, "#7CE89A", 0.48], [1, "#7CE89A", 0]], true)}"/>`,
        );
        out.push(
          `<circle cx="${fnum(dl2x)}" cy="${fnum(dl2y)}" r="4.5" fill="${x.rad(dl2x, dl2y, 4.5, [[0, "#7CE89A", 0.48], [1, "#7CE89A", 0]], true)}"/>`,
        );
      }
      out.push(`<circle cx="${fnum(dl1x)}" cy="${fnum(dl1y)}" r="1.15" fill="${x.col("#7CE89A", true)}"/>`);
      out.push(`<circle cx="${fnum(dl2x)}" cy="${fnum(dl2y)}" r="1.15" fill="${x.col("#7CE89A", true)}"/>`);

      // Sleek open silver laptop (center-right, crisper slate-silver lid contrast)
      out.push(x.box({ c: 53.0, i: 8.8, z: 40.4, w: 14.2, d: 8.8, h: 0.65, front: "#949CA9", side: "#AEB6C4", top: "#CED4DE", rx: 0.3 }));
      out.push(
        x.box({
          c: 53.2,
          i: 16.6,
          z: 41.0,
          w: 13.8,
          d: 0.9,
          h: 9.2,
          front: "#A8B0BE",
          side: "#C2C9D6",
          top: "#DDE2EA",
          rx: 0.6,
          frontExtra: `<circle cx="6.9" cy="-4.6" r="1.05" fill="${x.col(x.dark ? "#E3EEFF" : "#F8FAFC", x.dark)}" opacity="${x.dark ? 0.92 : 0.85}"/>`,
        }),
      );

      // Staggered minimalist sticky-note stacks
      out.push(x.box({ c: 70.8, i: 12.6, z: 40.4, w: 9.8, d: 7.8, h: 0.75, front: "#E4DFD5", side: "#F5F1E9", top: "#FFFDF8", rx: 0.3 }));
      out.push(x.box({ c: 71.3, i: 13.0, z: 41.15, w: 9.8, d: 7.8, h: 0.75, front: "#E9DFB8", side: "#F8F0CA", top: "#FFF8DA", rx: 0.3 }));
      out.push(x.box({ c: 71.8, i: 13.4, z: 41.9, w: 9.8, d: 7.8, h: 0.75, front: "#D5E5DB", side: "#E6F3EB", top: "#F2FAF5", rx: 0.3 }));

      // Modern white ceramic coffee mug (replaces lucky cat)
      const [mx, my] = pt(85.2, 16.8, 40.4);
      out.push(x.shadow(mx, my + 0.3, 3.6, 1.85, 0.14));
      out.push(`<path d="M${fnum(mx + 2.8)} ${fnum(my - 4.4)}q2.2 0 2.2 1.7t-2.2 1.7" fill="none" stroke="${x.col("#F5F2EC")}" stroke-width="1.2"/>`);
      out.push(x.cyl(mx, my, 2.95, 1.55, 5.4, "#DDD8D0", "#F6F3ED", "#FFFFFF", "#6A4230", { rimOp: 0.65 }));
      out.push(`<ellipse cx="${fnum(mx)}" cy="${fnum(my - 5.4)}" rx="2.4" ry="1.2" fill="${x.col("#5D3728")}"/>`);
      out.push(
        `<path d="M${fnum(mx - 0.8)} ${fnum(my - 7.8)}Q${fnum(mx - 2.0)} ${fnum(my - 10.6)} ${fnum(mx - 0.4)} ${fnum(my - 13.0)}" fill="none" stroke="${x.col("#FFFFFF", x.dark)}" stroke-opacity=".55" stroke-width="0.9" stroke-linecap="round"/>`,
      );

      // Fresh modern potted plant (far right)
      const [plx, ply] = pt(95.8, 15.2, 40.4);
      out.push(x.shadow(plx, ply + 0.35, 4.6, 2.3, 0.14));
      out.push(x.taperCyl(plx, ply, 3.2, 4.0, 0.52, 5.8, "#C6C9CE", "#DEE1E6", "#F0F2F5", "#766250", { rimOp: 0.5 }));
      const leaf1 = x.lin(plx, ply - 5, plx + 4, ply - 16, [[0, "#3D7E62"], [1, "#6EA282"]]);
      const leaf2 = x.lin(plx, ply - 5, plx - 4, ply - 15, [[0, "#4F8968"], [1, "#85B590"]]);
      const leaf3 = x.lin(plx, ply - 6, plx, ply - 19, [[0, "#5C946E"], [1, "#95C19C"]]);
      out.push(`<ellipse cx="${fnum(plx - 3.2)}" cy="${fnum(ply - 10.2)}" rx="2.55" ry="5.9" transform="rotate(-32 ${fnum(plx - 3.2)} ${fnum(ply - 10.2)})" fill="${leaf2}"/>`);
      out.push(`<ellipse cx="${fnum(plx + 3.2)}" cy="${fnum(ply - 10.6)}" rx="2.55" ry="6.1" transform="rotate(30 ${fnum(plx + 3.2)} ${fnum(ply - 10.6)})" fill="${leaf1}"/>`);
      out.push(`<ellipse cx="${fnum(plx - 0.5)}" cy="${fnum(ply - 12.8)}" rx="2.45" ry="7.1" transform="rotate(-6 ${fnum(plx - 0.5)} ${fnum(ply - 12.8)})" fill="${leaf3}"/>`);
      out.push(`<path d="M${fnum(plx - 0.2)} ${fnum(ply - 6.2)}L${fnum(plx - 1.1)} ${fnum(ply - 18.4)}" stroke="${x.col("#FFFFFF")}" stroke-opacity=".26" stroke-width="0.6" stroke-linecap="round"/>`);
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },

  // 8. 现代极简金属落地灯（彻底去纸灯笼！哑光黑重底+优雅微弧细杆+黄铜衔接+米白亚麻圆台灯罩）
  lamp: {
    vb: "-50 -124 100 136",
    w: 200,
    h: 272,
    draw(x) {
      const out = [];
      // Floor shadow (light) or soft gentle ambient ground pool (dark)
      if (!x.dark) {
        out.push(x.shadow(0, 1.2, 13.8, 7.2, 0.16));
      } else {
        out.push(
          `<ellipse cx="1.5" cy="1.5" rx="26" ry="9.5" fill="${x.rad(1.5, 1.5, 26, [[0, "#FFE49A", 0.18], [1, "#FFE49A", 0]], true)}"/>`,
        );
      }

      // Weighted matte-charcoal circular base with subtle brass accent ring
      out.push(x.cyl(0, 0, 10.8, 5.9, 2.1, "#2A2E38", "#3D4250", "#555C6D", "#5E6578", { rimOp: 0.3 }));
      out.push(x.cyl(0, -2.1, 2.2, 1.2, 1.3, "#9E7C44", "#CCA45E", "#E5C47E", "#EED290"));

      // Sleek straight matte-black metal pole rising into center of drum shade
      const poleCol = x.col("#2E323D");
      const poleHi = x.col("#6D7486");
      out.push(x.cyl(0, -3.2, 1.35, 0.76, 66.2, "#262A34", "#363B47", "#505768", "#484E5E"));
      out.push(`<line x1="-0.5" y1="-67.5" x2="-0.5" y2="-5.5" stroke="${poleHi}" stroke-opacity=".35" stroke-width="0.6"/>`);
      // Brass dimmer switch collar on stem
      out.push(x.cyl(0, -40.0, 1.85, 0.95, 2.2, "#9E7C44", "#CCA45E", "#E6C57E", "#EED290"));

      // Warm ambient halo behind shade + smooth soft downward wash (no sharp horizontal edge)
      if (x.dark) {
        const halo = x.rad(
          0,
          -76,
          46,
          [
            [0, "#FFE49A", 0.52],
            [0.48, "#FFE49A", 0.22],
            [1, "#FFE49A", 0],
          ],
          true,
        );
        out.push(`<ellipse cx="0" cy="-76" rx="46" ry="43" fill="${halo}"/>`);
        const wash = x.rad(
          0,
          -58,
          36,
          [
            [0, "#FFE8A8", 0.24],
            [0.55, "#FFE8A8", 0.08],
            [1, "#FFE8A8", 0],
          ],
          true,
        );
        out.push(`<ellipse cx="0" cy="-58" rx="30" ry="34" fill="${wash}"/>`);
      }

      // Flared warm-linen minimal drum/cone shade (glow-whitelisted, clean Scandinavian silhouette)
      const shadeGrad = x.lin(
        -16,
        -78,
        16,
        -78,
        [
          [0, x.dark ? "#DCC7A0" : "#E4D7C0"],
          [0.52, x.dark ? "#FFF2CC" : "#F8F2E6"],
          [1, x.dark ? "#FFFCEE" : "#FFFDF8"],
        ],
        true,
      );
      const innerGlow = x.dark ? "#FFE7A6" : "#EFE0BE";
      // Inner underside ellipse visible from 2.5D viewing angle
      out.push(`<ellipse cx="0" cy="-68.4" rx="15.4" ry="6.2" fill="${x.col(innerGlow, true)}"/>`);
      out.push(`<ellipse cx="0" cy="-69.0" rx="4.4" ry="2.2" fill="${x.col("#FFFDF4", true)}" opacity="${x.dark ? 0.95 : 0.72}"/>`);
      // Outer linen cone shell
      out.push(
        `<path d="M-9.6 -87.8L-15.4 -68.4A15.4 6.2 0 0 0 15.4 -68.4L9.6 -87.8Z" fill="${shadeGrad}"/>`,
      );
      // Top ellipse cap (matte warm-white diffuser & fine brass trim ring)
      out.push(`<ellipse cx="0" cy="-87.8" rx="9.6" ry="3.8" fill="${x.col("#EFE6D5", x.dark)}" stroke="${x.col("#C7A56B")}" stroke-width="0.65"/>`);
      // Subtle lower fabric hem ring
      out.push(`<path d="M-15.4 -68.4A15.4 6.2 0 0 0 15.4 -68.4" fill="none" stroke="${x.col(x.dark ? "#CBB184" : "#CFC2AC", x.dark)}" stroke-opacity=".55" stroke-width="0.7"/>`);
      // Clean minimalist brass finial knob seated flush on top
      out.push(x.cyl(0, -87.8, 1.9, 0.95, 1.2, "#9E7C44", "#CCA45E", "#E6C57E", "#F0D594", { glow: x.dark }));
      out.push(`<circle cx="0" cy="-89.8" r="1.25" fill="${x.col("#D9B56B", x.dark)}"/>`);
      return x.wrap(this.vb, this.w, this.h, out.join(""));
    },
  },
};

for (const theme of ["light", "dark"]) {
  mkdirSync(join(ROOT, `mods/studio-office/art/${theme}`), { recursive: true });
  for (const [name, prop] of Object.entries(PROPS)) {
    const ctx = new PropCtx(theme);
    const svg = prop.draw(ctx);
    writeFileSync(join(ROOT, `mods/studio-office/art/${theme}/${name}.svg`), svg, "utf8");
  }
}
console.log(`Baked ${Object.keys(PROPS).length * 2} modern office prop SVGs.`);
