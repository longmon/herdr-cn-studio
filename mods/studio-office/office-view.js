// The office scene: every session is a person in one isometric room. Placement is place.js's,
// pictures are tools/bake's; this file turns both into absolutely placed images under a camera.
import { div, image } from "gpui-kit";
import { agents, spaces, shared, setShared, theme, settings } from "herdr";
import { layout, camera, signPlates, shadowBox, charEm, resolveScene, roomHorizonY } from "./place.js";
import { LOOK, lookCamera, zoomAt, panBy, panStep, pinchFactor, wheelFactor } from "./zoom.js";

/** 已就绪原生 3D 双帧工作动画（*-sit-a/b.png、*-back-a/b.png）的全员 24 人 look 索引集合。 */
export const WORK_ANIM_LOOKS = new Set(Array.from({ length: 24 }, (_, i) => i));
const workFrameSrc = (tone, look, pose, frame) => `${ART}/${tone}/people-3d-v2/${look}-${pose}-${frame}.png`;
/** 已就绪原生 3D 四向双帧走/跑动画（*-walk-{down,up,right,left}-{a,b}.png）的全员 24 人 look 索引集合。 */
export const WALK_ANIM_LOOKS = new Set(Array.from({ length: 24 }, (_, i) => i));
const walkFrameSrc = (tone, look, dir = "down", frame = "a") => `${ART}/${tone}/people-3d-v2/${look}-walk-${dir}-${frame}.png`;

export const PIP_KEY = "studio-cn.pip";
const ART = "mods/studio-office/art";
const FONT = "Geist";
const MOVE = { duration: 450, easing: "ease-in-out" };
// While a pinch, a ⌘ + scroll or a drag is moving the view, the scene keeps up with the pointer.
const LIVE = 40;
// 走/跑双节奏步态参数：悠闲散步（idle/done）慢而轻，赶活/急找你（working/needs/approve）快而轻快。
export const GAIT = {
  walk: { speed: 0.095, min: 1400, max: 4200, step: 260, bobMin: 1.8, bobMax: 3.4, bobK: 2.4 },
  run: { speed: 0.21, min: 700, max: 2200, step: 145, bobMin: 3.4, bobMax: 5.8, bobK: 4.6 },
};
// 保留 WALK 兼容旧引用与未就绪角色的 stand 回退步态。
export const WALK = { speed: 0.13, min: 1100, max: 3600, still: 16, fade: 150, step: 280, bob: 7.5, sway: 2.8 };

export function walkDir(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (Math.abs(dx) >= Math.abs(dy) * 0.85) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "down" : "up";
}

export function walkGait(state) {
  return (state === "working" || state === "needs" || state === "approve") ? "run" : "walk";
}

export function walkMs(from, to, gait = "walk") {
  const cfg = GAIT[gait] ?? GAIT.walk;
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return Math.round(Math.min(cfg.max, Math.max(cfg.min, d / cfg.speed)));
}

/** One person's walk memory, kept on the view (never in shared(), so a demo copy cannot touch the
 *  window in use): { to: feet last sent to, slot: active look slot, at, ms, dir, gait }.
 *  A spot `still` px or nearer (an overflowing person changing pose at their own desk) is no walk. */
export function stepWalk(rec, feet, now, state = "idle") {
  if (!rec) return { to: feet, slot: 0, at: -Infinity, ms: 0, dir: "down", gait: "walk" };
  const d = Math.hypot(feet[0] - rec.to[0], feet[1] - rec.to[1]);
  if (d === 0) return rec;
  if (d < WALK.still) return { ...rec, to: feet, dir: rec.dir ?? "down", gait: rec.gait ?? "walk" };
  const dir = walkDir(rec.to, feet);
  const gait = walkGait(state);
  // Sent on again mid-walk, they keep walking in the walker's slot.
  const walking = now < rec.at + rec.ms;
  return { to: feet, slot: walking ? rec.slot : 1 - rec.slot, at: now, ms: walkMs(rec.to, feet, gait), dir, gait };
}
const STATE_PALETTE = {
  light: { needs: "#EF4444", approve: "#F59E0B", working: "#2563EB", done: "#10B981", idle: "#94A3B8" },
  dark: { needs: "#FB7185", approve: "#FBBF24", working: "#38BDF8", done: "#34D399", idle: "#64748B" },
};
const STATE_WORD = { needs: "Needs you", approve: "Approve", working: "Working", done: "Done", idle: "Idle" };
const stateHex = (tone, state) => (STATE_PALETTE[tone] ?? STATE_PALETTE.light)[state] ?? STATE_PALETTE.light.idle;

// Speech bubbles. As on the chiikawa beach, everyone in the office says one line: the last thing
// their session said (sayLine). Needs you and Approve lead with their glyph and say the most, Done
// leads with its tick, Working says a shorter line and Idle says the shortest, faded. Someone with
// nothing to say shows only a glyph, or no bubble when there is none.
// Line lengths in em (sayText), sized for a sentence rather than a title: at 10 em a sentence kept
// only its first two words ("Tiles now…"), which tells a glance nothing.
export const SAY_LIMIT = { needs: 24, approve: 24, working: 16, done: 16, idle: 12 };
export const SAY_GLYPH = { needs: "say-needs", approve: "say-ask", done: "say-done" };
// Screen px: the tail is tailW x tailH with its tip on the person's `say` point and its left edge
// tailIn px into the bubble; a bubble keeps `edge` px inside the view and floats `bob` px up and
// down, never into the band; a crowded one fades to `faded`.
export const SAY = { tailW: 11, tailH: 7, tailIn: 9, edge: 4, faded: 0.55, bob: 2 };

/** 字符宽度估算（复用 place.js 的 charEm，避免循环依赖）。 */
export const sayEm = charEm;

/** One line of a bubble: at most `limit` em wide (so ten Hangul syllables or about sixteen Latin
 *  letters), cut at the last space in that window so a word is never split when there is a space to
 *  break on, and marked with an ellipsis. */
