// tools/verify-svg.mjs — Run with: bun tools/verify-svg.mjs [--scope=people|props|rooms|all] [--include-base]
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const args = new Set(process.argv.slice(2));
const scopeArg = [...args].find((a) => a.startsWith("--scope="))?.split("=")[1] ?? "all";
const includeBase = args.has("--include-base");

if (!["people", "props", "rooms", "all"].includes(scopeArg)) {
  console.error(`Invalid --scope=${scopeArg}. Expected people, props, rooms, or all.`);
  process.exit(1);
}

const POSES = ["stand", "sit", "back", "wave", "cheer", "cup"];
const REQUIRED_ROOMS = ["room", "room-portrait"];
const OPTIONAL_ROOMS = ["room-wide"];
const FORBIDDEN_RE = /<\s*(?:[a-zA-Z0-9_-]+:)?(filter|mask|text|clipPath|image)\b/i;
const BARE_AMP_RE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const ALLOWED_TAGS = new Set([
  "svg", "defs", "linearGradient", "radialGradient", "stop",
  "g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line",
]);

const PROP_SPECS = {
  "drink-tap": { viewBox: "-16 -55 55 83", width: "110", height: "166" },
  "snack-shelf": { viewBox: "-14 -72 94 105", width: "188", height: "210" },
  "bar-table": { viewBox: "-35 -74 70 96", width: "140", height: "192" },
  "coffee-table": { viewBox: "-34 -52 68 74", width: "136", height: "148" },
  "parcels": { viewBox: "-18 -36 66 69", width: "132", height: "138" },
  "skateboard": { viewBox: "-10 -13 53 33", width: "106", height: "66" },
  "help-desk": { viewBox: "-21 -70 149 122", width: "298", height: "244" },
  "lamp": { viewBox: "-50 -124 100 136", width: "200", height: "272" },
};

const errors = [];
const checked = new Set();
const notes = [];
const stats = { people: 0, faces: 0, props: 0, rooms: 0, extraBase: 0 };

function checkAttributes(attrText, file, tag) {
  let i = 0;
  while (i < attrText.length) {
    while (i < attrText.length && /\s/.test(attrText[i])) i++;
    if (i >= attrText.length) break;
    const nameStart = i;
    while (i < attrText.length && /[A-Za-z0-9_.:-]/.test(attrText[i])) i++;
    const name = attrText.slice(nameStart, i);
    if (!name) {
      errors.push(`${file}: malformed attribute syntax in <${tag}>`);
      break;
    }
    while (i < attrText.length && /\s/.test(attrText[i])) i++;
    if (attrText[i] !== "=") {
      errors.push(`${file}: attribute "${name}" missing '=' in <${tag}>`);
      break;
    }
    i++;
    while (i < attrText.length && /\s/.test(attrText[i])) i++;
    const quote = attrText[i];
    if (quote !== '"' && quote !== "'") {
      errors.push(`${file}: attribute "${name}" missing opening quote in <${tag}>`);
      break;
    }
    i++;
    const closeIdx = attrText.indexOf(quote, i);
    if (closeIdx === -1) {
      errors.push(`${file}: attribute "${name}" missing closing quote in <${tag}>`);
      break;
    }
    i = closeIdx + 1;
  }
}

function checkXmlBalance(content, file, strictTags = false) {
  const stack = [];
  const tagRe = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/)?([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/)?>/g;
  let m;
  let lastIndex = 0;
  while ((m = tagRe.exec(content)) !== null) {
    const gap = content.slice(lastIndex, m.index);
    if (gap.includes("<") || gap.includes(">")) {
      errors.push(`${file}: malformed tag delimiter near offset ${m.index}`);
    }
    lastIndex = tagRe.lastIndex;
    if (!m[2]) continue;
    const [, closing, tag, attrText, selfClose] = m;
    if (strictTags && !ALLOWED_TAGS.has(tag)) {
      errors.push(`${file}: disallowed SVG tag <${tag}>`);
    }
    if (!closing && attrText) checkAttributes(attrText, file, tag);
    if (closing) {
      const top = stack.pop();
      if (top !== tag) errors.push(`${file}: mismatched closing tag </${tag}> (expected </${top ?? "EOF"}>)`);
    } else if (!selfClose) {
      stack.push(tag);
    }
  }
  const tail = content.slice(lastIndex);
  if (tail.includes("<") || tail.includes(">")) {
    errors.push(`${file}: malformed trailing tag delimiter`);
  }
  if (stack.length) errors.push(`${file}: unclosed tags: ${stack.join(", ")}`);
}

