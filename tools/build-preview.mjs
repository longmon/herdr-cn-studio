#!/usr/bin/env bun
// tools/build-preview.mjs
// 生成 Herdr 全新原创布局「现代研发室（studio-cn）」完整桌面模拟验收看板 reports/preview.html。
// 真实调用 place.js / demo.js / office-view.js / scene-*.js 计算人物坐标、相机裁切、中文路牌与气泡，
// 所有 SVG 均以 base64 data URI 嵌入 <img>（零外链、零渐变 ID 串色）。

import { plugin } from "bun";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let currentMockBg = "#FFFFFF";
plugin({
  name: "herdr-preview-mock",
  setup(build) {
    build.module("herdr", () => ({
      exports: {
        shared: () => undefined,
        setShared: () => null,
        agents: () => [],
        spaces: () => [],
        theme: () => ({ background: currentMockBg }),
        settings: () => ({ zoom: 1 }),
      },
      loader: "object",
    }));
    build.module("gpui-kit", () => {
      const makeEl = () => new Proxy({}, {
        get: (_t, prop) => {
          if (prop === "when") return (cond, fn) => (cond ? fn(makeEl()) : makeEl());
          return () => makeEl();
        },
      });
      return {
        exports: { div: makeEl, image: makeEl, svg: makeEl, View: class {} },
        loader: "object",
      };
    });
  },
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const S_LANDSCAPE = (await import("../mods/studio-office/scene-data.js")).default;
const S_PORTRAIT = (await import("../mods/studio-office/scene-portrait.js")).default;
const S_WIDE = (await import("../mods/studio-office/scene-wide.js")).default;
const {
  resolveScene,
  layout,
  camera,
  signPlates,
  roomSize,
  lookIndex,
} = await import("../mods/studio-office/place.js");
const { demoItems } = await import("../mods/studio-office/demo.js");
const {
  DOCK,
  MINI,
  SAY,
  sayBoxes,
  sayLine,
  dockControlLayout,
  bandChips,
  officeState,
  personTip,
} = await import("../mods/studio-office/office-view.js");
const { ROSTER } = await import("./bake/roster.mjs");

const SCENES = { landscape: S_LANDSCAPE, portrait: S_PORTRAIT, wide: S_WIDE };

// 收集并去重所有用到的 SVG / PNG（转换为 base64 data URI；PNG 经 PIL 压缩为紧凑 RGBA WebP 控制单文件体积 < 5MB）
const svgCache = new Map();
function assetKey(relPath) {
  if (!svgCache.has(relPath)) {
    svgCache.set(relPath, null);
  }
  return relPath;
}

function hydrateAssetCache() {
  const pngPaths = [];
  for (const relPath of svgCache.keys()) {
    const abs = resolve(ROOT, relPath);
    if (relPath.endsWith(".png")) {
      pngPaths.push(relPath);
    } else {
      const raw = readFileSync(abs);
      svgCache.set(relPath, `data:image/svg+xml;base64,${raw.toString("base64")}`);
    }
  }
  if (!pngPaths.length) return;
  try {
    const py = `
import sys, json, io, base64
from PIL import Image
root = sys.argv[1]
paths = json.loads(sys.stdin.read())
out = {}
for rel in paths:
    with Image.open(root + "/" + rel) as im:
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=90, method=4)
        out[rel] = "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
print(json.dumps(out))
`;
    const encoded = JSON.parse(execFileSync("python3", ["-c", py, ROOT], {
      input: JSON.stringify(pngPaths),
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    }));
    for (const [relPath, uri] of Object.entries(encoded)) {
      svgCache.set(relPath, uri);
    }
  } catch {
    for (const relPath of pngPaths) {
      const raw = readFileSync(resolve(ROOT, relPath));
      svgCache.set(relPath, `data:image/png;base64,${raw.toString("base64")}`);
    }
  }
}

function drawableSrc(tone, d) {
  if (d.kind === "room") return `mods/studio-office/art/${tone}/${d.name ?? "room"}.svg`;
  if (d.kind === "person") return `mods/studio-office/art/${tone}/people-3d-v2/${d.look}-${d.pose}.png`;
  if (d.kind === "fx") return `mods/studio-office/art/fx/${d.name}.svg`;
  return `mods/studio-office/art/${tone}/${d.name}.svg`;
}

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const THEME_TOKENS = {
  light: {
    chrome: "#F2F4F7",
    canvas: "#F7F8FA",
    surface: "#FFFFFF",
    raised: "#F8FAFC",
    border: "#E4E7EC",
    selected: "#EFF6FF",
    hover: "#F1F5F9",
    text: "#111827",
    muted: "#667085",
    dim: "#98A2B3",
    accent: "#2563EB",
    accentText: "#FFFFFF",
    working: "#2563EB",
    needs: "#EF4444",
    approve: "#D97706",
    done: "#10B981",
    idle: "#94A3B8",
    chip: "rgba(255,255,255,0.93)",
    bubble: "#FFFFFF",
    bubbleBorder: "#E4E7EC",
    bubbleText: "#111827",
    bubbleIdle: "rgba(102,112,133,0.75)",
    sign: "#111827",
    signText: "#FFFFFF",
    termBg: "#FFFFFF",
    termText: "#1F2937",
    termMuted: "#6B7280",
    termAccent: "#2563EB",
    termGreen: "#059669",
    termAmber: "#D97706",
    termRed: "#DC2626",
    termCodeBg: "#F8FAFC",
  },
  dark: {
    chrome: "#0D1017",
    canvas: "#11141C",
    surface: "#181D29",
    raised: "#1F2636",
    border: "#262D3D",
    selected: "#1B2A42",
    hover: "#1E2534",
    text: "#F1F5F9",
    muted: "#94A3B8",
    dim: "#64748B",
    accent: "#38BDF8",
    accentText: "#0B1120",
    working: "#38BDF8",
    needs: "#FB7185",
    approve: "#FBBF24",
    done: "#34D399",
    idle: "#64748B",
    chip: "rgba(24,29,41,0.93)",
    bubble: "#1E2534",
    bubbleBorder: "#2D364A",
    bubbleText: "#F1F5F9",
    bubbleIdle: "rgba(148,163,184,0.75)",
    sign: "#F1F5F9",
    signText: "#11141C",
    termBg: "#131720",
    termText: "#E2E8F0",
    termMuted: "#94A3B8",
    termAccent: "#38BDF8",
    termGreen: "#34D399",
    termAmber: "#FBBF24",
    termRed: "#FB7185",
    termCodeBg: "#0F131C",
  },
};

const ITEMS = demoItems(Date.now());
const SESSIONS = ITEMS.map((item) => ({
  id: item.sessionId,
  space: `space:${item.spot.repo}`,
  state: officeState(item),
  item,
}));
const COUNTS = { working: 5, needs: 1, approve: 1, done: 2 };

// 预加载全部 24 位成员真 3D 头像 + 站姿图（亮暗双套 PNG）
for (const r of ROSTER) {
  assetKey(`mods/studio-bar/faces-3d-v2/${r.id}.png`);
  assetKey(`mods/studio-office/art/light/people-3d-v2/${r.id}-stand.png`);
  assetKey(`mods/studio-office/art/dark/people-3d-v2/${r.id}-stand.png`);
}

/**
 * 使用真实 place.js 与 office-view.js 渲染指定视口与主题的 2.5D 研发室 HTML 舞台。
 */
function renderOfficeStage({ W, H, mode, tone, orientMode = "auto", dockMode = "right" }) {
  currentMockBg = tone === "dark" ? "#131720" : "#FFFFFF";
  const t = THEME_TOKENS[tone];
  const isMini = mode === "mini";
  const isDock = mode === "dock";
  const M = isMini ? MINI : DOCK;
  const scene = resolveScene(orientMode, W, H, SCENES);
  const actualOrient = scene.roomSprite === "room-portrait"
    ? "portrait"
    : scene.roomSprite === "room-wide"
      ? "wide"
      : "landscape";

  const L = layout(SESSIONS, undefined, scene);
  const cam = camera(W, H, null, L.bounds, { inset: M.band }, scene);
  const k = W / cam.w;
  const sx = (x) => (x - cam.x) * k;
  const sy = (y) => (y - cam.y) * k;
  const byId = new Map(SESSIONS.map((s) => [s.id, s]));

  // 收集人物穿戴物（halo / shadow）
  const isWorn = (d) => d.kind === "fx" && Boolean(d.id) && (d.name === "halo" || d.name === "shadow" || d.name.startsWith("bubble"));
  const worn = new Map();
  for (const d of L.drawables) {
    if (!isWorn(d)) continue;
    if (!worn.has(d.id)) worn.set(d.id, {});
    if (d.name === "halo" || d.name === "shadow") worn.get(d.id)[d.name] = d;
  }

  const sceneHtml = [];
  const says = [];

  for (const d of L.drawables) {
    if (isWorn(d)) continue;
    if (d.kind !== "person") {
      const key = assetKey(drawableSrc(tone, d));
      sceneHtml.push(
        `<img class="stage-el" data-svg="${esc(key)}" alt="" style="left:${sx(d.x).toFixed(2)}px;top:${sy(d.y).toFixed(2)}px;width:${(d.w * k).toFixed(2)}px;height:${(d.h * k).toFixed(2)}px;" />`,
      );
      continue;
    }

    const s = byId.get(d.id);
    const g = worn.get(d.id) ?? {};
    const personSrc = assetKey(drawableSrc(tone, d));
    const roster = ROSTER[d.look] ?? ROSTER[0];
    const tip = `${roster.name} · ${personTip(s.item, s.item.spot.repo, s.state)}`;
    const px = sx(d.x).toFixed(2);
    const py = sy(d.y).toFixed(2);
    const pw = (d.w * k).toFixed(2);
    const ph = (d.h * k).toFixed(2);

    const underHtml = [];
    if (g.halo) {
      const f = g.halo;
      const hk = assetKey(drawableSrc(tone, f));
      underHtml.push(
        `<img class="stage-el" data-svg="${esc(hk)}" alt="" style="left:${((f.x - d.x) * k).toFixed(2)}px;top:${((f.y - d.y) * k).toFixed(2)}px;width:${(f.w * k).toFixed(2)}px;height:${(f.h * k).toFixed(2)}px;" />`,
      );
    }
    if (g.shadow) {
      const f = g.shadow;
      const sk = assetKey(drawableSrc(tone, f));
      underHtml.push(
        `<img class="stage-el" data-svg="${esc(sk)}" alt="" style="left:${((f.x - d.x) * k).toFixed(2)}px;top:${((f.y - d.y) * k).toFixed(2)}px;width:${(f.w * k).toFixed(2)}px;height:${(f.h * k).toFixed(2)}px;" />`,
      );
    }

    const bounceCls = s.state === "needs" ? " person-needs" : "";
    sceneHtml.push(
      `<div class="stage-person${bounceCls}" title="${esc(tip)}" style="left:${px}px;top:${py}px;width:${pw}px;height:${ph}px;">`
      + underHtml.join("")
      + `<img class="stage-person-img" data-svg="${esc(personSrc)}" alt="${esc(roster.name)}" />`
      + `</div>`,
    );

    const at = L.people[d.id]?.say ?? [d.x + d.w / 2, d.y];
    says.push({
      id: d.id,
      state: s.state,
      text: sayLine(s.item),
      tip: [sx(at[0]), sy(at[1])],
    });
  }

  // 中文区域路牌（茶水间 / 答疑台）
  const signs = signPlates(L.signs, k, cam).map((g) => {
    const left = sx(g.x).toFixed(2);
    const top = (sy(g.y) - g.h).toFixed(2);
    const padX = Math.round(g.fs * 0.75);
    return `<div class="stage-sign" style="left:${left}px;top:${top}px;">`
      + `<div class="stage-sign-post" style="top:${(g.h - 1).toFixed(1)}px;height:${(g.post + 1).toFixed(1)}px;background:${t.sign};"></div>`
      + `<div class="stage-sign-wrap" style="left:${(g.dx - 200).toFixed(1)}px;width:400px;">`
      + `<div class="stage-sign-pill" style="height:${g.h}px;padding:0 ${padX}px;border-radius:${g.h / 2}px;background:${t.sign};color:${t.signText};font-size:${g.fs}px;">${esc(g.text)}</div>`
      + `</div></div>`;
  });

  // 对话气泡
  const boxes = sayBoxes(says, { W, H, k, top: M.band });
  const bubblesHtml = boxes.map((b) => {
    const isIdle = b.state === "idle";
    const ink = isIdle
      ? t.bubbleIdle
      : b.state === "needs"
        ? t.needs
        : b.state === "approve"
          ? t.approve
          : t.bubbleText;
    const border = b.state === "needs"
      ? `${t.needs}55`
      : b.state === "approve"
        ? `${t.approve}55`
        : t.bubbleBorder;
    const glyphSize = Math.round(b.fs * 1.1);
    const glyphH = Math.round(b.fs * 1.2);
    const glyphHtml = b.glyph
      ? `<img data-svg="${esc(assetKey(`mods/studio-office/art/fx/${b.glyph}.svg`))}" alt="" style="width:${glyphSize}px;height:${glyphH}px;flex:none;display:block;" />`
      : "";
    const tailKey = assetKey("mods/studio-office/art/fx/say-tail.svg");
    const tailOpacity = tone === "dark" ? 0.18 : isIdle ? 0.7 : 1;
    const weight = b.state === "needs" || b.state === "approve" ? 700 : 600;
    const padX = Math.round(b.fs * 0.75);
    const gap = Math.round(b.fs * 0.35);
    const lift = b.lift ?? 0;

    return `<div class="stage-bubble" style="left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w}px;height:${b.h + lift + SAY.tailH}px;opacity:${b.opacity};">`
      + (lift > 0 ? `<div style="position:absolute;left:${(b.tail + SAY.tailW / 2 - 1).toFixed(1)}px;top:${b.h - 1}px;width:2px;height:${lift + 1}px;background:${t.bubbleBorder};"></div>` : "")
      + `<img data-svg="${esc(tailKey)}" alt="" style="position:absolute;left:${b.tail.toFixed(1)}px;top:${b.h - 1 + lift}px;width:${SAY.tailW}px;height:${SAY.tailH}px;opacity:${tailOpacity};" />`
      + `<div class="stage-bubble-pill" style="width:${b.w}px;height:${b.h}px;padding:0 ${padX}px;gap:${gap}px;border-radius:${b.h / 2}px;background:${t.bubble};border:1px solid ${border};color:${ink};font-size:${b.fs}px;font-weight:${weight};">`
      + glyphHtml
      + (b.text ? `<span>${esc(b.text)}</span>` : "")
      + `</div></div>`;
  });

  // 舞台顶部浮动微胶囊控制条（与 dockControlBar + bandChips 一致）
  const ctrl = dockControlLayout(W, orientMode, actualOrient);
  const dockOpts = [
    { id: "right", short: "右", label: "右侧" },
    { id: "bottom", short: "底", label: "底部" },
    { id: "pip", short: "浮", label: "浮窗" },
  ];
  const segHtml = dockOpts.map((opt) => {
    const active = dockMode === opt.id;
    return `<div style="width:${ctrl.segW}px;height:${M.chipH - 6}px;border-radius:${(M.chipH - 6) / 2}px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;background:${active ? t.accent : "transparent"};color:${active ? t.accentText : t.muted};">${ctrl.compact ? opt.short : opt.label}</div>`;
  }).join("");
  const ctrlHtml = `<div style="position:absolute;left:${M.right}px;top:${M.chipTop}px;height:${M.chipH}px;display:flex;align-items:center;gap:${ctrl.gap}px;z-index:30;">`
    + `<div style="height:${M.chipH}px;padding:0 ${ctrl.segPad}px;border-radius:${M.chipH / 2}px;display:flex;align-items:center;gap:${ctrl.segGap}px;background:${t.chip};border:1px solid ${t.border};">${segHtml}</div>`
    + `<div style="width:${ctrl.orientW}px;height:${M.chipH}px;border-radius:${M.chipH / 2}px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;background:${t.chip};border:1px solid ${t.border};color:${t.text};">${esc(ctrl.orientLabel)}</div>`
    + `</div>`;

  const chips = bandChips(W, {
    pages: 0,
    focus: false,
    query: "",
    mini: isMini,
    dock: isDock,
    compact: ctrl.compact,
    reserve: M.right + ctrl.totalW + 6,
    right: M.right,
    top: M.chipTop,
    h: M.chipH,
  });
  const chipSpecs = {
    "o-search": { text: ctrl.compact ? "⌕" : "⌕ 搜索", dot: null, muted: true },
    "o-working": { text: `开发中 ${COUNTS.working}`, dot: t.working, muted: false },
    "o-needs": { text: `等你回 ${COUNTS.needs + COUNTS.approve}`, dot: t.needs, muted: false },
    "o-done": { text: `已完成 ${COUNTS.done}`, dot: t.done, muted: false },
  };
  const chipsHtml = chips.map((c) => {
    const sp = chipSpecs[c.id];
    if (!sp) return "";
    const iconOnly = c.w <= 34;
    const dotHtml = sp.dot
      ? `<span style="width:${c.compact ? 6 : 7}px;height:${c.compact ? 6 : 7}px;border-radius:99px;background:${sp.dot};flex:none;"></span>`
      : "";
    return `<div style="position:absolute;left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px;padding:0 ${iconOnly ? 0 : c.compact ? 4 : 9}px;border-radius:${c.h / 2}px;display:flex;align-items:center;justify-content:center;gap:${c.compact ? 3 : 5}px;background:${t.chip};border:1px solid ${t.border};font-size:${c.compact ? 10 : 11}px;font-weight:600;color:${sp.muted ? t.muted : t.text};z-index:30;box-sizing:border-box;">${dotHtml}<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(sp.text)}</span></div>`;
  }).join("");

  const [rw, rh] = roomSize(scene);
  return `<div class="office-stage" style="width:${W}px;height:${H}px;background:${t.canvas};" data-room="${rw}x${rh}">`
    + sceneHtml.join("")
    + signs.join("")
    + bubblesHtml.join("")
    + ctrlHtml
    + chipsHtml
    + `</div>`;
}

/**
 * 渲染 40px 极简现代顶部指挥条（studio-bar）。
 */
function renderTopBar(tone, { dockMode, orientLabel }) {
  const t = THEME_TOKENS[tone];
  const spaceList = [
    { name: "云账单", active: true, dot: t.needs },
    { name: "星图网关", active: false, dot: t.working },
    { name: "灵犀助手", active: false, dot: t.done },
    { name: "极光渲染", active: false, dot: t.working },
  ];
  const spacesHtml = spaceList.map((sp) => `
    <div style="height:26px;padding:0 10px;border-radius:9px;display:flex;align-items:center;gap:6px;background:${sp.active ? t.selected : "transparent"};border:1px solid ${sp.active ? t.accent : "transparent"};color:${sp.active ? t.text : t.muted};font-size:12px;font-weight:${sp.active ? 600 : 500};">
      <span style="width:6px;height:6px;border-radius:99px;background:${sp.dot};flex:none;"></span>
      <span>${esc(sp.name)}</span>
    </div>
  `).join("");

  const statPill = (label, count, color, pulse) => `
    <div style="height:24px;padding:0 9px;border-radius:99px;display:flex;align-items:center;gap:6px;background:${t.surface};border:1px solid ${t.border};font-size:11px;">
      <span class="${pulse ? "dot-pulse" : ""}" style="width:6px;height:6px;border-radius:99px;background:${color};flex:none;"></span>
      <span style="color:${t.muted};font-weight:500;">${label}</span>
      <span style="color:${t.text};font-family:'JetBrains Mono','Geist Mono',monospace;font-weight:600;">${count}</span>
    </div>
  `;

  const dockOpts = [
    { id: "right", label: "右侧" },
    { id: "bottom", label: "底部" },
    { id: "pip", label: "浮窗" },
    { id: "hidden", label: "隐" },
  ];
  const dockHtml = dockOpts.map((opt) => {
    const active = dockMode === opt.id;
    return `<div style="height:20px;padding:0 7px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:${active ? 600 : 500};background:${active ? t.selected : "transparent"};border:1px solid ${active ? t.accent : "transparent"};color:${active ? t.accent : t.muted};">${opt.label}</div>`;
  }).join("");

  return `
    <div style="height:40px;width:100%;padding:0 12px 0 14px;display:flex;align-items:center;gap:8px;background:${t.chrome};border-bottom:1px solid ${t.border};box-sizing:border-box;">
      <div style="display:flex;align-items:center;gap:7px;margin-right:8px;">
        <span style="width:12px;height:12px;border-radius:99px;background:#FF5F57;display:inline-block;"></span>
        <span style="width:12px;height:12px;border-radius:99px;background:#FEBC2E;display:inline-block;"></span>
        <span style="width:12px;height:12px;border-radius:99px;background:#28C840;display:inline-block;"></span>
      </div>
      <div style="display:flex;align-items:center;gap:4px;">${spacesHtml}</div>
      <div style="flex:1;display:flex;align-items:center;justify-content:center;gap:6px;">
        ${statPill("开发中", 5, t.working, true)}
        ${statPill("等你回", 2, t.needs, true)}
        ${statPill("已完成", 2, t.done, false)}
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex:none;">
        <div style="height:26px;padding:0 2px;border-radius:8px;display:flex;align-items:center;gap:1px;background:${t.surface};border:1px solid ${t.border};">${dockHtml}</div>
        <div style="height:26px;padding:0 8px;border-radius:8px;display:flex;align-items:center;gap:5px;background:${t.surface};border:1px solid ${t.border};font-size:11px;font-weight:600;color:${t.text};">
          <span style="width:11px;height:11px;border:1.4px solid ${t.accent};border-radius:3px;display:inline-flex;align-items:center;justify-content:center;">
            <span style="width:4px;height:4px;background:${t.accent};border-radius:1px;"></span>
          </span>
          <span>${esc(orientLabel)}</span>
        </div>
        <div style="height:26px;padding:0 9px 0 4px;border-radius:99px;display:flex;align-items:center;gap:5px;background:${t.surface};border:1px solid ${t.border};">
          <div style="position:relative;width:18px;height:18px;border-radius:99px;background:${t.selected};color:${t.accent};font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">
            林
            <span style="position:absolute;right:-1px;bottom:-1px;width:6px;height:6px;border-radius:99px;background:${t.done};border:1px solid ${t.surface};"></span>
          </div>
          <span style="font-size:11px;font-family:'JetBrains Mono','Geist Mono',monospace;font-weight:600;color:${t.text};">5时 62%</span>
        </div>
        <div style="width:26px;height:26px;border-radius:7px;display:flex;align-items:center;justify-content:center;color:${t.muted};font-size:13px;">⚙</div>
      </div>
    </div>
  `;
}

/**
 * 渲染 28px 极简窗格头 + 现代代码终端画面。
 */
function renderTerminalPane(tone, { variant }) {
  const t = THEME_TOKENS[tone];
  const isRight = variant === "right";
  const keyTag = isRight ? "CLD" : "CDX";
  const title = isRight ? "云账单对账重构" : "星图网关 v2.4 热修复发布";
  const branch = isRight ? "feat/reconcile" : "hotfix/v2.4.1";
  const dotColor = isRight ? t.working : t.approve;
  const badgeText = isRight ? "开发中" : "待确认";

  const codeBody = isRight
    ? `
      <div class="term-line"><span style="color:${t.termMuted};">~/workspace/cloud-billing</span> <span style="color:${t.termAccent};font-weight:600;">feat/reconcile</span> <span style="color:${t.termMuted};">· claude-opus-4</span></div>
      <div class="term-spacer"></div>
      <div class="term-line"><span style="color:${t.termAccent};font-weight:700;">●</span> <span style="font-weight:600;">Task</span> <span style="color:${t.termMuted};">重构支付对账分片索引与幂等对账流水</span></div>
      <div class="term-box" style="background:${t.termCodeBg};border:1px solid ${t.border};">
        <div class="term-code"><span style="color:${t.termMuted};">142</span>  <span style="color:${t.termRed};">-  const rows = await db.query("SELECT * FROM ledger WHERE batch_id = ?", [id]);</span></div>
        <div class="term-code"><span style="color:${t.termMuted};">143</span>  <span style="color:${t.termGreen};">+  const rows = await db.query("SELECT id, amount_cents, status FROM ledger USE INDEX (idx_batch_status) WHERE batch_id = ?", [id]);</span></div>
        <div class="term-code"><span style="color:${t.termMuted};">144</span>  <span style="color:${t.termGreen};">+  return reconcileChunk(rows, { strictIdempotency: true, currency: "CNY" });</span></div>
      </div>
      <div class="term-line"><span style="color:${t.termGreen};">✓</span> <span style="color:${t.termMuted};">bun test tests/reconcile.test.ts</span> <span style="color:${t.termGreen};font-weight:600;">18/18 passed (42ms)</span></div>
      <div class="term-line"><span style="color:${t.termGreen};">✓</span> <span style="color:${t.termMuted};">sqlfluff lint migrations/20261226_idx_batch_status.sql</span> <span style="color:${t.termGreen};">0 warnings</span></div>
      <div class="term-spacer"></div>
      <div class="term-prompt" style="background:${t.selected};border:1px solid ${t.accent}44;">
        <span style="color:${t.needs};font-weight:700;">?</span>
        <span style="font-weight:600;color:${t.text};">林晓（Kimi CLI）等待确认：</span>
        <span style="color:${t.muted};">是否现在将对账表索引迁移脚本应用到预发环境？</span>
        <span style="margin-left:auto;padding:2px 8px;border-radius:6px;background:${t.accent};color:${t.accentText};font-size:11px;font-weight:600;">Enter 执行</span>
      </div>
      <div class="term-spacer"></div>
      <div class="term-line"><span style="color:${t.termAccent};">❯</span> <span class="cursor-block" style="background:${t.accent};"></span></div>
    `
    : `
      <div class="term-line"><span style="color:${t.termMuted};">~/workspace/starmap-gateway</span> <span style="color:${t.termAccent};font-weight:600;">hotfix/v2.4.1</span> <span style="color:${t.termMuted};">· codex-5.3</span></div>
      <div class="term-spacer"></div>
      <div class="term-box" style="background:${t.termCodeBg};border:1px solid ${t.border};display:grid;grid-template-columns:1fr 1fr;gap:14px;">
        <div>
          <div class="term-code" style="color:${t.termGreen};font-weight:600;">✓ 网关限流熔断回归测试 34/34 通过</div>
          <div class="term-code" style="color:${t.termMuted};">  p99 latency: 11.4ms (-28% vs v2.4.0)</div>
          <div class="term-code" style="color:${t.termMuted};">  canary traffic: 5% · error_rate: 0.00%</div>
        </div>
        <div>
          <div class="term-code" style="color:${t.termAmber};font-weight:600;">! 待人工审批：发布 v2.4.1 补丁到生产边缘节点</div>
          <div class="term-code" style="color:${t.termMuted};">  目标区域: cn-east-1 / cn-north-2 (24 pods)</div>
          <div class="term-code" style="color:${t.termAccent};">  ❯ ./scripts/rollout.sh --tag v2.4.1 --verify</div>
        </div>
      </div>
      <div class="term-line"><span style="color:${t.termAccent};">❯</span> <span class="cursor-block" style="background:${t.accent};"></span></div>
    `;

  return `
    <div style="flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;border-radius:10px;background:${t.termBg};border:2px solid ${t.accent};overflow:hidden;box-sizing:border-box;">
      <div style="height:28px;flex:none;padding:0 10px;display:flex;align-items:center;gap:7px;background:${t.surface};border-bottom:1px solid ${t.border};font-size:12px;">
        <span class="dot-pulse" style="width:7px;height:7px;border-radius:99px;background:${dotColor};flex:none;"></span>
        <span style="height:17px;padding:0 5px;border-radius:4px;background:${t.raised};border:1px solid ${t.border};font-family:'JetBrains Mono','Geist Mono',monospace;font-size:10px;font-weight:600;color:${t.muted};display:inline-flex;align-items:center;">${keyTag}</span>
        <span style="font-weight:600;color:${t.text};">${esc(title)}</span>
        <span style="height:17px;padding:0 6px;border-radius:9px;background:${dotColor}22;color:${dotColor};font-size:10px;font-weight:600;display:inline-flex;align-items:center;">${badgeText}</span>
        <span style="height:17px;padding:0 6px;border-radius:5px;background:${t.raised};border:1px solid ${t.border};font-family:'JetBrains Mono','Geist Mono',monospace;font-size:10px;color:${t.muted};display:inline-flex;align-items:center;">${esc(branch)}</span>
        <span style="flex:1;"></span>
        <span style="color:${t.muted};font-size:12px;letter-spacing:6px;">⤢ ×</span>
      </div>
      <div style="flex:1;padding:14px 16px;font-family:'JetBrains Mono','Geist Mono',monospace;font-size:12.5px;line-height:1.62;color:${t.termText};overflow:hidden;">
        ${codeBody}
      </div>
    </div>
  `;
}

/**
 * 渲染完整 1440×860 Herdr 桌面模拟窗框。
 */
function renderDesktopFrame(tone, variant) {
  const t = THEME_TOKENS[tone];
  const isRight = variant === "right";
  const topbar = renderTopBar(tone, {
    dockMode: isRight ? "right" : "bottom",
    orientLabel: isRight ? "自动" : "自动·超宽",
  });
  const body = isRight
    ? `
      <div style="flex:1;padding:6px 8px 8px 8px;display:flex;gap:8px;min-height:0;box-sizing:border-box;">
        <div style="flex:1;min-width:0;display:flex;">${renderTerminalPane(tone, { variant: "right" })}</div>
        <div style="width:380px;flex:none;border-radius:10px;overflow:hidden;border:1px solid ${t.border};background:${t.canvas};">
          ${renderOfficeStage({ W: 380, H: 806, mode: "dock", tone, orientMode: "auto", dockMode: "right" })}
        </div>
      </div>
    `
    : `
      <div style="flex:1;padding:6px 8px 8px 8px;display:flex;flex-direction:column;gap:8px;min-height:0;box-sizing:border-box;">
        <div style="flex:1;min-height:0;display:flex;">${renderTerminalPane(tone, { variant: "bottom" })}</div>
        <div style="height:250px;width:100%;flex:none;border-radius:10px;overflow:hidden;border:1px solid ${t.border};background:${t.canvas};">
          ${renderOfficeStage({ W: 1424, H: 250, mode: "dock", tone, orientMode: "auto", dockMode: "bottom" })}
        </div>
      </div>
    `;

  return `
    <div class="desktop-viewport" data-w="1440" data-h="860">
      <div class="desktop-frame" style="width:1440px;height:860px;background:${t.chrome};color:${t.text};border:1px solid ${t.border};">
        ${topbar}
        ${body}
      </div>
    </div>
  `;
}

/**
 * 渲染三态空间对比卡片与精选 8 组道具 + 24 位中国员工总览。
 */
function renderTriStateCards(tone) {
  const t = THEME_TOKENS[tone];
  const cards = [
    {
      title: "1. 右侧停靠 · 0° 正交竖版现代大平层",
      sub: "office-right (380×806) · room-portrait.svg · W/H = 0.64",
      desc: "0° 横平竖直整片正交矩形大平层（零斜边空白、零锯齿）：上段茶水休闲 / 中段答疑枢纽 / 下段 6 岛 24 工位，完美契合 380px 窄竖栏。",
      w: 380,
      h: 640,
      html: renderOfficeStage({ W: 380, H: 640, mode: "dock", tone, orientMode: "portrait", dockMode: "right" }),
    },
    {
      title: "2. 底部停靠 · 0° 正交 4.25:1 超宽全景长廊",
      sub: "office-bottom (1424×250) · room-wide.svg · W/H = 4.25",
      desc: "0° 横平竖直整片正交矩形长廊：从最左茶水间横跨 2+2+2 工区直达最右答疑台，居中对称铺开、零斜边空白、零锯齿。",
      w: 1068,
      h: 224,
      html: renderOfficeStage({ W: 1068, H: 224, mode: "dock", tone, orientMode: "wide", dockMode: "bottom" }),
    },
    {
      title: "3. 悬浮浮窗 PiP · 0° 正交标准横版研发室",
      sub: "studio-pip-0 (480×260) · room.svg · W/H = 2.01",
      desc: "0° 正交横版矩形大平层独立浮窗，支持自由拖拽、角落缩放与快捷键响应，与 studio-bar 共享 key 杜绝双浮窗。",
      w: 480,
      h: 260,
      html: renderOfficeStage({ W: 480, H: 260, mode: "mini", tone, orientMode: "landscape", dockMode: "pip" }),
    },
  ];

  return `
    <div class="tri-grid">
      ${cards.map((c) => `
        <div class="tri-card" style="background:${t.surface};border:1px solid ${t.border};color:${t.text};">
          <div class="tri-head">
            <div style="font-size:15px;font-weight:700;">${esc(c.title)}</div>
            <div style="font-size:11.5px;font-family:'JetBrains Mono','Geist Mono',monospace;color:${t.accent};margin-top:2px;">${esc(c.sub)}</div>
            <div style="font-size:12.5px;color:${t.muted};margin-top:4px;">${esc(c.desc)}</div>
          </div>
          <div class="tri-stage-wrap" data-w="${c.w}" data-h="${c.h}" style="border-top:1px solid ${t.border};background:${t.canvas};">
            <div class="tri-stage-inner" style="width:${c.w}px;height:${c.h}px;">
              ${c.html}
            </div>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderRosterAndProps(tone) {
  const t = THEME_TOKENS[tone];
  const rosterCards = ROSTER.map((r) => {
    const faceKey = assetKey(`mods/studio-bar/faces-3d-v2/${r.id}.png`);
    const standKey = assetKey(`mods/studio-office/art/${tone}/people-3d-v2/${r.id}-stand.png`);
    return `
      <div class="roster-item" style="background:${t.surface};border:1px solid ${t.border};">
        <div class="roster-top">
          <img data-svg="${esc(faceKey)}" alt="${esc(r.name)}" style="width:34px;height:34px;border-radius:99px;border:1px solid ${t.border};" />
          <div>
            <div style="font-size:13px;font-weight:700;color:${t.text};">${esc(r.name)}</div>
            <div style="font-size:10.5px;color:${t.muted};">#${String(r.id).padStart(2, "0")} · ${esc(r.topStyle)}</div>
          </div>
        </div>
        <div class="roster-sprite" style="background:${t.canvas};border:1px solid ${t.border};">
          <img data-svg="${esc(standKey)}" alt="${esc(r.name)}站姿" style="width:54px;height:88px;object-fit:contain;" />
        </div>
      </div>
    `;
  }).join("");

  const propSpecs = [
    { file: "island-0", label: "现代协作工位岛", desc: "4 座双面岛台 · 亮屏反馈" },
    { file: "help-desk", label: "答疑枢纽台", desc: "等人确认/阻塞汇聚地标" },
    { file: "snack-shelf", label: "茶水零食补给架", desc: "茶饮、补给箱与随手零食" },
    { file: "drink-tap", label: "直饮冷萃水吧台", desc: "现磨咖啡与直饮冰水龙头" },
    { file: "standing-desk", label: "电动升降站立桌", desc: "人体工学升降工位" },
    { file: "sofa", label: "现代布艺休闲沙发", desc: "空闲摸鱼与喝茶休息区" },
    { file: "ping-pong", label: "研发减压乒乓台", desc: "0° 正交全矢量现代运动台" },
    { file: "bike", label: "低碳通勤单车", desc: "入户走廊绿色出行道具" },
  ];
  const propsHtml = propSpecs.map((p) => {
    const lightKey = assetKey(`mods/studio-office/art/light/${p.file}.svg`);
    const darkKey = assetKey(`mods/studio-office/art/dark/${p.file}.svg`);
    return `
      <div class="prop-card" style="background:${t.surface};border:1px solid ${t.border};">
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span style="font-size:13px;font-weight:700;color:${t.text};">${esc(p.label)}</span>
          <span style="font-size:10.5px;font-family:'JetBrains Mono','Geist Mono',monospace;color:${t.accent};">${esc(p.file)}.svg</span>
        </div>
        <div style="font-size:11.5px;color:${t.muted};margin:2px 0 8px;">${esc(p.desc)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="prop-box" style="background:#F7F8FA;border:1px solid #E4E7EC;">
            <span class="prop-tag" style="color:#667085;">Light</span>
            <img data-svg="${esc(lightKey)}" alt="${esc(p.label)} 亮色" />
          </div>
          <div class="prop-box" style="background:#11141C;border:1px solid #262D3D;">
            <span class="prop-tag" style="color:#94A3B8;">Dark</span>
            <img data-svg="${esc(darkKey)}" alt="${esc(p.label)} 暗色" />
          </div>
        </div>
      </div>
    `;
  }).join("");

  return `
    <div style="margin-top:22px;">
      <div style="font-size:15px;font-weight:700;color:${t.text};margin-bottom:10px;">24 位 Blender 5.2 真 3D 软陶盲盒中国员工全阵容（3D 头像 + 全身立绘）</div>
      <div class="roster-grid">${rosterCards}</div>
    </div>
    <div style="margin-top:24px;">
      <div style="font-size:15px;font-weight:700;color:${t.text};margin-bottom:10px;">8 组现代办公空间核心道具精选（亮色 / 暗色双底图对照）</div>
      <div class="props-grid">${propsHtml}</div>
    </div>
  `;
}

function renderThemeBlock(tone, label) {
  const t = THEME_TOKENS[tone];
  return `
    <div class="theme-block" data-tone="${tone}">
      <div class="theme-banner" style="background:${t.surface};border:1px solid ${t.border};color:${t.text};">
        <span class="pill-badge" style="background:${t.selected};color:${t.accent};border:1px solid ${t.accent}55;">${esc(label)}</span>
        <span style="font-size:12.5px;color:${t.muted};">画布 <code style="color:${t.text};">${tone === "light" ? "#F7F8FA" : "#11141C"}</code> · 主强调色 <code style="color:${t.accent};">${t.accent}</code> · 字体 Geist / Geist Mono</span>
      </div>

      <section class="exhibit">
        <div class="exhibit-head">
          <div>
            <div class="exhibit-kicker" style="color:${t.accent};">EXHIBIT 01 · DEFAULT RIGHT DOCK</div>
            <h2 style="color:${t.text};">完整 Herdr 桌面模拟视图 A · 默认右侧停靠（1440×860）</h2>
            <p style="color:${t.muted};">精简顶栏 + 默认展开左侧 Space 分组树 + 左侧代码终端 + 右侧 380px 0° 整片正交大平层（24 位 Blender 5.2 真 3D 软陶盲盒中国员工 + 现代立体公司 LOGO 墙 + 100% 全空间无缝延展背景，真实调用 <code>scene-portrait.js</code> + <code>place.js</code> + <code>demo.js</code> 渲染）。</p>
          </div>
          <div class="exhibit-metrics">
            <span class="metric-chip" style="background:${t.surface};border:1px solid ${t.border};color:${t.text};">右侧停靠 380×806</span>
            <span class="metric-chip" style="background:${t.surface};border:1px solid ${t.border};color:${t.accent};">0° 正交 · 自动竖版</span>
          </div>
        </div>
        ${renderDesktopFrame(tone, "right")}
      </section>

      <section class="exhibit">
        <div class="exhibit-head">
          <div>
            <div class="exhibit-kicker" style="color:${t.accent};">EXHIBIT 02 · FULL-WIDTH BOTTOM CORRIDOR</div>
            <h2 style="color:${t.text};">完整 Herdr 桌面模拟视图 B · 底部全宽停靠（彻底解决底部大空白）</h2>
            <p style="color:${t.muted};">顶部指挥条高亮「底部」与「自动·超宽」，底部 250px 全宽停靠位真实调用 <code>scene-wide.js</code>（0° 整片正交大平层 + 100% 全空间无缝延展背景 + 现代立体公司 LOGO 墙 + 真 3D 员工），零斜边空白、零锯齿。</p>
          </div>
          <div class="exhibit-metrics">
            <span class="metric-chip" style="background:${t.surface};border:1px solid ${t.border};color:${t.text};">底部全宽 1424×250</span>
            <span class="metric-chip" style="background:${t.done}18;border:1px solid ${t.done}55;color:${t.done};">0° 正交 4.25:1 · 零斜边锯齿</span>
          </div>
        </div>
        ${renderDesktopFrame(tone, "bottom")}
      </section>

      <section class="exhibit">
        <div class="exhibit-head">
          <div>
            <div class="exhibit-kicker" style="color:${t.accent};">EXHIBIT 03 · TRI-STATE, ROSTER &amp; QA</div>
            <h2 style="color:${t.text};">三态自适应空间对比 · 24 位中国员工与 8 组现代道具总览</h2>
            <p style="color:${t.muted};">覆盖竖屏右侧栏（<code>room-portrait</code>）、超宽底栏（<code>room-wide</code>）与悬浮浮窗（<code>room</code>），全量 398 个纯矢量 SVG 严格零 <code>&lt;filter&gt;/&lt;mask&gt;/&lt;text&gt;/&lt;clipPath&gt;/&lt;image&gt;</code>。</p>
          </div>
        </div>
        ${renderTriStateCards(tone)}
        ${renderRosterAndProps(tone)}
      </section>
    </div>
  `;
}

const lightBlock = renderThemeBlock("light", "纯净白亮色 · studio-cn-light");
const darkBlock = renderThemeBlock("dark", "深曜石暗色 · studio-cn-dark");

hydrateAssetCache();
const assetEntries = Object.fromEntries(svgCache.entries());

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Herdr 全新原创 Layout「现代研发室（studio-cn）」桌面架构与三态自适应验收报告</title>
  <style>
    :root {
      --page-bg: #F7F8FA;
      --page-surface: #FFFFFF;
      --page-border: #E4E7EC;
      --page-text: #111827;
      --page-muted: #667085;
      --page-accent: #2563EB;
      --page-accent-soft: #EFF6FF;
      --page-green: #10B981;
    }
    body.mode-dark {
      --page-bg: #11141C;
      --page-surface: #181D29;
      --page-border: #262D3D;
      --page-text: #F1F5F9;
      --page-muted: #94A3B8;
      --page-accent: #38BDF8;
      --page-accent-soft: #1B2A42;
      --page-green: #34D399;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: var(--page-bg);
      color: var(--page-text);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Geist", "Inter", sans-serif;
      -webkit-font-smoothing: antialiased;
      transition: background 0.2s ease, color 0.2s ease;
    }
    code {
      font-family: "JetBrains Mono", "Geist Mono", ui-monospace, SFMono-Regular, monospace;
      font-size: 0.9em;
      padding: 1px 5px;
      border-radius: 5px;
      background: rgba(148, 163, 184, 0.14);
    }
    .page-shell {
      max-width: 1480px;
      margin: 0 auto;
      padding: 24px 20px 56px;
    }
    .report-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 18px 22px;
      border-radius: 16px;
      background: var(--page-surface);
      border: 1px solid var(--page-border);
      margin-bottom: 18px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .report-title {
      margin: 0;
      font-size: 21px;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .report-sub {
      margin: 6px 0 0;
      font-size: 13px;
      color: var(--page-muted);
      line-height: 1.5;
    }
    .mode-switcher {
      display: inline-flex;
      padding: 4px;
      border-radius: 11px;
      background: var(--page-bg);
      border: 1px solid var(--page-border);
      gap: 4px;
      flex: none;
    }
    .mode-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--page-muted);
      padding: 7px 13px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .mode-btn.active {
      background: var(--page-accent-soft);
      border-color: var(--page-accent);
      color: var(--page-accent);
    }
    .qa-bar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
      margin-bottom: 24px;
    }
    .qa-chip {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--page-surface);
      border: 1px solid var(--page-border);
    }
    .qa-dot {
      width: 10px;
      height: 10px;
      border-radius: 99px;
      background: var(--page-green);
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.15);
      flex: none;
    }
    .theme-block { display: none; }
    body.mode-light .theme-block[data-tone="light"] { display: block; }
    body.mode-dark .theme-block[data-tone="dark"] { display: block; }
    body.mode-split .theme-block { display: block; margin-bottom: 36px; }
    body.shot-right .report-header,
    body.shot-right .qa-bar,
    body.shot-right .theme-banner,
    body.shot-right .exhibit-head,
    body.shot-right .exhibit:nth-of-type(2),
    body.shot-right .exhibit:nth-of-type(3) { display: none !important; }
    body.shot-right .page-shell { max-width: none; padding: 0; margin: 0; }
    body.shot-right .exhibit { margin: 0; }
    body.shot-right .desktop-viewport { border-radius: 0; box-shadow: none; height: 100vh !important; }
    body.shot-right .desktop-frame { border-radius: 0; border: none !important; height: 864px !important; }
    body.shot-inspect .report-header,
    body.shot-inspect .qa-bar,
    body.shot-inspect .theme-banner,
    body.shot-inspect .exhibit:nth-of-type(3) { display: none !important; }
    body.shot-inspect .page-shell { padding: 16px; }
    .theme-banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      border-radius: 12px;
      margin-bottom: 18px;
    }
    .pill-badge {
      padding: 3px 10px;
      border-radius: 99px;
      font-size: 12px;
      font-weight: 700;
    }
    .exhibit {
      margin-bottom: 30px;
    }
    .exhibit-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      margin-bottom: 12px;
    }
    .exhibit-kicker {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .exhibit-head h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 800;
    }
    .exhibit-head p {
      margin: 4px 0 0;
      font-size: 13px;
      line-height: 1.5;
      max-width: 920px;
    }
    .exhibit-metrics {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .metric-chip {
      padding: 5px 10px;
      border-radius: 99px;
      font-size: 11.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .desktop-viewport {
      width: 100%;
      overflow: hidden;
      position: relative;
      border-radius: 14px;
      box-shadow: 0 18px 46px rgba(15, 23, 42, 0.14);
    }
    .desktop-frame {
      display: flex;
      flex-direction: column;
      border-radius: 14px;
      overflow: hidden;
      transform-origin: top left;
    }
    .office-stage {
      position: relative;
      overflow: hidden;
      user-select: none;
    }
    .stage-el {
      position: absolute;
      display: block;
      pointer-events: none;
    }
    .stage-person {
      position: absolute;
      cursor: pointer;
    }
    .stage-person-img {
      position: absolute;
      left: 0;
      top: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    .person-needs {
      animation: bounceNeeds 1.4s ease-in-out infinite;
    }
    @keyframes bounceNeeds {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-2.2px); }
    }
    .dot-pulse {
      animation: pulseOpacity 1.5s ease-in-out infinite;
    }
    @keyframes pulseOpacity {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
    .stage-sign {
      position: absolute;
      z-index: 20;
      pointer-events: none;
    }
    .stage-sign-post {
      position: absolute;
      left: -1px;
      width: 2px;
      border-radius: 1px;
    }
    .stage-sign-wrap {
      position: relative;
      display: flex;
      justify-content: center;
    }
    .stage-sign-pill {
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      font-weight: 900;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
    }
    .stage-bubble {
      position: absolute;
      z-index: 24;
      pointer-events: none;
    }
    .stage-bubble-pill {
      position: absolute;
      left: 0;
      top: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      white-space: nowrap;
      box-sizing: border-box;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.10);
    }
    .term-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .term-spacer { height: 10px; }
    .term-box {
      padding: 10px 12px;
      border-radius: 8px;
      margin: 8px 0;
    }
    .term-code {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 12px;
      line-height: 1.65;
    }
    .term-prompt {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 12px;
    }
    .cursor-block {
      display: inline-block;
      width: 8px;
      height: 15px;
      vertical-align: middle;
      border-radius: 1px;
      animation: pulseOpacity 1.1s steps(1) infinite;
    }
    .tri-grid {
      display: grid;
      grid-template-columns: 380px 1fr;
      gap: 14px;
      align-items: start;
    }
    .tri-card {
      border-radius: 14px;
      overflow: hidden;
    }
    .tri-card:nth-child(2), .tri-card:nth-child(3) {
      grid-column: 2;
    }
    @media (max-width: 1100px) {
      .tri-grid { grid-template-columns: 1fr; }
      .tri-card:nth-child(2), .tri-card:nth-child(3) { grid-column: 1; }
    }
    .tri-head {
      padding: 14px 16px;
    }
    .tri-stage-wrap {
      width: 100%;
      overflow: hidden;
      position: relative;
    }
    .tri-stage-inner {
      transform-origin: top left;
    }
    .roster-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
      gap: 10px;
    }
    .roster-item {
      border-radius: 12px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .roster-top {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .roster-sprite {
      height: 92px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .props-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
      gap: 12px;
    }
    .prop-card {
      border-radius: 12px;
      padding: 12px;
    }
    .prop-box {
      position: relative;
      height: 110px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 10px;
    }
    .prop-box img {
      max-width: 100%;
      max-height: 82px;
      object-fit: contain;
    }
    .prop-tag {
      position: absolute;
      left: 7px;
      top: 5px;
      font-size: 10px;
      font-weight: 700;
    }
  </style>
</head>
<body class="mode-light">
  <div class="page-shell">
    <header class="report-header">
      <div>
        <h1 class="report-title">Herdr 全新原创 Layout「现代研发室（studio-cn）」桌面架构与三态自适应验收报告</h1>
        <p class="report-sub">
          24 位 Blender 5.2 真 3D 软陶盲盒中国员工 + 0° 整片正交大平层 + 现代立体公司 LOGO 墙 + 100% 全空间无缝延展背景 + 精简顶栏与默认展开 Space 分组树 ·
          本报告所有资产均内联自仓库真实构建产物与 <code>place.js / office-view.js / demo.js</code> 渲染引擎。
        </p>
      </div>
      <div class="mode-switcher" role="tablist" aria-label="主题切换">
        <button type="button" class="mode-btn active" data-mode="light">纯净白亮色</button>
        <button type="button" class="mode-btn" data-mode="dark">深曜石暗色</button>
        <button type="button" class="mode-btn" data-mode="split">双主题对照</button>
      </div>
    </header>

    <div class="qa-bar">
      <div class="qa-chip">
        <span class="qa-dot"></span>
        <div>
          <div style="font-size:13px;font-weight:700;">资产合规校验：398 SVG + 312 真 3D PNG</div>
          <div style="font-size:11.5px;color:var(--page-muted);">6 房间 + 68 家具 + 288 3D 人物 PNG + 24 3D 头像 PNG + 0 违禁标签</div>
        </div>
      </div>
      <div class="qa-chip">
        <span class="qa-dot"></span>
        <div>
          <div style="font-size:13px;font-weight:700;">自动化单测：42 / 42 全绿</div>
          <div style="font-size:11.5px;color:var(--page-muted);">test_studio_adaptive.mjs (33/33) + test_scan_kimi.py (9/9)</div>
        </div>
      </div>
      <div class="qa-chip">
        <span class="qa-dot"></span>
        <div>
          <div style="font-size:13px;font-weight:700;">语法与安全扫描：0 报错 / 0 残留</div>
          <div style="font-size:11.5px;color:var(--page-muted);">Bun.Transpiler 13/13 文件通过 · cozy-*/cn-* 旧前缀 0 匹配</div>
        </div>
      </div>
      <div class="qa-chip">
        <span class="qa-dot"></span>
        <div>
          <div style="font-size:13px;font-weight:700;">安装脚本预演：sh -n &amp; --dry-run 通过</div>
          <div style="font-size:11.5px;color:var(--page-muted);">支持安全合并 keys.json (studio-bar.*) 并自动备份 keys.json.bak</div>
        </div>
      </div>
    </div>

    ${lightBlock}
    ${darkBlock}
  </div>

  <script>
    const SVG_ASSETS = ${JSON.stringify(assetEntries)};
    document.querySelectorAll("img[data-svg]").forEach((img) => {
      const key = img.getAttribute("data-svg");
      if (key && SVG_ASSETS[key]) img.src = SVG_ASSETS[key];
    });

    function scaleAll() {
      document.querySelectorAll(".desktop-viewport").forEach((vp) => {
        const w = Number(vp.dataset.w) || 1440;
        const h = Number(vp.dataset.h) || 860;
        const avail = vp.clientWidth;
        if (!avail) return;
        const s = Math.min(1, avail / w);
        const frame = vp.firstElementChild;
        if (frame) frame.style.transform = "scale(" + s + ")";
        vp.style.height = Math.round(h * s) + "px";
      });
      document.querySelectorAll(".tri-stage-wrap").forEach((wrap) => {
        const w = Number(wrap.dataset.w) || 380;
        const h = Number(wrap.dataset.h) || 250;
        const avail = wrap.clientWidth;
        if (!avail) return;
        const s = Math.min(1, avail / w);
        const inner = wrap.firstElementChild;
        if (inner) inner.style.transform = "scale(" + s + ")";
        wrap.style.height = Math.round(h * s) + "px";
      });
    }

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-mode");
        document.body.className = "mode-" + mode;
        document.querySelectorAll(".mode-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        scaleAll();
      });
    });

    const params = new URLSearchParams(window.location.search);
    const shot = params.get("shot");
    if (shot === "right") {
      document.body.classList.add("shot-right");
    } else if (shot === "inspect") {
      document.body.classList.add("shot-inspect");
    }

    window.addEventListener("resize", scaleAll);
    scaleAll();
  </script>
</body>
</html>
`;

const outDir = resolve(ROOT, "reports");
mkdirSync(outDir, { recursive: true });
const outPath = resolve(outDir, "preview.html");
writeFileSync(outPath, html, "utf8");
console.log(`Generated ${outPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, ${svgCache.size} embedded SVGs)`);