export function sayText(text, limit = 16) {
  const line = String(text ?? "").replace(/\s+/g, " ").trim();
  const chars = [...line];
  let em = 0, fit = 0;
  for (const ch of chars) { if (em + sayEm(ch) > limit) break; em += sayEm(ch); fit++; }
  if (fit === chars.length) return line;
  const head = chars.slice(0, fit).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** The bubbles' font size at `k` screen px per world px: 11 px at the usual scale, 9 to 12. */
export function sayFont(k) { return Math.max(9, Math.min(12, Math.round(7 + 4 * k))); }

/** A bubble's size at font size fs: [w, h]. The width is an upper bound (sayEm), so a bubble kept
 *  inside the view by it is. */
export function saySize(text, fs, glyph) {
  let em = 0;
  for (const ch of String(text ?? "")) em += sayEm(ch);
  const pad = Math.round(fs * 0.75), mark = glyph ? Math.round(fs * 1.1) + (text ? Math.round(fs * 0.35) : 0) : 0;
  return [Math.ceil(em * fs) + 2 * pad + mark, Math.round(fs * 2)];
}

/**
 * Where the speech bubbles go, in screen px, and how they stack. list: [{ id, state, text, tip: [x, y] }]
 * with `tip` the person's `say` point on screen. A bubble sits over its tip with the tail tailIn px
 * in, slides left or right to keep inside the view and down to keep under the band (`top`), and is
 * left out when that would push it more than half its height down or the tip is off the view. Bubbles are drawn Working and Idle
 * first, then Done, then Needs you and Approve, the hovered person's last; as on the beach a bubble
 * fades where it is crowded, here when one drawn over it overlaps it, so the top one always reads.
 * Needs you's, Approve's and the hovered one never fade.
 * Returns [{ id, state, text, glyph, fs, x, y, w, h, tail, opacity }] in drawing order.
 */
export function sayBoxes(list, { W, H, k = 1, top = BAND, hovered = null } = {}) {
  const fs = sayFont(k);
  const boxes = [];
  for (const it of list) {
    const glyph = SAY_GLYPH[it.state] ?? null;
    const limit = SAY_LIMIT[it.state];
    const text = limit ? sayText(it.text, limit) : "";
    if (!text && !glyph) continue;
    const [tx, ty] = it.tip;
    const [w, h] = saySize(text, fs, glyph);
    // A head just under the band (a back-row seat on a short view) pushes its bubble down a little,
    // over the top of the head; one further up (zoomed in under the band) has no room and says nothing.
    const want = ty - SAY.tailH - h + 1, y = Math.max(want, top + SAY.bob);
    if (!(tx >= 0 && tx <= W && ty + 1 <= H && y - want <= h / 2)) continue;
    const x = Math.max(SAY.edge, Math.min(tx - SAY.tailIn - SAY.tailW / 2, W - w - SAY.edge));
    const tail = Math.max(h / 2, Math.min(tx - x - SAY.tailW / 2, w - h / 2 - SAY.tailW));
    boxes.push({ id: it.id, state: it.state, text, glyph, fs, x, y, w, h, tail, tx, lift: 0 });
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const loud = (b) => b.state === "needs" || b.state === "approve";
  // Loud bubbles never fade, so two callers side by side would cover each other's line (a sentence
  // runs wide): the one on the left opens to the left of its tail instead, away from its neighbour.
  for (const b of boxes) {
    if (!loud(b) || !boxes.some((o) => o !== b && loud(o) && o.tx > b.tx && hit(b, o))) continue;
    b.x = Math.max(SAY.edge, Math.min(b.tx - b.w + b.h / 2 + SAY.tailW / 2, W - b.w - SAY.edge));
    b.tail = Math.max(b.h / 2, Math.min(b.tx - b.x - SAY.tailW / 2, b.w - b.h / 2 - SAY.tailW));
  }
  // With no room to open apart (two callers at the view's edge, a small PiP), the left one rises above
  // its neighbour on a longer stem, as long as it stays under the band; its tail still ends on the head.
  for (const b of boxes) {
    const o = loud(b) && boxes.find((o) => o !== b && loud(o) && o.tx > b.tx && hit(b, o));
    if (!o) continue;
    const y = o.y - b.h - 2;
    if (y < top + SAY.bob || y >= b.y) continue;
    b.lift = b.y - y;
    b.y = y;
  }
  const rank = (b) => (b.id === hovered ? 3 : loud(b) ? 2 : b.state === "done" ? 1 : 0);
  const order = boxes.map((b, n) => ({ b, n })).sort((a, z) => rank(a.b) - rank(z.b) || a.n - z.n).map(({ b }) => b);
  return order.map((b, n) => ({
    ...b, opacity: !loud(b) && b.id !== hovered && order.slice(n + 1).some((o) => hit(b, o)) ? SAY.faded : 1,
  }));
}

/** A speech bubble's inside: the glyph, the line, and the tail under it. */
function sayBubble(b, t, tone) {
  const fs = b.fs, idle = b.state === "idle";
  const ink = idle ? t.bubbleIdle
    : b.state === "needs" ? t.bubbleNeeds
      : b.state === "approve" ? t.bubbleApprove
        : t.bubbleText;
  const bold = b.state === "needs" || b.state === "approve";
  let pill = div().absolute().left(0).top(0).w(b.w).h(b.h).flex().items_center().justify_center()
    .gap(Math.round(fs * 0.35)).px(Math.round(fs * 0.75)).rounded(b.h / 2)
    .bg(t.bubble).border(1).border_color(b.state === "needs" ? `${t.bubbleNeeds}55` : b.state === "approve" ? `${t.bubbleApprove}55` : t.bubbleBorder)
    .shadow_sm();
  if (b.glyph) pill = pill.child(div().flex_none().w(Math.round(fs * 1.1)).h(Math.round(fs * 1.2)).child(imageOf(`${ART}/fx/${b.glyph}.svg`)));
  if (b.text) {
    pill = pill.child(div().whitespace_nowrap().text_size(fs).font_family(FONT).text_color(ink)
      .when(bold, (el) => el.font_bold()).when(!bold, (el) => el.font_semibold()).child(b.text));
  }
  const lift = b.lift ?? 0;
  return div().absolute().left(0).top(0).size_full()
    .when(lift > 0, (el) => el.child(div().absolute().left(b.tail + SAY.tailW / 2 - 1).top(b.h - 1).w(2).h(lift + 1).bg(t.bubbleBorder)))
    .child(div().absolute().left(b.tail).top(b.h - 1 + lift).w(SAY.tailW).h(SAY.tailH).opacity(tone === "dark" ? 0.18 : idle ? 0.7 : 1)
      .child(imageOf(`${ART}/fx/say-tail.svg`)))
    .child(pill);
}

const TOKENS = {
  light: {
    stage: "#F7F8FA",
    extWall: "#F3F5F8",
    extSkirt: "#E2E6EE",
    extFloor: "#ECE8E2",
    extSeam: "#D4CEC4",
    surface: "#FFFFFF",
    chip: "#FFFFFFEE",
    chipActive: "#2563EB",
    chipActiveText: "#FFFFFF",
    chipText: "#111827",
    chipMuted: "#667085",
    line: "#E4E7EC",
    hover: "#F1F5F9",
    memo: "#FFFFFF",
    bubble: "#FFFFFF",
    bubbleBorder: "#E4E7EC",
    bubbleText: "#111827",
    bubbleIdle: "#667085B8",
    bubbleNeeds: "#EF4444",
    bubbleApprove: "#D97706",
    accent: "#2563EB",
    sign: "#111827",
    signText: "#FFFFFF",
  },
  dark: {
    stage: "#11141C",
    extWall: "#171D2A",
    extSkirt: "#242C3D",
    extFloor: "#1A202E",
    extSeam: "#2A3448",
    surface: "#181D29",
    chip: "#181D29EE",
    chipActive: "#38BDF8",
    chipActiveText: "#0B1120",
    chipText: "#F1F5F9",
    chipMuted: "#94A3B8",
    line: "#262D3D",
    hover: "#1F2636",
    memo: "#181D29",
    bubble: "#1E2534",
    bubbleBorder: "#2D364A",
    bubbleText: "#F1F5F9",
    bubbleIdle: "#94A3B8B8",
    bubbleNeeds: "#FB7185",
    bubbleApprove: "#FBBF24",
    accent: "#38BDF8",
    sign: "#F1F5F9",
    signText: "#11141C",
  },
};

/** 0° 正交大平层全空间无缝建筑延展层：上方微水泥墙面、2px 踢脚线过渡、下方地板底色与轻柔水平接缝线。 */
export function orthoBackdrop(t, horizonY, H, k, glide = MOVE) {
  const clampedH = Math.max(0, Math.min(H, horizonY));
  const seamStep = Math.max(18, Math.round(24 * k));
  const seams = [];
  for (let i = 1; i <= 4; i++) {
    const y = horizonY + i * seamStep;
    if (y >= H) break;
    if (y <= 0) continue;
    seams.push(
      div().id(`o-ext-seam-${i}`).absolute().left(0).right(0).top(y).h(1)
        .bg(t.extSeam).opacity(0.35)
        .transition("top", glide),
    );
  }
  return div().id("o-ext-backdrop").absolute().left(0).top(0).right(0).bottom(0).overflow_hidden()
    .child(div().id("o-ext-wall").absolute().left(0).top(0).right(0).h(clampedH).bg(t.extWall)
      .transition("height", glide))
    .when(horizonY >= 0 && horizonY <= H + 2, (el) => el.child(
      div().id("o-ext-skirt").absolute().left(0).top(Math.max(0, horizonY - 2)).right(0).h(2).bg(t.extSkirt)
        .transition("top", glide),
    ))
    .child(div().id("o-ext-floor").absolute().left(0).top(clampedH).right(0).bottom(0).bg(t.extFloor)
      .transition("top", glide))
    .children(seams);
}

export const DAYNIGHT_KEY = "studio-cn.daynight";
export const SCENE_TONE_KEY = "studio-cn.scene-tone";
export const DAY_START_HOUR = 6;
export const NIGHT_START_HOUR = 19;

/** 仅控制 3D 现代研发室场景的白天/黑夜，不干扰终端与侧栏主题；未设置时回退到 Herdr 全局 theme() 亮度。 */
export function appearance(now = new Date()) {
  const mode = shared(DAYNIGHT_KEY);
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  if (mode === "auto") {
    const sharedTone = shared(SCENE_TONE_KEY);
    if (arguments.length === 0 && (sharedTone === "light" || sharedTone === "dark")) {
      return sharedTone;
    }
    const d = now instanceof Date ? now : new Date(now);
    const h = d.getHours();
    return h >= DAY_START_HOUR && h < NIGHT_START_HOUR ? "light" : "dark";
  }
  const sharedTone = shared(SCENE_TONE_KEY);
  if (sharedTone === "light" || sharedTone === "dark") return sharedTone;
  const bg = String(theme()?.background ?? "#ffffff").replace("#", "");
  if (bg.length < 6) return "light";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45 ? "dark" : "light";
}

// A preview window's demo copies keep PiP under their own keys: shared values can travel between
// that window and the one in use, and the window in use never reads the demo keys.
export const DEMO_PIP_KEY = "studio-cn.pip.demo";
export function pipOn(demo = false) { return shared(demo ? DEMO_PIP_KEY : PIP_KEY) === true; }
// The office shows only as the PiP: a window overlay (openOverlay, pip.js) that the strip's copy opens.
export function setPip(on, demo = false) {
  setShared(demo ? DEMO_PIP_KEY : PIP_KEY, on);
}

/** The office state of a card item. */
export function officeState(item) {
  if (item.group === "attention") return item.raw?.waitingFor === "permission prompt" ? "approve" : "needs";
  if (item.group === "done") return item.viewed ? "idle" : "done";
  return "working";
}

/** Herdr space of an item (by its terminal), else a key built from its folder. */
export function spaceOf(item, agentList) {
  const agent = item.terminal ? agentList.find((a) => a.address === item.terminal) : null;
  if (agent) {
    const customSpace = String(shared("studio-cn.aliases")?.spaces?.[agent.space] ?? "").trim();
    return { key: `space:${agent.space}`, label: customSpace || agent.space_name };
  }
  const name = item.spot?.repo || String(item.raw?.cwd ?? "").replace(/\/+$/, "").split("/").pop() || "Other";
  return { key: `dir:${name}`, label: name };
}

/** Sessions and spaces in the shape place.layout takes, in rail order. */
export function sceneInput(items, agentList = agents(), spaceList = spaces()) {
  const order = new Map(spaceList.map((s, n) => [`space:${s.id}`, n]));
  const labels = new Map();
  const sessions = items.map((item) => {
    const sp = spaceOf(item, agentList);
    if (!labels.has(sp.key)) labels.set(sp.key, sp.label);
    return { id: item.sessionId, space: sp.key, state: officeState(item), item };
  });
  const keys = [...labels.keys()].sort((a, b) => (order.get(a) ?? 1e6) - (order.get(b) ?? 1e6) || (a < b ? -1 : 1));
  // Herdr spaces keep the rail's colour (their spaces() index); folder-only groups follow them.
  let extra = spaceList.length;
  return { sessions, spaces: keys.map((key) => ({ key, label: labels.get(key), color: order.has(key) ? order.get(key) : extra++ })) };
}

function src(tone, d) {
  if (d.kind === "room") return `${ART}/${tone}/${d.name ?? "room"}.svg`;
  if (d.kind === "person") return `${ART}/${tone}/people-3d-v2/${d.look}-${d.pose}.png`;
  if (d.kind === "fx") return `${ART}/fx/${d.name}.svg`;
  return `${ART}/${tone}/${d.name}.svg`;
}

// 顶栏高度度量：FULL（预留顶部空间）、DOCK（嵌入式右侧/底部超薄停靠栏，reserve 为 0）、MINI（悬浮小窗）。
export const BAND = 52;
export const CHIP_TOP = 18, CHIP_H = 28, CHIP_GAP = 6, BAND_RIGHT = 12;
export const TABS_RESERVE = 12 + 360 + 4 + 8;
const FULL = { band: BAND, chipTop: CHIP_TOP, chipH: CHIP_H, reserve: TABS_RESERVE, right: BAND_RIGHT };
export const DOCK = { band: 36, chipTop: 6, chipH: 24, reserve: 0, right: 6 };
export const MINI = { band: 32, chipTop: 4, chipH: 24, reserve: 6, right: 6 };
// Left to right as drawn; `drop` is the order chips leave a narrow band in (Needs you and Done drop last).
const BAND_CHIPS = [
  { id: "o-overview", w: 84, cw: 54, drop: 3 },
  { id: "o-read", w: 78, cw: 56, drop: 1 },
  { id: "o-search", w: 72, cw: 28, drop: 2 },
  { id: "o-working", w: 88, cw: 72, drop: 4 },
  { id: "o-needs", w: 96, cw: 76, drop: 6 },
  { id: "o-done", w: 78, cw: 62, drop: 5 },
];
const DOCK_OPTIONS = [
  { id: "right", short: "R", label: "Right", tip: "Dock on the right" },
  { id: "bottom", short: "B", label: "Bottom", tip: "Dock on the bottom" },
  { id: "pip", short: "F", label: "Float", tip: "Switch to floating window" },
];
const ORIENT_WORD = { auto: "Auto", portrait: "Portrait", wide: "Wide", landscape: "Landscape" };
const ACTUAL_ORIENT_WORD = { portrait: "Portrait", wide: "Wide", landscape: "Landscape" };
// Keep the search chip visible longer while a query is typed inside the PiP.
const SEARCH_QUERY_DROP = 7;

/** Layout metrics for dock and orientation controls, shared by band() and unit tests. */
export function dockControlLayout(W, orientMode = "auto", actualOrient = "landscape") {
  const compact = W < 420;
  const actualWord = ACTUAL_ORIENT_WORD[actualOrient] ?? "Landscape";
  const segW = compact ? 22 : 44;
  const segGap = 2;
  const segPad = 2;
  const dockW = segPad * 2 + segW * DOCK_OPTIONS.length + segGap * (DOCK_OPTIONS.length - 1);
  const gap = compact ? 4 : 6;
  const orientLabel = orientMode === "auto"
    ? (compact ? "Auto" : `Auto · ${actualWord}`)
    : (ORIENT_WORD[orientMode] ?? "Auto");
  const orientW = compact ? 40 : orientMode === "auto" ? 96 : 64;
  return {
    compact,
    segW,
    segGap,
    segPad,
    dockW,
    gap,
    orientLabel,
    orientW,
    totalW: dockW + gap + orientW,
    actualWord,
  };
}

/** The band's chips for a W px wide view: [{id, x, y, w, h}], right-aligned, widest set that fits in
 *  the room the row leaves. parts: { pages (pages to read), focus (someone is framed), query, mini,
 *  dock, compact } (no pages, no read chip; Overview only while someone is framed),
 *  and reserve, right, top, h, which default to the full office's band (or DOCK/MINI when set). */
export function bandChips(W, parts = {}) {
  const mini = Boolean(parts.mini);
  const dock = Boolean(parts.dock);
  const compact = Boolean(parts.compact);
  const base = mini ? MINI : dock ? DOCK : FULL;
  let list = BAND_CHIPS
    .filter((c) => (c.id !== "o-read" || parts.pages > 0) && (c.id !== "o-overview" || parts.focus))
    .map((c) => ({ ...c, w: compact ? c.cw : c.w }));
  const reserve = parts.reserve ?? base.reserve;
  const right = parts.right ?? base.right;
  const top = parts.top ?? base.chipTop, h = parts.h ?? base.chipH;
  const dropOf = (c) => (c.id === "o-search" && mini && parts.query ? SEARCH_QUERY_DROP : c.drop);
  const room = W - reserve - right;
  const width = (l) => l.reduce((sum, c) => sum + c.w, 0) + CHIP_GAP * Math.max(0, l.length - 1);
  while (list.length > 1 && width(list) > room) {
    const worst = list.reduce((a, c) => (dropOf(c) < dropOf(a) ? c : a));
    list = list.filter((c) => c !== worst);
  }
  // A view too narrow for even one chip right of the tab bar shows none rather than one under the tabs.
  if (width(list) > room) return [];
  let x = W - right - width(list);
  return list.map((c) => {
    const out = { id: c.id, x, y: top, w: c.w, h, compact };
    x += c.w + CHIP_GAP;
    return out;
  });
}

function bandChip(t, tone, c, label, opts = {}) {
  const compact = Boolean(c.compact);
  const active = Boolean(opts.on);
  const iconOnly = c.w <= 34;
  return div().id(c.id).absolute().left(c.x).top(c.y).w(c.w).h(c.h).px(iconOnly ? 0 : compact ? 6 : 9).flex().items_center()
    .justify_center().gap(compact ? 3 : 5).rounded(c.h / 2)
    .bg(active ? t.chipActive : t.chip).border(1)
    .border_color(opts.ring ? stateHex(tone, "approve") : active ? t.chipActive : t.line)
    .when(Boolean(opts.click), (el) => el.cursor_pointer().hover((s) => s.border_color(active ? t.chipActive : t.chipMuted)))
    .when(Boolean(opts.dot), (el) => el.child(div().size(compact ? 6 : 7).flex_none().rounded(4).bg(active ? t.chipActiveText : opts.dot)))
    .child(div().min_w(0).truncate().text_size(11).font_family(FONT).font_semibold()
      .text_color(active ? t.chipActiveText : opts.muted ? t.chipMuted : t.chipText)
      .when(!iconOnly, (el) => el.flex_1())
      .when(iconOnly, (el) => el.flex_none())
      .child(label))
    .when(Boolean(opts.tip), (el) => el.tooltip(opts.tip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(Boolean(opts.click), (el) => el.on_click((_e, cx) => opts.click(cx)));
}

// 顶栏左侧停靠与方向切换胶囊（仅在浮窗与停靠栏可见；父容器不拦截 mouse_down 以保留 PiP 拖拽）。
function dockControlBar(view, t, M, W, orientMode, actualOrient) {
  const dockMode = view.dockMode?.() ?? "right";
  const cfg = dockControlLayout(W, orientMode, actualOrient);
  const startX = M.right;
  const dockSeg = div().id("o-dock-switch").h(M.chipH).px(cfg.segPad).flex().items_center().gap(cfg.segGap)
    .rounded(M.chipH / 2).bg(t.chip).border(1).border_color(t.line)
    .children(DOCK_OPTIONS.map((opt) => {
      const active = dockMode === opt.id;
      return div().id(`o-dock-${opt.id}`).w(cfg.segW).h(M.chipH - 6).flex().items_center().justify_center()
        .rounded((M.chipH - 6) / 2).cursor_pointer()
        .when(active, (el) => el.bg(t.chipActive))
        .when(!active, (el) => el.hover((s) => s.bg(t.hover)))
        .tooltip(opt.tip)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => view.setDockMode?.(opt.id, cx))
        .child(div().whitespace_nowrap().text_size(11).font_family(FONT).font_semibold()
          .text_color(active ? t.chipActiveText : t.chipMuted)
          .child(cfg.compact ? opt.short : opt.label));
    }));
  const modeWord = ORIENT_WORD[orientMode] ?? ORIENT_WORD.auto;
  const orientBtn = div().id("o-orient-btn").w(cfg.orientW).h(M.chipH).flex().items_center().justify_center()
    .rounded(M.chipH / 2).bg(t.chip).border(1).border_color(t.line).cursor_pointer()
    .hover((s) => s.border_color(t.chipMuted))
    .tooltip(`Orientation: ${modeWord} (Active: ${cfg.actualWord} · click to cycle Auto / Portrait / Wide / Landscape)`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => view.cycleOrient?.(cx))
    .child(div().whitespace_nowrap().text_size(11).font_family(FONT).font_semibold().text_color(t.chipText)
      .child(cfg.orientLabel));
  const node = div().id("o-controls").absolute().left(startX).top(M.chipTop).h(M.chipH).flex().items_center().gap(cfg.gap)
    .child(dockSeg)
    .child(orientBtn);
  return { node, reserve: startX + cfg.totalW + 6, compact: cfg.compact };
}

function band(view, t, tone, M, W, counts, focus, opts = {}) {
  const parts = view.bandParts?.() ?? {};
  const pages = parts.pageCount ?? 0;
  const needs = counts.needs + counts.approve;
  const mini = Boolean(opts.mini);
  const dock = Boolean(opts.dock);
  const showControls = mini || dock;
  const orientMode = opts.orientMode ?? view.orientMode?.() ?? "auto";
  const actualOrient = view.activeOrient ?? "landscape";
  const ctrl = showControls ? dockControlBar(view, t, M, W, orientMode, actualOrient) : null;
  const compact = ctrl ? ctrl.compact : false;
  const spec = {
    "o-overview": () => ["← Overview", { tip: "Back to room overview (Esc)", click: (cx) => { view.camFocus = false; cx.notify(); } }],
    "o-read": () => [`${pages} To read`, { tip: `${pages} unread pages: open the oldest one (Tab)`, click: (cx) => view.openPages?.(cx) }],
    "o-search": () => [parts.query || (compact ? "⌕" : "⌕ Find"), { muted: !parts.query, ring: parts.searching, tip: "Find member: type after focusing (never hides others) · Press ? for shortcuts", click: (cx) => view.focusSearch?.(cx) }],
    "o-working": () => [`${STATE_WORD.working} ${counts.working}`, {
      dot: stateHex(tone, "working"),
      on: false,
      tip: `${counts.working} working · click to jump`,
      click: (cx) => view.officeJump?.("working", cx),
    }],
    "o-needs": () => [`${STATE_WORD.needs} ${needs}`, {
      dot: stateHex(tone, "needs"),
      on: false,
      tip: `${needs} waiting for you · click to jump (Space)`,
      click: (cx) => view.officeJump?.("reply", cx),
    }],
    "o-done": () => [`${STATE_WORD.done} ${counts.done}`, {
      dot: stateHex(tone, "done"),
      on: false,
      tip: `${counts.done} done · click to jump (⇧Space)`,
      click: (cx) => view.officeJump?.("done", cx),
    }],
  };
  const chips = bandChips(W, {
    pages,
    focus: Boolean(focus),
    query: parts.query,
    mini,
    dock,
    compact,
    reserve: ctrl ? ctrl.reserve : M.reserve,
    right: M.right,
    top: M.chipTop,
    h: M.chipH,
  }).map((c) => bandChip(t, tone, c, ...spec[c.id]()));
  return ctrl ? [ctrl.node, ...chips] : chips;
}

const BRAND_LOGO = "mods/studio-office/art/brand/momentide-logo.png";
const DEFAULT_BRAND_SIGN = {
  "room-portrait": { cx: 240, cy: 235.48, w: 196, h: 46 },
  "room-wide": { cx: 1454, cy: -58, w: 188, h: 46 },
  room: { cx: 598, cy: -58, w: 184, h: 46 },
};

/** Momentide 公司墙面招牌：置于房间底图之后、所有家具与人物之前，缩放平移与墙体丝滑同步。 */
export function brandSignNode(S, sx, sy, k, t, tone, view, glide = MOVE) {
  const bs = S?.brandSign ?? DEFAULT_BRAND_SIGN[S?.roomSprite] ?? DEFAULT_BRAND_SIGN.room;
  const wx = bs.cx - (S?.room?.[0] ?? 0);
  const wy = bs.cy - (S?.room?.[1] ?? 0);
  const boxW = bs.w * k;
  const boxH = bs.h * k;
  const logoSz = Math.max(16, Math.min(34, Math.round(28 * k)));
  const logoRadius = Math.max(4, Math.round(logoSz * 0.24));
  const titleSz = Math.max(9.5, Math.min(16, 13 * k));
  const subSz = Math.max(7.5, Math.min(11.5, 9 * k));
  const gap = Math.max(4, Math.min(10, Math.round(7 * k)));
  const titleColor = tone === "dark" ? "#F8FAFC" : "#0F172A";
  const subColor = tone === "dark" ? "#FDBA74" : "#EA580C";
  return div().id("o-brand-sign").absolute()
    .left(sx(wx) - boxW / 2).top(sy(wy) - boxH / 2).w(boxW).h(boxH)
    .transition("left", glide).transition("top", glide).transition("width", glide).transition("height", glide)
    .flex().items_center().justify_center().gap(gap)
    .cursor_pointer().tooltip("Momentide · https://momentide.app")
    .on_mouse_down("left", (_e, cx) => cx?.stop_propagation?.())
    .on_click((_e, cx) => { cx?.stop_propagation?.(); view?.openBrandSite?.(cx); })
    .child(div().size(logoSz).flex_none().rounded(logoRadius).overflow_hidden().shadow_sm()
      .child(image(BRAND_LOGO).size_full()))
    .child(div().flex().flex_col().justify_center().min_w(0)
      .child(div().whitespace_nowrap().font_family(FONT).font_bold()
        .text_size(titleSz).line_height(`${Math.round(titleSz * 1.15)}px`).text_color(titleColor)
        .child("Momentide"))
      .child(div().whitespace_nowrap().font_family(FONT).font_semibold()
        .text_size(subSz).line_height(`${Math.round(subSz * 1.15)}px`).text_color(subColor)
        .child("momentide.app")));
}

/**
 * view: StudioOffice 实例 (sel, camFocus, stage, timeText, goTo, grabKeys, ...).
 * items: 当前可见会话列表。mini: 悬浮小窗 (MINI 度量)。dock: 嵌入式右侧/底部停靠栏 (DOCK 度量，reserve=0)。
 * scenes: { landscape, portrait?, wide? }. orientMode: "auto"|"portrait"|"wide"|"landscape".
 */
export function officeView(view, items, now, { mini = false, dock = false, scenes = null, orientMode = "auto", counts: countsOverride = null, workAnimLooks = WORK_ANIM_LOOKS, walkAnimLooks = WALK_ANIM_LOOKS } = {}) {
  const tone = appearance();
  const t = TOKENS[tone];
  const M = mini ? MINI : dock ? DOCK : FULL;
  const W = Math.max(1, view.stage?.w ?? 800), H = Math.max(1, view.stage?.h ?? 300);
  const sceneData = scenes ? resolveScene(orientMode, W, H, scenes) : undefined;
  view.activeOrient = sceneData?.roomSprite === "room-portrait"
    ? "portrait"
    : sceneData?.roomSprite === "room-wide"
      ? "wide"
      : "landscape";
  const input = sceneInput(items);
  // The seat memory lives in shared(), which a preview window's demo copy may share with the
  // window in use: a demo copy keeps out of it, so the two never overwrite each other's seats.
  // 切换场景方向时清空走路缓存，避免跨坐标系引发全员瞬移飞动。
  const sceneKey = sceneData?.roomSprite ?? "room";
  if (view.walkScene && view.walkScene !== sceneKey) {
    view.walks = new Map();
    view.nextWalkEnd = null;
  }
  view.walkScene = sceneKey;

  const L = layout(input.sessions, view.demo ? undefined : seatMemory(), sceneData, { stroll: view.stroll ?? null });
  if (!view.demo) rememberSeats(L.seats);
  const byId = new Map(input.sessions.map((s) => [s.id, s]));
  const selected = view.sel && byId.has(view.sel) ? byId.get(view.sel) : null;
  const focus = view.camFocus && selected ? L.people[selected.id] : null;
  // 概览与聚焦都传递 M.band，确保人物与气泡完整落在超薄顶栏下方不被遮挡。
  const base = camera(W, H, null, L.bounds, { inset: M.band }, sceneData);
  const cam = focus ? camera(W, H, focus, L.bounds, { inset: M.band, at: focusAt(W) }, sceneData) : lookCamera(base, view.look ?? null, L.bounds);
  view.cams = { base, shown: cam, room: L.bounds, W, H };
  const k = W / cam.w;
  const sx = (x) => (x - cam.x) * k, sy = (y) => (y - cam.y) * k;
  const glide = now - (view.lookAt ?? -Infinity) < LOOK.live ? LIVE : MOVE;
  const place = (el, id, x, y, w, h) => el.id(id).absolute().left(sx(x)).top(sy(y)).w(w * k).h(h * k)
    .transition("left", glide).transition("top", glide).transition("width", glide).transition("height", glide);

  // A person's halo, shadow and bubble travel with them, so they are drawn in the person's slots.
  const isWorn = (d) => d.kind === "fx" && Boolean(d.id) && (d.name === "halo" || d.name === "shadow" || d.name.startsWith("bubble"));
  const worn = new Map();
  for (const d of L.drawables) {
    if (!isWorn(d)) continue;
    if (!worn.has(d.id)) worn.set(d.id, {});
    if (d.name === "halo" || d.name === "shadow") worn.get(d.id)[d.name] = d;
  }
  view.walks ??= new Map();
  // 预计算各人物走路状态，并追踪是否存在需要播放原生双帧工作动画的已落座 working 同事。
  const walkStates = new Map();
  let nextWalkEnd = null;
  let hasActiveWorkAnim = false;
  let hasActiveWalkAnim = false;
  let hasActiveRunAnim = false;
  const animSet = workAnimLooks instanceof Set ? workAnimLooks : WORK_ANIM_LOOKS;
  const walkAnimSet = walkAnimLooks instanceof Set ? walkAnimLooks : WALK_ANIM_LOOKS;
  for (const d of L.drawables) {
    if (d.kind !== "person") continue;
    const state = byId.get(d.id)?.state ?? "idle";
    const rec = stepWalk(view.walks.get(d.id), d.feet, now, state);
    view.walks.set(d.id, rec);
    const endAt = rec.at + rec.ms;
    const moving = now < endAt;
    if (moving && (nextWalkEnd === null || endAt < nextWalkEnd)) nextWalkEnd = endAt;
    walkStates.set(d.id, { rec, endAt, moving });
  }

  const bobPx = Math.max(4.5, Math.min(9.5, WALK.bob * k));
  const swayPx = Math.max(1.5, Math.min(3.8, WALK.sway * k));
  const workPhase = view.workPhase ? 1 : 0;
  const walkPhase = view.walkPhase ? 1 : 0;
  const runPhase = view.runPhase ? 1 : 0;
  const scene = [], says = [];
  let signInserted = false;
  L.drawables.forEach((d) => {
    if (isWorn(d)) return;
    const id = d.kind === "person"
      ? `op-${d.id}`
      : d.kind === "fx" && d.id
        ? `of-${d.name}-${d.id}`
        : `od-${d.uid ?? `${d.name}-${Math.round(d.x)}-${Math.round(d.y)}`}`;
    if (d.kind !== "person") {
      const isScreenOn = d.kind === "sprite" && d.name === "screen-on";
      let content = div().size_full().child(imageOf(src(tone, d)));
      if (isScreenOn) {
        let h = 0;
        for (const ch of String(d.uid ?? id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        // 保持外层 od-screen-* 坐标与 uid 纹丝不动，仅让屏幕内光晕做柔和刷新脉动。
        content = content.loop("opacity", { from: 0.72, to: 1.0, period: 780 + (h % 3) * 170, easing: "ease-in-out" });
      }
      scene.push(place(div(), id, d.x, d.y, d.w, d.h).child(content));
      if (d.kind === "room" && !signInserted) {
        scene.push(brandSignNode(sceneData, sx, sy, k, t, tone, view, glide));
        signInserted = true;
      }
      return;
    }
    const s = byId.get(d.id);
    const { rec, endAt, moving } = walkStates.get(d.id);
    const go = moving ? { duration: Math.max(120, endAt - now), easing: "ease-in-out" } : glide;
    // 移动中直接显示走路槽（stand + 上下弹跳 + 左右摆步 + 阴影呼吸），隐藏目标槽；
    // 到达终点后由到达定时器触发刷新：走路槽淡出并立即卸载 loop，目标槽平滑淡入定格。
    const fade = moving
      ? { duration: 60, easing: "ease-out" }
      : { duration: WALK.fade, easing: "ease-in-out" };
    const bubbleFade = { duration: WALK.fade, easing: "ease-in-out" };
    const g = worn.get(d.id) ?? {};
    const accent = stateHex(tone, "working");
    const badgeBg = tone === "dark" ? "#181D29E8" : "#FFFFFFE8";
    // Halo and shadow sit at the feet, placed against the person's own box.
    const under = (f, fid, pulse = false, pulsePeriod = WALK.step) => div().id(fid).absolute().left((f.x - d.x) * k).top((f.y - d.y) * k).w(f.w * k).h(f.h * k)
      .when(pulse, (el) => el.loop("opacity", { from: 0.78, to: 0.36, period: pulsePeriod, easing: "ease-in-out" }))
      .child(imageOf(src(tone, f)));
    const hasWalkFrames = walkAnimSet.has(d.look);
    const looks = [0, 1].map((slot) => {
      const current = slot === rec.slot;
      const isWalkSlot = !current;
      // 另一槽专用于步行（到达后保留用于淡出过渡）。
      const look = current
        ? { pose: d.pose, halo: g.halo, shadow: g.shadow }
        : rec.at > -Infinity
          ? { pose: "stand", shadow: shadowBox(d.feet, sceneData) }
          : null;
      const slotVisible = isWalkSlot ? moving : !moving;
      const bobbing = isWalkSlot && moving;
      const useWalkFrames = bobbing && hasWalkFrames;
      const isWalkFadeOut = isWalkSlot && !moving && rec.at > -Infinity && hasWalkFrames;
      const dir = rec.dir ?? "down";
      const isRun = rec.gait === "run";
      const gaitCfg = isRun ? GAIT.run : GAIT.walk;
      const gaitBobPx = Math.max(gaitCfg.bobMin, Math.min(gaitCfg.bobMax, gaitCfg.bobK * k));
      if (useWalkFrames) {
        if (isRun) hasActiveRunAnim = true;
        else hasActiveWalkAnim = true;
      }
      const isWorking = current && !moving && s.state === "working";
      const useWorkFrames = isWorking && (d.pose === "sit" || d.pose === "back") && animSet.has(d.look);
      if (useWorkFrames) hasActiveWorkAnim = true;
      const isSipping = current && !moving && d.pose === "cup";
      let body = div().id(`op-${d.id}-p${slot}`).absolute().left(0).top(0).size_full();
      if (useWorkFrames) {
        // 原生 3D 双帧工作动画：头与身体稳稳不动，按角色奇偶错峰硬切 a/b 两帧（严格互斥零重影）。
        const showB = ((workPhase + d.look) % 2) === 1;
        body = body
          .child(div().id(`op-${d.id}-wa-${slot}`).absolute().left(0).top(0).size_full()
            .opacity(showB ? 0 : 1)
            .child(imageOf(workFrameSrc(tone, d.look, d.pose, "a"))))
          .child(div().id(`op-${d.id}-wb-${slot}`).absolute().left(0).top(0).size_full()
            .opacity(showB ? 1 : 0)
            .child(imageOf(workFrameSrc(tone, d.look, d.pose, "b"))));
      } else if (useWalkFrames) {
        // 原生 3D 四向双帧走/跑动画：按角色奇偶错峰硬切 a/b 两帧（严格互斥零重影）。
        const phase = isRun ? runPhase : walkPhase;
        const showWalkB = ((phase + d.look) % 2) === 1;
        body = body
          .child(div().id(`op-${d.id}-wka-${slot}`).absolute().left(0).top(0).size_full()
            .opacity(showWalkB ? 0 : 1)
            .child(imageOf(walkFrameSrc(tone, d.look, dir, "a"))))
          .child(div().id(`op-${d.id}-wkb-${slot}`).absolute().left(0).top(0).size_full()
            .opacity(showWalkB ? 1 : 0)
            .child(imageOf(walkFrameSrc(tone, d.look, dir, "b"))));
      } else if (isWalkFadeOut) {
        // 到达终点后走路槽淡出时停在对应朝向的 walk-${dir}-a，立即卸载步态 loop 避免闪回 stand。
        body = body.child(imageOf(walkFrameSrc(tone, d.look, dir, "a")));
      } else if (look) {
        body = body.child(imageOf(src(tone, { ...d, pose: look.pose })));
      }
      if (useWalkFrames) {
        // 腿脚和手臂已在真迈步/小跑，仅保留对应步态节奏的克制微弹（无夸张左右 sway）。
        body = body.loop("top", { from: 0, to: -gaitBobPx, period: gaitCfg.step, easing: "ease-in-out" });
      } else if (bobbing) {
        // 未就绪角色兼容回退：外层垂直小步弹跳，内嵌左右微摆（周期 2 倍）。
        body = div().id(`op-${d.id}-sway${slot}`).absolute().left(0).top(0).size_full()
          .loop("left", { from: -swayPx, to: swayPx, period: WALK.step * 2, easing: "ease-in-out" })
          .child(body.loop("top", { from: 0, to: -bobPx, period: WALK.step, easing: "ease-in-out" }));
      } else if (current && !moving && s.state === "needs") {
        // 等你回的同事轻柔招手上下跳动。
        body = body.loop("top", { from: 0, to: -Math.max(2.2, 2.8 * k), period: 700, easing: "ease-in-out" });
      } else if (isSipping) {
        // 茶水间坐着喝咖啡/奶茶摸鱼，舒缓惬意慢摇，与工位沉稳敲代码形成动静反差。
        body = body.loop("top", { from: 0, to: -Math.max(1.0, 1.4 * k), period: 2200, easing: "ease-in-out" });
      }
      let el = div().id(`op-${d.id}-s${slot}`).absolute().left(0).top(0).size_full()
        .opacity(slotVisible ? 1 : 0).transition("opacity", fade);
      if (look?.halo) el = el.child(under(look.halo, `op-${d.id}-h${slot}`, false));
      if (look?.shadow) el = el.child(under(look.shadow, `op-${d.id}-w${slot}`, bobbing, useWalkFrames ? gaitCfg.step : WALK.step));
      el = el.child(body);
      if (isWorking) {
        // 极简微缩右肩三点输入脉冲微章（克制不抢镜，不遮脸不挡气泡）。
        const dotSize = Math.max(2.2, Math.min(3.2, 2.7 * k));
        const dotLift = Math.max(1.2, Math.min(2.2, 1.8 * k));
        const dotGap = Math.max(1.5, Math.round(2.0 * k));
        const padX = Math.max(2.5, Math.round(3.2 * k));
        const pillH = Math.max(8, Math.round(9.5 * k));
        const pillW = Math.round(padX * 2 + dotSize * 3 + dotGap * 2);
        const periods = [420, 540, 660];
        el = el.child(
          div().id(`op-${d.id}-typing${slot}`).absolute()
            .left(Math.round(d.w * k * 0.69))
            .top(Math.round(d.h * k * 0.14))
            .w(pillW).h(pillH).px(padX)
            .flex().items_center().justify_center().gap(dotGap)
            .rounded(pillH / 2).bg(badgeBg).border(1).border_color(`${accent}66`).shadow_sm()
            .children(periods.map((period, idx) => (
              div().id(`op-${d.id}-tdot-${slot}-${idx}`).relative().top(0).size(dotSize).flex_none()
                .rounded_full().bg(accent)
                .loop("top", { from: 0, to: -dotLift, period, easing: "ease-in-out" })
                .loop("opacity", { from: 0.42, to: 1.0, period, easing: "ease-in-out" })
            ))),
        );
      }
      return el;
    });
    // Bubbles go after the scene and its zone plates (see below for a framed view), placed and
    // stacked once everyone is known.
    const quiet = focus && selected?.id === d.id;
    const at = L.people[d.id]?.say ?? [d.x + d.w / 2, d.y];
    const activeSlot = moving ? 1 - rec.slot : rec.slot;
    says.push({ id: d.id, state: quiet ? null : s.state, text: sayLine(s.item), tip: [sx(at[0]), sy(at[1])], slot: activeSlot, go, fade: bubbleFade });
    const el = div().id(id).absolute().left(sx(d.x)).top(sy(d.y)).w(d.w * k).h(d.h * k)
      .transition("left", go).transition("top", go).transition("width", glide).transition("height", glide)
      .child(looks[0]).child(looks[1])
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); view.openLinks(`card-${s.id}`, cx); })
      .on_click((_e, cx) => view.clickPerson(s.item, cx))
      .on_hover((on, cx) => hoverPerson(view, s.id, on, cx))
      .tooltip(personTip(s.item, input.spaces.find((sp) => sp.key === s.space)?.label, s.state));
    scene.push(el);
  });
  if (!signInserted) {
    scene.unshift(brandSignNode(sceneData, sx, sy, k, t, tone, view, glide));
  }
  view.nextWalkEnd = nextWalkEnd;
  view.hasActiveWorkAnim = hasActiveWorkAnim;
  view.hasActiveWalkAnim = hasActiveWalkAnim;
  view.hasActiveRunAnim = hasActiveRunAnim;
  const bubbles = sayLayer(view, says, W, H, k, M.band, t, tone);
  // Bubbles go over the zone plates, so a plate never covers what someone says; while someone is
  // framed they stay in the scene, under the spotlight that dims everyone else.
  if (focus) scene.push(...bubbles);
  // A session that leaves is forgotten, so coming back it is placed, not walked in from where it was.
  for (const id of view.walks.keys()) if (!byId.has(id)) view.walks.delete(id);

  if (focus) {
    const r = 1000;
    scene.push(place(div(), "o-spot", focus.head[0] - r, focus.head[1] + 20 - r, 2 * r, 2 * r)
      .child(div().size_full().child(imageOf(`${ART}/fx/spot-${tone}.svg`))));
  }

  // A plate on a thin post: the plate's bottom centre sits on the post's top. The two zone plates
  // keep inside the camera, zoomed in or not, and slide (dx) so the plate hangs beside its post.
  const signs = signPlates(L.signs, k, cam).map((g) => div().id(`os-${g.label}-${g.n}`).absolute().left(sx(g.x)).top(sy(g.y) - g.h)
    .transition("left", glide).transition("top", glide)
    .child(div().absolute().left(-1).top(g.h - 1).w(2).h(g.post + 1).rounded(1).bg(t.sign))
    .child(div().relative().left(g.dx - 200).w(400).flex().justify_center()
      .child(div().h(g.h).px(g.fs * 0.75).flex().items_center().gap(5).rounded(g.h / 2).bg(t.sign).shadow_sm()
        .child(div().whitespace_nowrap().text_size(g.fs).font_family(FONT).font_weight(900).text_color(t.signText)
          .child(g.text)))));

  const counts = countsOverride ?? view.allCounts ?? (() => {
    const out = { working: 0, needs: 0, approve: 0, done: 0 };
    for (const s of input.sessions) if (s.state in out) out[s.state]++;
    return out;
  })();

  // In the PiP only the band moves the window, so its move cursor and tip live there (the scene
  // root keeps the default arrow over the room); a press on it is not stopped, so Herdr drags.
  const chrome = mini
    ? [div().id("o-pip-bar").absolute().left(0).top(0).right(0).h(M.band).cursor_move().tooltip("Drag to move floating window")]
    : [];
  chrome.push(...band(view, t, tone, M, W, counts, focus, { mini, dock, orientMode }));
  if (L.hidden > 0) {
    chrome.push(div().id("o-hidden").absolute().left(10).bottom(8).h(22).px(9).flex().items_center().rounded(11).bg(t.chip)
      .border(1).border_color(t.line).text_size(11).font_family(FONT).font_semibold().text_color(t.chipMuted)
      .child(`+${L.hidden} more in lobby`));
  }
  if (view.err) {
    chrome.push(div().id("o-scan-err").absolute().left(10).bottom(L.hidden > 0 ? 34 : 8).h(24).px(9).flex().items_center().gap(6)
      .rounded(12).bg(t.chip).border(1).border_color(`${stateHex(tone, "needs")}66`).shadow_sm()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(div().max_w(Math.max(120, W - 110)).truncate().text_size(11).font_family(FONT).text_color(stateHex(tone, "needs")).child(view.err))
      .child(div().id("o-scan-retry").px(6).h(18).flex().items_center().rounded(9).cursor_pointer()
        .bg(t.hover).hover((s) => s.bg(t.line))
        .text_size(10).font_family(FONT).font_semibold().text_color(t.chipText)
        .on_click((_e, cx) => { view.requestScan?.(); cx.notify(); })
        .child("Retry")));
  }
  if (focus) {
    const spaceLabel = input.spaces.find((sp) => sp.key === selected.space)?.label ?? null;
    chrome.push(memo(view, t, tone, selected, focus, sx, sy, W, H, now, M.band, spaceLabel));
  }
  if (!input.sessions.length) {
    chrome.push(div().id("o-empty").absolute().left(0).right(0).bottom(14).flex().justify_center()
      .child(div().px(12).h(26).flex().items_center().rounded(13).bg(t.chip).border(1).border_color(t.line)
        .text_size(12).font_family(FONT).font_semibold().text_color(t.chipMuted).child(view.emptyMessage?.() ?? "All quiet in the studio")));
  }

  const isOrtho = sceneData?.proj?.azimuth === 0;
  const backdrop = isOrtho ? [orthoBackdrop(t, roomHorizonY(cam, k, sceneData), H, k, glide)] : [];

  // Pinch and ⌘ + scroll zoom about the pointer, and dragging the room moves the view, here and in
  // PiP. A press in the PiP's band is Herdr's own drag of the window, so it is not stopped and does
  // not start a pan; every other press of the PiP's scene stops before Herdr and pans the room.
  return div().id(mini ? "office-pip" : "office-stage").relative().size_full().overflow_hidden().bg(isOrtho ? t.extFloor : t.stage)
    .when(mini, (el) => el.cursor_default())
    .on_pinch((e, cx) => zoomGesture(view, pinchFactor(e), e, cx))
    .on_scroll_wheel((e, cx) => zoomGesture(view, wheelFactor(e), e, cx))
    .on_mouse_down("left", (e, cx) => {
      if (mini) {
        if (inBand(e, appZoom())) return;
        cx.stop_propagation();
        view.grabKeys?.(cx);
      }
      panStart(view, e, cx);
    })
    .on_mouse_move((e, cx) => panMove(view, e, cx))
    .on_mouse_up("left", () => panEnd(view))
    .on_hover((hovered) => { if (!hovered) panEnd(view); })
    .on_click((_e, cx) => {
      // The release that ends a drag is no click.
      if (view.panMoved) { view.panMoved = false; return; }
      if (view.camFocus) { view.camFocus = false; cx.notify(); }
    })
    .children(backdrop).children(scene).children(signs).children(focus ? [] : bubbles).children(chrome);
}

// Pointer positions arrive in on-screen px, which carry the app's zoom; the stage is measured without it.
function appZoom() {
  const z = Number(settings()?.zoom);
  return z > 0 ? z : 1;
}

/** True when a press on the PiP's scene landed in its top band: Herdr's own window drag takes it,
 *  so the scene neither stops it nor starts a pan. `local_position` missing is no band. */
export function inBand(event, zoom = 1, band = MINI.band) {
  const p = event?.local_position;
  if (!p || !Number.isFinite(p.y)) return false;
  const z = Number(zoom) > 0 ? Number(zoom) : 1;
  return p.y < band * z;
}

// A look change that starts on a focus frame starts from that frame, and the frame gives way to it.
function fromShown(view) {
  if (!view.camFocus) return null;
  view.camFocus = false;
  return view.cams?.shown ?? null;
}

/** A pinch or ⌘ + scroll step: no factor (a wheel without ⌘) passes the event on untouched. */
export function zoomGesture(view, factor, event, cx) {
  const c = view.cams;
  if (factor == null || !c) return false;
  const z = appZoom(), p = event?.local_position;
  const at = p && Number.isFinite(p.x) && Number.isFinite(p.y) ? [p.x / z, p.y / z] : null;
  const from = fromShown(view);
  view.look = zoomAt(from ? null : view.look ?? null, c.base, c.room, c.W, c.H, factor, at, from);
  view.lookAt = Date.now();
  cx?.stop_propagation?.();
  cx?.notify?.();
  return true;
}

/** The view commands (studio-cn.zoom_in / zoom_out / zoom_reset / pan_<dir>): true when it was one. */
export function lookCommand(view, command) {
  const c = view.cams;
  if (!c) return false;
  if (command === "zoom_reset") { view.look = null; view.lookAt = null; return true; }
  if (command === "zoom_in" || command === "zoom_out") {
    const f = command === "zoom_in" ? LOOK.step : 1 / LOOK.step;
    const from = fromShown(view);
    view.look = zoomAt(from ? null : view.look ?? null, c.base, c.room, c.W, c.H, f, null, from);
    view.lookAt = null;
    return true;
  }
  const dir = /^pan_(left|right|up|down)$/.exec(command)?.[1];
  if (!dir) return false;
  const from = fromShown(view);
  view.look = panStep(from ? null : view.look ?? null, c.base, c.room, dir, from);
  view.lookAt = null;
  return true;
}

/** A press on the room: a double-click there gives the default view back; otherwise a drag may start. */
export function panStart(view, event, cx) {
  view.panMoved = false;
  if (Number(event?.click_count) >= 2) {
    view.pan = null;
    if (view.look) { view.look = null; view.lookAt = null; cx?.notify?.(); }
    return;
  }
  const p = event?.position;
  view.pan = p ? { from: [p.x, p.y], look: view.camFocus ? null : view.look ?? null, cam: view.cams?.shown ?? null, moved: false } : null;
}

export function panMove(view, event, cx) {
  const pan = view.pan, c = view.cams, p = event?.position;
  if (!pan || !c || !p) return;
  const z = appZoom();
  const dx = (p.x - pan.from[0]) / z, dy = (p.y - pan.from[1]) / z;
  if (!pan.moved) {
    if (Math.hypot(dx, dy) < LOOK.drag) return;
    pan.moved = true;
    view.panMoved = true;
    if (view.camFocus) view.camFocus = false;
  }
  view.look = panBy(pan.look, c.base, c.room, c.W, dx, dy, pan.cam);
  view.lookAt = Date.now();
  cx?.notify?.();
}

// Herdr delivers mouse moves only over the element, so leaving it ends the drag where it got to.
export function panEnd(view) { view.pan = null; }

/** The memo card's width in a `W` px wide view. */
export function memoWidth(W) {
  if (W < 420) return Math.max(180, Math.min(280, W - 24));
  return Math.min(300, Math.max(220, W * 0.26));
}

/** The fraction of a `W` px wide view the framed head sits at: 0.5 on narrow panes (memo docks
 *  above/below centered), 0.36 while the memo card fits right of a head there, else shifted left. */
export function focusAt(W) {
  if (W < 420) return 0.5;
  const w = memoWidth(W);
  return 0.36 * W + 46 + w <= W - 10 ? 0.36 : Math.max(30 / W, (W - 10 - w - 46) / W);
}

export function memoSummary(item, state) {
  if (!item) return "";
  const reply = sayMessage(item.replyTail);
  const last = sayMessage(item.lastSentence);
  const topic = item.topic && item.topic !== item.title ? item.topic : "";
  if (state === "needs" || state === "approve") {
    return item.answer || reply || last || (state === "approve" ? "Waiting for approval" : "Waiting for your reply");
  }
  if (state === "working") {
    return item.nowLine || sayMessage(item.raw?.currentAction) || last || topic || "Working on task...";
  }
  if (state === "done") {
    return reply || last || topic || "Done — click to open terminal";
  }
  return reply || last || item.nowLine || "Idle & standing by";
}

/** 计算 Memo 备忘卡片屏幕位置：优先右/左侧；极扁底部压缩卡片高度防溢出；窄屏居中于人物上/下方避让顶栏。 */
export function memoRect(headX, headY, W, H, bandTop = BAND) {
  const flatBottom = H < 280;
  const cardH = flatBottom ? Math.min(148, Math.max(108, H - bandTop - 10)) : 178;
  const w = Math.min(memoWidth(W), Math.max(120, W - 16));
  const minTop = bandTop + 4;
  const maxTop = Math.max(minTop, H - cardH - 6);
  const clampTop = (t) => Math.max(minTop, Math.min(t, maxTop));
  const gapX = flatBottom ? 40 : 46;
  if (headX + gapX + w <= W - 8) {
    return { left: headX + gapX, top: clampTop(headY - (flatBottom ? cardH / 2 : 30)), w, h: cardH, placement: "right" };
  }
  if (headX - gapX - w >= 8) {
    return { left: headX - gapX - w, top: clampTop(headY - (flatBottom ? cardH / 2 : 30)), w, h: cardH, placement: "left" };
  }
  const left = Math.max(8, Math.min(W - w - 8, Math.round((W - w) / 2)));
  if (flatBottom) {
    const placeRight = headX < W / 2;
    return {
      left: placeRight ? Math.max(8, W - w - 8) : 8,
      top: clampTop(Math.round((bandTop + H - cardH) / 2)),
      w,
      h: cardH,
      placement: placeRight ? "right" : "left",
    };
  }
  const belowTop = headY + 62;
  if (belowTop + cardH <= H - 8) {
    return { left, top: Math.max(minTop, belowTop), w, h: cardH, placement: "bottom" };
  }
  const aboveTop = headY - 34 - cardH;
  if (aboveTop >= minTop) {
    return { left, top: aboveTop, w, h: cardH, placement: "top" };
  }
  return { left, top: clampTop(belowTop), w, h: cardH, placement: "center" };
}

function memo(view, t, tone, s, focus, sx, sy, W, H, now, bandTop = BAND, spaceLabel = null) {
  const item = s.item, state = s.state;
  const flatBottom = H < 280;
  const { left, top, w, h } = memoRect(sx(focus.head[0]), sy(focus.head[1]), W, H, bandTop);
  const dotColor = stateHex(tone, state);
  const message = memoSummary(item, state);
  const prog = item.programName ?? item.agent?.program?.name ?? item.raw?.agent ?? item.agent?.app ?? null;
  const rawSpace = spaceLabel && spaceLabel !== "Other" ? spaceLabel : (item.place || item.spot?.label || spaceLabel);
  const metaLine = [rawSpace, prog].filter(Boolean).join(" · ");
  const hasSteps = Boolean(item.steps?.length > 0);
  const expanded = Boolean(hasSteps && view.expanded?.has(item.sessionId));
  const steps = expanded ? view.visibleSteps(item) : [];
  const showLinks = Boolean(view.hasCardActions?.(item));
  const showAck = state === "done" || item.bucket === "stall";
  const accentText = tone === "dark" ? "#0B1120" : "#FFFFFF";
  const glyph = { done: ["✓", stateHex(tone, "done")], blocked: ["!", stateHex(tone, "needs")], now: ["•", stateHex(tone, "working")], side: ["•", stateHex(tone, "working")] };
  const stopLeft = (_e, cx) => cx?.stop_propagation?.();
  return div().id("o-memo").absolute().left(left).top(top).w(w).max_h(h).overflow_hidden()
    .p(flatBottom ? 8 : 11).flex().flex_col().gap(flatBottom ? 3 : 5).rounded(10)
    .bg(t.memo).border(1).border_color(t.line).shadow_md()
    .on_mouse_down("left", stopLeft)
    .child(div().flex().items_center().gap(6).flex_none()
      .child(div().size(7).rounded(4).bg(dotColor))
      .child(div().text_size(11).font_family(FONT).font_semibold().text_color(dotColor).child(STATE_WORD[state]))
      .child(div().flex_1())
      .child(div().text_size(10).font_family(FONT).text_color(t.chipMuted).child(view.timeText(item, now) ?? ""))
      .child(div().id("o-memo-close").size(18).flex().items_center().justify_center().rounded(5).cursor_pointer()
        .hover((el) => el.bg(t.hover))
        .text_size(11).font_family(FONT).font_semibold().text_color(t.chipMuted)
        .on_mouse_down("left", stopLeft)
        .on_click((_e, cx) => { cx?.stop_propagation?.(); view.closeMemo?.(cx); })
        .tooltip("Close (Esc)")
        .child("✕")))
    .when(Boolean(metaLine), (el) => el.child(div().text_size(10).font_family(FONT).text_color(t.chipMuted)
      .truncate().child(metaLine)))
    .child(div().text_size(flatBottom ? 12 : 13).font_family(FONT).font_semibold().text_color(t.chipText)
      .line_height(flatBottom ? "16px" : "18px").max_h(flatBottom ? 18 : 36).overflow_hidden().child(item.title))
    .when(Boolean(message) && message !== item.title, (el) => el.child(div().text_size(flatBottom ? 11 : 12).font_family(FONT)
      .text_color(t.chipMuted).line_height("15px").max_h(flatBottom ? 30 : 45).overflow_hidden().child(message)))
    .children(steps.map((step, n) => {
      const [g, c] = glyph[step.state] ?? ["○", t.chipMuted];
      return div().id(`o-step-${n}`).flex().items_center().gap(6).min_w(0)
        .child(div().w(12).flex_none().text_size(11).font_family(FONT).font_bold().text_color(c).child(g))
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_family(FONT)
          .text_color(step.state === "done" ? t.chipMuted : t.chipText).child(step.label));
    }))
    .when(hasSteps, (el) => el.child(div().id("o-memo-steps-toggle").flex_none().px(5).py(2).rounded(5).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .text_size(10).font_family(FONT).font_semibold().text_color(t.chipMuted)
      .on_mouse_down("left", stopLeft)
      .on_click((_e, cx) => { cx?.stop_propagation?.(); view.toggleSteps?.(item, cx); })
      .child(expanded ? "Collapse steps" : `${item.steps.length} steps · Expand`)))
    .child(div().flex().items_center().gap(6).pt(flatBottom ? 1 : 3).flex_none()
      .child(div().id("o-memo-open").px(7).py(3).rounded(6).cursor_pointer()
        .bg(t.accent).hover((st) => st.opacity(0.9))
        .text_size(10).font_family(FONT).font_semibold().text_color(accentText)
        .on_mouse_down("left", stopLeft)
        .on_click((_e, cx) => { cx?.stop_propagation?.(); view.goTo?.(item, cx); cx?.notify?.(); })
        .child("↩ Open"))
      .when(showLinks, (el) => el.child(div().id("o-memo-links").px(7).py(3).rounded(6).cursor_pointer()
        .bg(t.hover).border(1).border_color(t.line).hover((st) => st.bg(t.line))
        .text_size(10).font_family(FONT).font_semibold().text_color(t.chipText)
        .on_mouse_down("left", stopLeft)
        .on_click((_e, cx) => { cx?.stop_propagation?.(); view.openLinks?.(`card-${item.sessionId}`, cx); })
        .child("⌘↩ Links")))
      .when(showAck, (el) => el.child(div().id("o-memo-ack").px(7).py(3).rounded(6).cursor_pointer()
        .bg(t.hover).border(1).border_color(t.line).hover((st) => st.bg(t.line))
        .text_size(10).font_family(FONT).font_semibold().text_color(t.chipText)
        .on_mouse_down("left", stopLeft)
        .on_click((_e, cx) => { cx?.stop_propagation?.(); view.acknowledge?.(item, cx); view.camFocus = false; cx?.notify?.(); })
        .child("⌫ Mark read"))));
}

const FENCE = /^\s*(?:```|~~~)/;
const LEAD_IN = [
  // Filler words go only with their comma ("OK, ..."), so "Next release ..." keeps its "Next".
  /^(?:ok(?:ay)?|alright|so|next|first|then)[,.!:]\s+/i,
  /^now,?\s+/i,
  /^(?:let me|let's|let us|i'll|i will|i'm going to|i am going to|going to)\s+/i,
  /^(?:이제|먼저|그럼|그러면|다음으로|우선)\s+/,
  /^(?:好的|好啊|行|没问题|收到|了解|明白|首先|其次|接下来|然后|现在|下面|那么|顺便|另外)[，,、!！:：\s]+/,
  /^(?:让我先|让我来|我先|我来|现在我来|接下来我来|正在为你|帮你先)\s*/,
];
const LINE_LEAD = [/^#{1,6}\s+/, /^>\s*/, /^[-*+•]\s+/, /^\d+[.)]\s+/];

/** One bubble line from the session's raw message text: fenced code, markdown marks, bare URLs and a
 *  spoken lead-in ("Let me", "이제") are dropped, a link keeps its label and a file path its last part,
 *  so the line reads as what it said. Length is left to sayText. */
export function sayMessage(text) {
  if (typeof text !== "string" || !text.trim()) return "";
  const kept = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) { fenced = !fenced; continue; }
    if (!fenced) kept.push(line);
  }
  let out = kept.join("\n").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // A bare URL goes with the space before it; brackets, quotes and punctuation after it stay.
    .replace(/\s*https?:\/\/[^\s)\]>"'`]*[^\s)\]>"'`.,;:!?]/g, "");
  // A path keeps its last part: a word with two or more slashes that starts with /, ~/, ./ or ../, or
  // ends in a file name (an extension that starts with a letter, maybe with :line or :line:col). Brackets, quotes and punctuation
  // around it stay. "2026/11/20", "CI/CD/build", "1/2/3.5" and "...and/or/so" are not paths.
  out = out.replace(/\S+/g, (word) => {
    const [, lead, core, trail] = word.match(/^([`'"(\[<]*)(.*?)([`'")\]>.,;:!?]*)$/);
    const parts = core.split("/");
    const named = parts.filter(Boolean);
    const path = /^(?:\/|~\/|\.\.?\/)/.test(core) || /\.[A-Za-z][A-Za-z0-9]*(?::\d+){0,2}$/.test(parts.at(-1));
    return parts.length > 2 && named.length && path ? lead + named.at(-1) + trail : word;
  });
  const lines = [];
  for (const line of out.split("\n")) {
    if (/^[\s|:-]+$/.test(line) && /[|:-]/.test(line)) continue;
    let stripped = line.replace(/\|/g, " ");
    for (const re of LINE_LEAD) stripped = stripped.replace(re, "");
    lines.push(stripped);
  }
  out = lines.join(" ").replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|\s)([*_])(\S(?:.*?\S)?)\2(?=$|\s|[.,;:!?)])/g, "$1$3")
    .replace(/\s+/g, " ").trim();
  let led = false;
  for (;;) {
    const re = LEAD_IN.find((r) => r.test(out));
    if (!re) break;
    const rest = out.replace(re, "");
    if (!rest.trim()) break;
    out = rest;
    led = true;
  }
  if (led) out = out.replace(/^[a-z]/, (ch) => ch.toUpperCase());
  return out;
}