function checkGradientUnits(content, file, allowObjectBoundingBoxRadial = false) {
  const gradRe = /<(linearGradient|radialGradient)\b([^>]*)>/g;
  let m;
  while ((m = gradRe.exec(content)) !== null) {
    const [, kind, attrs] = m;
    const units = attrs.match(/\bgradientUnits="([^"]+)"/)?.[1];
    if (units === "userSpaceOnUse") continue;
    if (allowObjectBoundingBoxRadial && kind === "radialGradient" && (!units || units === "objectBoundingBox")) continue;
    errors.push(`${file}: <${kind}> missing gradientUnits="userSpaceOnUse" (got ${units ?? "default"})`);
  }
}

function checkSvgFile(relPath, spec = null, opts = {}) {
  const full = join(ROOT, relPath);
  if (!existsSync(full)) {
    errors.push(`${relPath}: missing file`);
    return null;
  }
  const content = readFileSync(full, "utf8");
  checked.add(relPath);
  if (!content.includes('xmlns="http://www.w3.org/2000/svg"')) {
    errors.push(`${relPath}: missing xmlns="http://www.w3.org/2000/svg"`);
  }
  if (FORBIDDEN_RE.test(content)) {
    const match = content.match(FORBIDDEN_RE);
    errors.push(`${relPath}: forbidden GPUI SVG element <${match[1]}>`);
  }
  if (BARE_AMP_RE.test(content)) {
    errors.push(`${relPath}: unescaped '&' character`);
  }
  checkXmlBalance(content, relPath, Boolean(opts.strictTags));
  if (opts.checkGradients) {
    checkGradientUnits(content, relPath, Boolean(opts.allowLampRadial));
  }

  if (spec) {
    const vb = content.match(/\bviewBox="([^"]+)"/)?.[1];
    const w = content.match(/\bwidth="([^"]+)"/)?.[1];
    const h = content.match(/\bheight="([^"]+)"/)?.[1];
    if (vb !== spec.viewBox) errors.push(`${relPath}: viewBox="${vb}" expected "${spec.viewBox}"`);
    if (w !== spec.width) errors.push(`${relPath}: width="${w}" expected "${spec.width}"`);
    if (h !== spec.height) errors.push(`${relPath}: height="${h}" expected "${spec.height}"`);
  }

  const ids = new Set();
  for (const m of content.matchAll(/\bid="([^"]+)"/g)) {
    if (ids.has(m[1])) errors.push(`${relPath}: duplicate id="${m[1]}"`);
    ids.add(m[1]);
  }
  for (const m of content.matchAll(/url\(#([^)]+)\)/g)) {
    if (!ids.has(m[1])) errors.push(`${relPath}: unresolved url(#${m[1]})`);
  }
  return content;
}

function extractHeader(content) {
  return {
    viewBox: content.match(/\bviewBox="([^"]+)"/)?.[1] ?? null,
    width: content.match(/\bwidth="([^"]+)"/)?.[1] ?? null,
    height: content.match(/\bheight="([^"]+)"/)?.[1] ?? null,
  };
}

function checkRoomPair(name) {
  const lightRel = `mods/studio-office/art/light/${name}.svg`;
  const darkRel = `mods/studio-office/art/dark/${name}.svg`;
  const lightContent = checkSvgFile(lightRel, null, { strictTags: true, checkGradients: true });
  const darkContent = checkSvgFile(darkRel, null, { strictTags: true, checkGradients: true });
  if (lightContent) stats.rooms++;
  if (darkContent) stats.rooms++;
  if (!lightContent || !darkContent) return;
  const lh = extractHeader(lightContent);
  const dh = extractHeader(darkContent);
  for (const [label, h] of [[lightRel, lh], [darkRel, dh]]) {
    if (!h.viewBox || !/^-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/.test(h.viewBox)) {
      errors.push(`${label}: invalid or missing viewBox="${h.viewBox}"`);
    }
    if (!h.width || !h.height) {
      errors.push(`${label}: missing width/height attributes`);
    }
  }
  if (lh.viewBox !== dh.viewBox) {
    errors.push(`${name}.svg: light/dark viewBox mismatch ("${lh.viewBox}" vs "${dh.viewBox}")`);
  }
  if (lh.width !== dh.width || lh.height !== dh.height) {
    errors.push(`${name}.svg: light/dark size mismatch (${lh.width}x${lh.height} vs ${dh.width}x${dh.height})`);
  }
}

