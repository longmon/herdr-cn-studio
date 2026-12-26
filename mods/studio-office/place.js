// Where everything in the office goes. Pure functions: the mod draws the result with image(),
// tools/bake/compose.mjs draws the same result as one SVG for checking.
import S from "./scene-data.js";

const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u2600-\u27bf\u{1f000}-\u{1faff}]/u;
const BROAD = /[A-Z0-9mwMW@%&#]/;

/** 字符宽度估算（单位 em，中文/全角/Emoji 取 1.0，宽拉丁/数字取 0.72，其余取 0.62）。 */
export function charEm(ch) {
  return WIDE.test(ch) ? 1 : BROAD.test(ch) ? 0.72 : 0.62;
}

/** 字符串总宽度估算（单位 em，按 Unicode 码点遍历以正确处理代理对 Emoji）。 */
export function measureEm(text) {
  let total = 0;
  for (const ch of String(text ?? "")) total += charEm(ch);
  return total;
}

/** Tile coordinates to world px (the room picture's top left is 0,0). */
export function world(c, i, z = 0, scene = S) {
  const { cx, cy, ix, iy } = scene.proj;
  return [c * cx + i * ix - scene.room[0], c * cy + i * iy - z * scene.T - scene.room[1]];
}
/** How near the viewer a floor point is: larger is nearer. Drawables sort by it, back to front. */
export const depth = (c, i, scene = S) => c * scene.proj.dc + i * scene.proj.di;
export const roomSize = (scene = S) => [scene.room[2] - scene.room[0], scene.room[3] - scene.room[1]];
/** The room without its ground shadow, in world px. */
export const roomView = (scene = S) => [scene.view[0] - scene.room[0], scene.view[1] - scene.room[1], scene.view[2] - scene.room[0], scene.view[3] - scene.room[1]];
/** Every place a person can stand or sit with the head and bubble over it, in world px: what an
 *  overview frames. */
export const keepView = (scene = S) => [scene.keep[0] - scene.room[0], scene.keep[1] - scene.room[1], scene.keep[2] - scene.room[0], scene.keep[3] - scene.room[1]];

/**
 * 按方向偏好与容器宽高解析当前使用的场景数据对象。
 * orientMode: "auto" | "portrait" | "wide" | "landscape"
 * scenes: { landscape, portrait?, wide? }
 */
export function resolveScene(orientMode, W, H, scenes = { landscape: S }) {
  const land = scenes?.landscape ?? S;
  const port = scenes?.portrait ?? null;
  const wide = scenes?.wide ?? null;
  if (orientMode === "portrait") return port ?? land;
  if (orientMode === "wide") return wide ?? land;
  if (orientMode === "landscape") return land;
  const w = Number(W);
  const h = Number(H);
  if (w > 0 && h > 0) {
    if (h > w * 1.05) return port ?? land;
    if (w > h * 2.65) return wide ?? land;
  }
  return land;
}

export function lookIndex(id, scene = S) {
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % scene.looks;
}

function spriteAt(name, c, i, z, key, extra = {}, scene = S) {
  const bb = scene.sprites[name], [x, y] = world(c, i, z, scene);
  return { kind: "sprite", name, x: x + bb[0], y: y + bb[1], w: bb[2] - bb[0], h: bb[3] - bb[1], key, ...extra };
}
function fxAt(name, x, y, key, extra = {}, scene = S) {
  const bb = scene.fx[name];
  return { kind: "fx", name, x: x + bb[0], y: y + bb[1], w: bb[2] - bb[0], h: bb[3] - bb[1], key, ...extra };
}
/** The shadow a standing person casts with their feet at [x, y] (world px): a walker's. */
export const shadowBox = ([x, y], scene = S) => fxAt("shadow", x, y, 0, {}, scene);

const BUBBLE = { needs: "needs", approve: "ask", done: "done" };
const ON_CHAIR = new Set(["sit", "back", "cup"]);
const SPOT_KIND = { needs: "help", approve: "help", done: "stand", idle: "seat" };
const SPOT_KEY = /^(help|stand|seat):(\d+)$/;
const SEAT_POSE = (d) => (d.side === "far" ? "sit" : "back");
const STROLL_STATES = new Set(["idle", "done"]);
const STROLL_MIN_DIST = 45;
const STROLL_DEDUP_DIST = 28;
const STROLL_FIRST_DELAY_MS = 1100;
const STROLL_MIN_INTERVAL_MS = 4500;
const STROLL_MAX_INTERVAL_MS = 9000;
const STROLL_MAX_PER_TICK = 2;

const CORRIDOR_POINTS = {
  room: [
    [1.8, 2.25], [3.6, 2.1], [5.6, 2.2], [7.6, 2.15],
    [9.3, 2.25], [11.4, 4.3], [14.6, 4.6],
  ],
  "room-portrait": [
    [2.4, 7.6], [4.5, 7.8], [6.7, 7.6], [3.4, 8.5],
    [5.8, 8.5], [2.6, 12.6], [4.8, 12.6], [7.0, 12.6],
  ],
  "room-wide": [
    [9.4, 2.25], [12.0, 2.35], [14.8, 2.25], [17.6, 2.35],
    [20.4, 2.25], [23.2, 2.35], [26.0, 2.25], [28.0, 2.45],
  ],
};

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of String(text ?? "")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function insideIsland(c, i, scene) {
  const iw = Number(scene?.IW) || 2.8;
  const id = Number(scene?.ID) || 1.2;
  for (const is of scene?.islands ?? []) {
    if (c >= is.c - 0.35 && c <= is.c + iw + 0.35 && i >= is.i - 0.55 && i <= is.i + id + 0.65) {
      return true;
    }
  }
  return false;
}

/**
 * 基于场景安全走廊、答疑台前空地与茶水间区域生成不重叠的日常漫步点位列表。
 * 返回 [{ c, i, z, pose, key?, x, y }]（x, y 为世界坐标）。
 */
export function strollSpots(scene = S) {
  const keep = keepView(scene);
  const sprite = scene?.roomSprite ?? "room";
  const raw = [];
  for (const sp of scene?.lounge?.stand ?? []) {
    raw.push({ c: sp.c, i: sp.i, z: 0, pose: "stand" });
  }
  for (const [c, i] of CORRIDOR_POINTS[sprite] ?? []) {
    raw.push({ c, i, z: 0, pose: "stand" });
  }
  for (const sp of scene?.help?.spots ?? []) {
    raw.push({ c: sp.c, i: sp.i, z: 0, pose: "stand" });
  }
  for (const sp of scene?.lounge?.seats ?? []) {
    raw.push({ c: sp.c, i: sp.i, z: sp.z ?? 0, pose: "cup", key: sp.key });
  }

  const out = [];
  for (const pt of raw) {
    if (!Number.isFinite(pt.c) || !Number.isFinite(pt.i)) continue;
    if (insideIsland(pt.c, pt.i, scene)) continue;
    const [x, y] = world(pt.c, pt.i, pt.z ?? 0, scene);
    // 保证脚底及人物头顶气泡大致落在安全视野范围内，不越墙出框
    if (x < keep[0] + 12 || x > keep[2] - 12 || y < keep[1] + 50 || y > keep[3] - 4) continue;
    if (out.some((ex) => Math.hypot(ex.x - x, ex.y - y) < STROLL_DEDUP_DIST)) continue;
    out.push({ ...pt, x, y });
  }
  return out;
}

/**
 * 活水日常漫步状态机（纯函数）：
 * - 仅驱动 idle / done 会话在安全走廊与茶水间点位之间错峰走动；
 * - 绝不挪动 working / needs / approve 会话；
 * - 返回 { state: { byId, nextWakeAt }, moved }。
 */
export function stepStroll(sessions, strollState = null, now = Date.now(), scene = S, rng = null) {
  const spots = strollSpots(scene);
  const prevById = strollState?.byId && typeof strollState.byId === "object" ? strollState.byId : {};
  const list = Array.isArray(sessions) ? sessions : [];
  const walkers = list.filter((s) => s && s.id != null && STROLL_STATES.has(s.state));
  if (!walkers.length || spots.length < 2) {
    return { state: { byId: {}, nextWakeAt: null }, moved: false };
  }

  const hadAny = Object.keys(prevById).length > 0;
  const byId = {};
  const used = new Set();
  const walkerIds = new Set();

  for (let idx = 0; idx < walkers.length; idx++) {
    const id = String(walkers[idx].id);
    walkerIds.add(id);
    const old = prevById[id];
    if (old && Number.isFinite(old.nextMoveAt)) {
      const validIdx = Number.isInteger(old.targetIdx) && old.targetIdx >= 0 && old.targetIdx < spots.length
        ? old.targetIdx
        : null;
      if (validIdx !== null && !used.has(validIdx)) {
        byId[id] = { targetIdx: validIdx, nextMoveAt: old.nextMoveAt, stepCount: old.stepCount ?? 0 };
        used.add(validIdx);
      } else {
        byId[id] = { targetIdx: null, nextMoveAt: old.nextMoveAt, stepCount: old.stepCount ?? 0 };
      }
    } else {
      // 首次打开办公室约 1.1s 后即有第一位同事起身漫步，其余同事错开节奏陆续出发
      const delay = !hadAny && idx === 0
        ? STROLL_FIRST_DELAY_MS
        : STROLL_FIRST_DELAY_MS + 1600 + idx * 1700;
      byId[id] = { targetIdx: null, nextMoveAt: now + delay, stepCount: 0 };
    }
  }

  let moved = false;
  let launches = 0;
  for (const id of walkerIds) {
    const rec = byId[id];
    if (launches >= STROLL_MAX_PER_TICK || now < rec.nextMoveAt) continue;

    const curSpot = rec.targetIdx !== null ? spots[rec.targetIdx] : null;
    let cands = [];
    for (let i = 0; i < spots.length; i++) {
      if (used.has(i) || i === rec.targetIdx) continue;
      if (curSpot && Math.hypot(spots[i].x - curSpot.x, spots[i].y - curSpot.y) < STROLL_MIN_DIST) continue;
      cands.push(i);
    }
    if (!cands.length) {
      for (let i = 0; i < spots.length; i++) {
        if (!used.has(i) && i !== rec.targetIdx) cands.push(i);
      }
    }
    if (!cands.length) {
      rec.nextMoveAt = now + STROLL_MIN_INTERVAL_MS;
      continue;
    }

    const r1 = typeof rng === "function" ? rng() : hashSeed(`${id}:${rec.stepCount}:${now}`);
    const r2 = typeof rng === "function" ? rng() : hashSeed(`${id}:t:${rec.stepCount}:${now}`);
    const pick = cands[Math.floor(Math.abs(r1) % 1 * cands.length)] ?? cands[0];
    if (curSpot !== null) used.delete(rec.targetIdx);
    used.add(pick);
    const interval = STROLL_MIN_INTERVAL_MS
      + Math.round((Math.abs(r2) % 1) * (STROLL_MAX_INTERVAL_MS - STROLL_MIN_INTERVAL_MS));
    byId[id] = { targetIdx: pick, nextMoveAt: now + interval, stepCount: (rec.stepCount ?? 0) + 1 };
    moved = true;
    launches++;
  }

  let nextWakeAt = null;
  for (const rec of Object.values(byId)) {
    if (nextWakeAt === null || rec.nextMoveAt < nextWakeAt) nextWakeAt = rec.nextMoveAt;
  }
  return { state: { byId, nextWakeAt }, moved };
}

/**
 * sessions: [{ id, space, state: needs|approve|working|done|idle, topic, since }]
 * prev: the previous assign() result, so a session keeps its desk and spot.
 * opts.stroll: 可选日常漫步映射（{ byId: { [id]: { targetIdx } } } 或 { [id]: targetIdx }），仅作用于 idle/done。
 * Returns drawables sorted back to front, people by id, the two zone signs, the hidden count, the
 * world box an overview frames and the assignment it made.
 */
export function layout(sessions, prev, scene = S, opts = {}) {
  const out = [], people = {};
  const strollMap = opts?.stroll?.byId && typeof opts.stroll.byId === "object"
    ? opts.stroll.byId
    : opts?.stroll && typeof opts.stroll === "object"
      ? opts.stroll
      : null;
  const strollList = strollMap ? strollSpots(scene) : null;
  const strollSpotOf = (s) => {
    if (!strollMap || !strollList || !STROLL_STATES.has(s.state)) return null;
    const raw = strollMap[s.id];
    const idx = typeof raw === "number" ? raw : raw?.targetIdx;
    return Number.isInteger(idx) && idx >= 0 && idx < strollList.length ? strollList[idx] : null;
  };
  const seats = assign(sessions, {
    desks: scene.desks, help: scene.help.spots.length, stand: scene.lounge.stand.length, seats: scene.lounge.seats.length,
  }, prev);
  const deskOf = (id) => {
    const n = seats.desk[id];
    return Number.isInteger(n) && n >= 0 && n < scene.desks.length ? scene.desks[n] : null;
  };
  const spotOf = (s, kind) => {
    const m = typeof seats.spot[s.id] === "string" ? SPOT_KEY.exec(seats.spot[s.id]) : null;
    return m && m[1] === kind ? Number(m[2]) : -1;
  };

  const person = (s, pose, c, i, z, key, o = {}) => {
    const [fx, fy] = world(c, i, z, scene), bb = scene.people;
    out.push({ kind: "person", id: s.id, look: lookIndex(s.id, scene), pose, x: fx + bb[0], y: fy + bb[1], w: bb[2] - bb[0], h: bb[3] - bb[1], key, feet: [fx, fy] });
    const head = [fx, fy - (pose === "cup" ? scene.head.seat : scene.head.stand)];
    // `say` is where a bubble's tail ends, over the head: the glyph bubble's origin here, and the
    // office's speech bubbles' tail tip (office-view.js).
    const say = [head[0] + 2, head[1] - (scene.head.top - scene.head.stand) - 3];
    people[s.id] = { id: s.id, feet: [fx, fy], head, say, state: s.state, pose };
    // The halo lies on the floor, the shadow falls across it.
    if (o.halo) out.push(fxAt("halo", fx, fy, key - 0.002, { id: s.id }, scene));
    if (o.shadow ?? !ON_CHAIR.has(pose)) out.push(fxAt("shadow", fx, fy, key - 0.001, { id: s.id }, scene));
    const bubble = BUBBLE[s.state];
    if (bubble) out.push(fxAt(`bubble-${bubble}`, say[0], say[1], 1000, { id: s.id }, scene));
  };

  // An island keeps its desks and chairs; one with nobody at a desk is drawn grey.
  const occupied = new Set();
  for (const s of sessions) {
    const d = deskOf(s.id);
    if (d) occupied.add(d.island);
  }
  scene.islands.forEach((is, n) => out.push(spriteAt(
    occupied.has(n) ? `island-${n}` : "island-idle",
    is.c,
    is.i,
    0,
    depth(is.c + scene.IW / 2, is.i + scene.ID / 2, scene),
    { uid: `island-${n}` },
    scene,
  )));
  scene.desks.forEach((d, n) => {
    if (d.side === "far") {
      out.push(spriteAt("chair-far", d.c, d.i, 0, depth(d.c, d.i, scene) - 0.05, { uid: `chair-${n}` }, scene));
      return;
    }
    // The near chair's back is in front of whoever sits in it.
    out.push(spriteAt("chair-seat", d.c, d.i, 0, depth(d.c, d.i, scene) - 0.05, { uid: `chair-${n}-seat` }, scene));
    out.push(spriteAt("chair-back-near", d.c, d.i, 0, depth(d.c, d.i + 0.3, scene), { uid: `chair-${n}-back` }, scene));
  });

  for (const s of sessions) {
    const d = deskOf(s.id);
    if (s.state === "working") {
      if (!d) continue;
      const deskIdx = seats.desk[s.id];
      const look = lookIndex(s.id, scene);
      const is = scene.islands[d.island];
      const [isX, isY] = world(is.c, is.i, 0, scene);
      const centerX = isX + d.sc * scene.proj.cx;
      person(s, SEAT_POSE(d), d.c, d.i, 0, depth(d.c, d.i, scene));
      if (d.side === "near") {
        out.push(spriteAt(
          "screen-on",
          is.c + d.sc,
          is.i,
          0,
          depth(is.c + scene.IW / 2, is.i + scene.ID / 2, scene) + 0.01,
          { uid: `screen-${deskIdx}` },
          scene,
        ));
        // near 侧背对镜头：双手从双肩外侧探出搭向键盘/鼠标两翼，绝对不遮挡后脑勺。
        out.push({
          kind: "fx",
          name: "work-hands",
          uid: `hands-${deskIdx}`,
          id: s.id,
          look,
          side: "near",
          x: centerX - 19,
          y: isY - 2,
          w: 38,
          h: 15,
          key: depth(d.c, d.i, scene) + 0.02,
        });
      } else {
        // far 侧面对镜头：双手搭在显示器下沿两侧桌沿键鼠区，清晰露于显示器前方且不遮脸。
        out.push({
          kind: "fx",
          name: "work-hands",
          uid: `hands-${deskIdx}`,
          id: s.id,
          look,
          side: "far",
          x: centerX - 18,
          y: isY - 25,
          w: 36,
          h: 14,
          key: depth(is.c + scene.IW / 2, is.i + scene.ID / 2, scene) + 0.03,
        });
      }
      continue;
    }
    if (s.state === "needs" || s.state === "approve") {
      const k = spotOf(s, "help");
      if (k >= 0 && k < scene.help.spots.length) {
        const sp = scene.help.spots[k];
        person(s, "wave", sp.c, sp.i, 0, depth(sp.c, sp.i, scene), { halo: s.state === "needs" });
      } else if (d) {
        // Standing at an occupied desk, the furniture hides the feet: no halo and no shadow.
        person(s, "wave", d.c, d.i, 0, depth(d.c, d.i, scene), { shadow: false });
      }
      continue;
    }
    if (s.state === "done") {
      const sp = strollSpotOf(s);
      if (sp) {
        person(s, sp.pose, sp.c, sp.i, sp.z ?? 0, sp.key ?? depth(sp.c, sp.i, scene));
        continue;
      }
      const k = spotOf(s, "stand");
      if (k >= 0 && k < scene.lounge.stand.length) {
        const sp = scene.lounge.stand[k];
        person(s, "cheer", sp.c, sp.i, 0, depth(sp.c, sp.i, scene));
      } else if (d) person(s, SEAT_POSE(d), d.c, d.i, 0, depth(d.c, d.i, scene));
      continue;
    }
    if (s.state === "idle") {
      const sp = strollSpotOf(s);
      if (sp) {
        person(s, sp.pose, sp.c, sp.i, sp.z ?? 0, sp.key ?? depth(sp.c, sp.i, scene));
        continue;
      }
      const k = spotOf(s, "seat");
      if (k >= 0 && k < scene.lounge.seats.length) {
        const sp = scene.lounge.seats[k];
        person(s, "cup", sp.c, sp.i, sp.z ?? 0, sp.key ?? depth(sp.c, sp.i, scene));
      } else if (d) person(s, "cup", d.c, d.i, 0.45, depth(d.c, d.i, scene));
    }
  }

  scene.decor.forEach((d, n) => out.push(spriteAt(d.s, d.c, d.i, d.z, d.key, { uid: `decor-${n}` }, scene)));
  out.sort((a, b) => a.key - b.key);
  const [rw, rh] = roomSize(scene);
  out.unshift({ kind: "room", name: scene.roomSprite ?? "room", uid: "room", x: 0, y: 0, w: rw, h: rh, key: -1e9 });
  // 移除「答疑台」与「茶水间」文字路牌，保持墙面清爽仅展示公司几何 LOGO。
  const signs = [];
  return { drawables: out, people, signs, hidden: seats.hidden.length, bounds: roomView(scene), seats };
}

/** Who a small view should look at: the first person who needs you, then one waiting for approval. */
export function attention(people) {
  const list = Object.values(people);
  return list.find((p) => p.state === "needs") ?? list.find((p) => p.state === "approve") ?? null;
}

/** Sign plates for a view at `k` screen px per world px: the `text` to show, font size, plate
 *  width and height, the slide `dx` of the plate's centre from its post and the post length, all
 *  in screen px, each with its index `n` in `signs`. Each plate keeps inside `cam` (the camera's
 *  world rectangle) by sliding `dx` away from its post; one whose post would then miss its flat
 *  underside is dropped. */
export function signPlates(signs, k, cam = null) {
  const fs = Math.max(9, Math.min(13, Math.round(8 + 2.6 * k))), h = fs + 6;
  const pad = fs * 1.5;
  const out = signs.map((g, n) => {
    const text = String(g.label ?? ""), w = Math.max(h + 4, measureEm(text) * fs + pad);
    return { ...g, n, text, fs, h, w, dx: Math.max(0, w / 2 - 48 * k), post: Math.max(0, (g.foot - g.y) * k) };
  });
  out.sort((a, b) => a.n - b.n);
  return out.filter((g) => {
    if (!cam) return true;
    const m = 4, px = (g.x - cam.x) * k, y = (g.y - cam.y) * k - g.h;
    if (g.w > cam.w * k - 2 * m) return false;
    const cx = Math.max(m + g.w / 2, Math.min(cam.w * k - m - g.w / 2, px + g.dx));
    g.dx = cx - px;
    return Math.abs(g.dx) <= g.w / 2 - g.h / 2 && y >= m && y + g.h <= cam.h * k - m;
  });
}

/** The screen band the view's own chips keep at the top, in px. */
export const TOP_INSET = 52;

const FOCUS_W = 660;
const MAX_FOCUS_H = 540;
const MIN_FOCUS_W = 240;
const MIN_FOCUS_BAND_H = 142;
const HEAD_TOP_PAD = 54;
const HEAD_BOTTOM_PAD = 56;
/** 计算 0° 正交房间后墙底部（i=0 地平线/踢脚线）在当前相机与缩放 k 下的屏幕像素 Y 坐标。 */
export function roomHorizonY(cam, k, scene = S) {
  const safeK = Number(k);
  if (!cam || !Number.isFinite(cam.y) || !(safeK > 0) || !Number.isFinite(safeK)) return 0;
  const [, wy] = world(0, 0, 0, scene);
  return (wy - cam.y) * safeK;
}

/**
 * Camera rectangle in world px for a view of `vw` × `vh` screen px.
 * focus: a person from layout().people to frame. Else the overview, which never moves with the
 * sessions: for 0° ortho rooms it uses zero outer padding and fits keepView() edge-to-edge under
 * the top band so the room fills the viewport tightly without postcard margins.
 * bounds: the room, which the camera does not leave while it is smaller than the room.
 * o.inset: the px the view keeps free at the top for its own chips (TOP_INSET by default).
 * o.at: the fraction of the view's width the framed head sits at (0.36 by default): a narrow view
 *  moves the head left so that the memo card drawn right of it still fits.
 */
export function camera(vw, vh, focus, bounds, o = {}, scene = S) {
  const safeW = Number(vw) > 0 ? Number(vw) : 1;
  const safeH = Number(vh) > 0 ? Number(vh) : 1;
  const aspect = safeH / safeW;
  const inset = Number.isFinite(o.inset) ? o.inset : TOP_INSET;
  const band = Math.max(1, safeH - inset);
  const keep = keepView(scene);
  const isOrtho = scene?.proj?.azimuth === 0;
  const pad = isOrtho ? 0 : 8;
  if (focus) {
    // 同时满足 w <= FOCUS_W 与 w * (H/W) <= MAX_FOCUS_H（下限 MIN_FOCUS_W 保护），确保竖屏聚焦不缩成远景；
    // 在极扁底部窗口中若可用带高度不足以容纳人物与头顶气泡，适度拉远相机以防截顶或截底。
    let w = Math.max(MIN_FOCUS_W, Math.min(FOCUS_W, aspect > 0 ? MAX_FOCUS_H / aspect : FOCUS_W));
    const maxFocusW = Math.max(FOCUS_W, (keep[2] - keep[0]) + pad * 2);
    if (w * aspect * (band / safeH) < MIN_FOCUS_BAND_H && aspect > 0) {
      const needW = (MIN_FOCUS_BAND_H * (safeH / band)) / aspect;
      w = Math.min(maxFocusW, Math.max(w, needW));
    }
    const h = w * aspect;
    const k = safeW / w;
    const at = Number.isFinite(o.at) ? o.at : 0.36;
    const headScreenY = inset + band * 0.52;
    let y = focus.head[1] - headScreenY / k;
    const topClear = (focus.head[1] - HEAD_TOP_PAD) - inset / k;
    const botClear = (focus.head[1] + HEAD_BOTTOM_PAD) - safeH / k;
    if (topClear >= botClear) {
      if (y > topClear) y = topClear;
      if (y < botClear) y = botClear;
    }
    return { x: focus.head[0] - w * at, y, w, h };
  }
  const b = bounds && Number.isFinite(bounds[0]) ? bounds : roomView(scene);
  const clamp = (v, lo, hi) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  if (isOrtho) {
    // 0° 正交大平层满幅紧贴构图：零外留白，优先贴边占满宽或高，保证 keep 全部落于顶栏下方。
    const keepW = Math.max(1, keep[2] - keep[0]);
    const keepH = Math.max(1, keep[3] - keep[1]);
    const w = Math.max(keepW, (keepH * safeW) / band);
    const h = w * aspect;
    const k = safeW / w;
    let y = (keep[1] + keep[3]) / 2 - (inset + band / 2) / k;
    if (keep[1] < y + inset / k) y = keep[1] - inset / k;
    else if (keep[3] > y + safeH / k) y = keep[3] - safeH / k;
    return {
      x: (keep[0] + keep[2]) / 2 - w / 2,
      y,
      w,
      h,
    };
  }
  // as wide as the room, and wide enough that the keep box fits the band under the chips
  let w = Math.max(b[2] - b[0], keep[2] - keep[0]) + pad * 2;
  w = Math.max(w, ((keep[3] - keep[1]) + pad * 2) * safeW / band);
  const h = w * aspect;
  const k = safeW / w;
  // the keep box centred in the band, a room that fits on screen centred whole, and never a keep
  // box that leaves the band
  let y = (keep[1] + keep[3]) / 2 - (inset + band / 2) / k;
  if (h >= b[3] - b[1] + pad * 2) y = (b[1] + b[3]) / 2 - h / 2;
  if (keep[1] < y + inset / k) y = keep[1] - inset / k;
  else if (keep[3] > y + safeH / k) y = keep[3] - safeH / k;
  return {
    x: clamp((keep[0] + keep[2]) / 2 - w / 2, b[0] - pad, b[2] + pad - w),
    y,
    w, h,
  };
}

const SPOT_LIMIT = { help: "help", stand: "stand", seat: "seats" };
const countOf = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

/**
 * Sticky places for one scan: a session keeps its desk for life, and its state picks a spot.
 * sessions: [{ id, space, state }] in input order; scene: { desks: [{ island }], help, stand,
 * seats } with desks listed island by island; prev: an earlier result, or a partial one.
 * Pure: it reads no module state and changes no argument.
 * Returns { desk: { [id]: n }, spot: { [id]: "help:k" | "stand:k" | "seat:k" }, hidden: [id] }.
 * The desk map also holds the desks of sessions missing this scan, so one that flickers out
 * gets its desk back; those entries are only given away when no desk is free any more.
 */
export function assign(sessions, scene, prev) {
  const list = Array.isArray(sessions) ? sessions : [];
  const desks = Array.isArray(scene?.desks) ? scene.desks : [];
  const islands = desks.map((d, n) => (Number.isFinite(d?.island) ? d.island : n));
  const deskCount = desks.length;
  const prevDesk = prev?.desk && typeof prev.desk === "object" ? prev.desk : {};
  const prevSpot = prev?.spot && typeof prev.spot === "object" ? prev.spot : {};

  const order = [], present = new Set();
  for (const s of list) {
    if (!s || s.id === undefined || s.id === null) continue;
    const id = String(s.id);
    if (present.has(id)) continue;
    present.add(id); order.push(s);
  }

  const desk = {}, held = new Map(), reserved = new Map(), waiting = [];
  for (const s of order) {
    const n = prevDesk[s.id];
    if (Number.isInteger(n) && n >= 0 && n < deskCount && !held.has(n)) { desk[s.id] = n; held.set(n, s); }
    else waiting.push(s);
  }
  for (const id of Object.keys(prevDesk)) {
    if (present.has(id)) continue;
    const n = prevDesk[id];
    if (!Number.isInteger(n) || n < 0 || n >= deskCount || held.has(n) || reserved.has(n)) continue;
    desk[id] = n; reserved.set(n, id);
  }

  // Lowest island first, then lowest desk; `null` when no candidate passes.
  const lowestOn = (cands, pred) => {
    let best = null;
    for (const n of cands) {
      if (!pred(n)) continue;
      if (best === null || islands[n] < islands[best] || (islands[n] === islands[best] && n < best)) best = n;
    }
    return best;
  };
  // The island a present session of the same space sits on, then an island nobody sits on,
  // then any desk; a reserved desk carries no island claim of its own.
  const chooseDesk = (cands, s) => {
    const same = new Set(), used = new Set();
    for (const [n, o] of held) {
      used.add(islands[n]);
      if (o.space === s.space) same.add(islands[n]);
    }
    return lowestOn(cands, (n) => same.has(islands[n]))
      ?? lowestOn(cands, (n) => !used.has(islands[n]))
      ?? cands.reduce((a, n) => (a === null || n < a ? n : a), null);
  };

  for (const s of waiting) {
    const free = [];
    for (let n = 0; n < deskCount; n++) if (!held.has(n) && !reserved.has(n)) free.push(n);
    let n = chooseDesk(free, s), gone = null;
    if (n === null) {
      n = chooseDesk([...reserved.keys()], s);
      if (n !== null) gone = reserved.get(n);
    }
    if (n === null) continue;
    if (gone !== null) { delete desk[gone]; reserved.delete(n); }
    desk[s.id] = n; held.set(n, s);
  }

  const spot = {}, groups = { help: [], stand: [], seat: [] };
  for (const s of order) { const kind = SPOT_KIND[s.state]; if (kind) groups[kind].push(s); }
  for (const kind of ["help", "stand", "seat"]) {
    const limit = countOf(scene?.[SPOT_LIMIT[kind]]);
    const used = new Set(), left = [];
    for (const s of groups[kind]) {
      const m = typeof prevSpot[s.id] === "string" ? SPOT_KEY.exec(prevSpot[s.id]) : null;
      const k = m && m[1] === kind ? Number(m[2]) : NaN;
      if (Number.isInteger(k) && k >= 0 && k < limit && !used.has(k)) { spot[s.id] = `${kind}:${k}`; used.add(k); }
      else left.push(s);
    }
    for (const s of left) {
      let k = 0;
      while (k < limit && used.has(k)) k++;
      if (k < limit) { spot[s.id] = `${kind}:${k}`; used.add(k); }
    }
  }

  // own keys only: a session id such as "constructor" must not count as holding a place
  const owns = (map, id) => Object.prototype.hasOwnProperty.call(map, String(id));
  const hidden = order.filter((s) => !owns(desk, s.id) && !owns(spot, s.id)).map((s) => s.id);
  return { desk, spot, hidden };
}