/** What a person says: the last thing the session said, the last sentence of its last message;
 *  while working with no message, the tool it is running; else its topic, else its title. */
export function sayLine(item) {
  return sayMessage(item?.lastSentence) || sayMessage(item?.replyTail)
    || (item?.group === "working" ? sayMessage(item?.raw?.currentAction) : "")
    || item?.topic || item?.title || "";
}

// The pointer on a person or their bubble brings that bubble to full strength on top.
function hoverPerson(view, id, on, cx) {
  const was = view.hovered ?? null;
  if (on) view.hovered = id;
  else if (view.hovered === id) view.hovered = null;
  if ((view.hovered ?? null) !== was) cx.notify();
}

/** The office's speech bubbles, two slots a person like the glyph bubbles: the current slot shows
 *  the bubble (fading in on arrival after a walk), the other stays empty. People without a bubble
 *  keep their empty slots, so a bubble that comes later fades in instead of popping. */
function sayLayer(view, says, W, H, k, top = BAND, t = TOKENS.light, tone = "light") {
  const boxes = sayBoxes(says, { W, H, k, top, hovered: view.hovered ?? null });
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const spec = new Map(says.map((sp) => [sp.id, sp]));
  const order = [...says.filter((sp) => !byId.has(sp.id)).map((sp) => sp.id), ...boxes.map((b) => b.id)];
  const out = [];
  for (const id of order) {
    const sp = spec.get(id), b = byId.get(id);
    for (const slot of [0, 1]) {
      const on = Boolean(b) && slot === sp.slot;
      let el = div().id(`ob-${id}-${slot}`).absolute().left(b ? b.x : sp.tip[0]).top(b ? b.y : sp.tip[1])
        .w(b ? b.w : 0).h(b ? b.h + b.lift + SAY.tailH : 0)
        .transition("left", sp.go).transition("top", sp.go).opacity(on ? b.opacity : 0).transition("opacity", sp.fade);
      if (on) {
        el = el.on_hover((over, cx) => hoverPerson(view, id, over, cx))
          .child(div().absolute().left(0).top(0).size_full().loop("top", { from: 0, to: -SAY.bob, period: 1600, easing: "ease-in-out" })
            .child(sayBubble(b, t, tone)));
      }
      out.push(el);
    }
  }
  return out;
}

function imageOf(path) { return image(path).size_full(); }

// The assignment memory lives in Herdr's shared values, not localStorage: the office block and
// its floating PiP copy are separate copies with separate localStorage.
export const SEATS_KEY = "studio-cn.seats";
const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** The assignment memory every copy reads; an empty one when nothing valid is stored. */
export function seatMemory() {
  const v = shared(SEATS_KEY);
  return isMap(v) && isMap(v.desk) && isMap(v.spot) ? v : { desk: {}, spot: {} };
}

// Canonical text for the map: assign() builds its keys in whatever order the scan found them, so
// raw JSON would differ for two equal assignments.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** setShared re-renders every mod, so a value equal to the stored one is not written.
 *  Returns true when it wrote. */
export function rememberSeats(next) {
  if (stable(next) === stable(seatMemory())) return false;
  setShared(SEATS_KEY, next);
  return true;
}

/** A person's hover line: space, title and state, with the empty parts left out. */
export function personTip(item, spaceLabel, state) {
  const title = item?.title || item?.topic || item?.sessionId;
  return [spaceLabel, title, STATE_WORD[state]]
    .filter((p) => p !== undefined && p !== null && p !== "")
    .join(" · ");
}
