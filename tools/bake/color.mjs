// tools/bake/color.mjs — Color helpers, XML escape, and verified Light -> Dark ambient matrix.
export function parseHex(hex) {
  const clean = String(hex).trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function toHex(r, g, b) {
  return "#" + [r, g, b].map((v) => clampByte(v).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function toDarkHex(hex) {
  const [r, g, b] = parseHex(hex);
  return toHex(0.68493 * r + 1.319, 0.69469 * g + 1.641, 0.85550 * b + 4.040);
}

export function mixHex(hexA, hexB, t) {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

export function shiftLum(hex, factor) {
  const [r, g, b] = parseHex(hex);
  return toHex(r * factor, g * factor, b * factor);
}

export function escapeXml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