if (scopeArg === "people" || scopeArg === "all") {
  const personSpec = { viewBox: "-27 -76 57 92", width: "114", height: "184" };
  const faceSpec = { viewBox: "-30 -110 60 60", width: "64", height: "64" };
  for (const theme of ["light", "dark"]) {
    for (let i = 0; i < 24; i++) {
      for (const pose of POSES) {
        const rel = `mods/studio-office/art/${theme}/people/${i}-${pose}.svg`;
        const content = checkSvgFile(rel, personSpec, { strictTags: true, checkGradients: true });
        if (content) {
          stats.people++;
          if (pose === "cup" && !content.includes('transform="scale(0.64) translate(0 25)"')) {
            errors.push(`${rel}: missing transform="scale(0.64) translate(0 25)"`);
          } else if (pose !== "cup" && !content.includes('transform="scale(0.64)"')) {
            errors.push(`${rel}: missing transform="scale(0.64)"`);
          }
          if (pose === "back" && (content.includes('cy="-80.8"') || content.includes('cy="-80.9"') || content.includes('y="-84.8"'))) {
            errors.push(`${rel}: back pose must not render eyes or glasses`);
          }
        }
      }
    }
  }
  for (let i = 0; i < 24; i++) {
    const content = checkSvgFile(`mods/studio-bar/faces/${i}.svg`, faceSpec, { strictTags: true, checkGradients: true });
    if (content) stats.faces++;
  }
}

if (scopeArg === "props" || scopeArg === "all") {
  for (const theme of ["light", "dark"]) {
    for (const [name, spec] of Object.entries(PROP_SPECS)) {
      const content = checkSvgFile(`mods/studio-office/art/${theme}/${name}.svg`, spec, {
        strictTags: true,
        checkGradients: true,
        allowLampRadial: name === "lamp",
      });
      if (content) stats.props++;
    }
  }
}

if (scopeArg === "rooms" || scopeArg === "all" || includeBase) {
  for (const name of REQUIRED_ROOMS) {
    checkRoomPair(name);
  }
  for (const name of OPTIONAL_ROOMS) {
    const lightExists = existsSync(join(ROOT, `mods/studio-office/art/light/${name}.svg`));
    const darkExists = existsSync(join(ROOT, `mods/studio-office/art/dark/${name}.svg`));
    if (lightExists || darkExists) {
      checkRoomPair(name);
    } else {
      notes.push(`[info] ${name}.svg not present yet (awaiting Track A); skipped optional room pair.`);
    }
  }
}

if (includeBase) {
  for (const dir of ["mods/studio-office/art/fx", "mods/studio-office/art/light", "mods/studio-office/art/dark"]) {
    const absDir = join(ROOT, dir);
    if (!existsSync(absDir)) continue;
    for (const entry of readdirSync(absDir).sort()) {
      if (!entry.endsWith(".svg")) continue;
      const rel = `${dir}/${entry}`;
      if (checked.has(rel)) continue;
      const content = checkSvgFile(rel);
      if (content) stats.extraBase++;
    }
  }
}

for (const n of notes) console.log(n);

if (errors.length) {
  console.error(`SVG CHECK FAILED (${errors.length} error(s) across ${checked.size} file(s)):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}
console.log(
  `SVG CHECK PASSED: ${checked.size} files verified (scope=${scopeArg}, includeBase=${includeBase}; ` +
  `rooms=${stats.rooms}, people=${stats.people}, props=${stats.props}, faces=${stats.faces}, extraBase=${stats.extraBase})`,
);
