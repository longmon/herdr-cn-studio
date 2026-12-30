import { describe, expect, test, mock } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const readText = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(readText(rel));

// 轻量 mock Herdr / gpui-kit / gpui-base 运行时，使各模块可在 bun test 中直接加载。
const sharedStore = new Map();
const localStore = new Map();
let mockThemeBg = "#FFFFFF";
let mockAgents = [];
let mockSpaces = [];
let mockTerminals = [];
let mockPanes = [];
let mockProps = {};
let mockChecking = true;
const mockRunCalls = [];

globalThis.localStorage = {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => { localStore.set(k, String(v)); },
  removeItem: (k) => { localStore.delete(k); },
};

function makeEl(tag = "div", src = null) {
  const rec = { tag, src, id: null, children: [], tooltip: null, text: [], opacity: 1, loops: [], onClick: null, left: null, top: null, w: null, h: null };
  const proxy = new Proxy(rec, {
    get: (target, prop) => {
      if (prop === "__rec") return target;
      if (prop === "when") return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (prop === "id") return (v) => { target.id = v; return proxy; };
      if (prop === "tooltip") return (v) => { target.tooltip = v; return proxy; };
      if (prop === "opacity") return (v) => { target.opacity = v; return proxy; };
      if (prop === "left") return (v) => { target.left = v; return proxy; };
      if (prop === "top") return (v) => { target.top = v; return proxy; };
      if (prop === "w") return (v) => { target.w = v; return proxy; };
      if (prop === "h") return (v) => { target.h = v; return proxy; };
      if (prop === "on_click") return (fn) => { target.onClick = fn; return proxy; };
      if (prop === "loop") return (k, policy) => { target.loops.push({ prop: k, policy }); return proxy; };
      if (prop === "child") return (c) => {
        if (typeof c === "string" || typeof c === "number") target.text.push(String(c));
        else if (c) target.children.push(c);
        return proxy;
      };
      if (prop === "children") return (list) => {
        for (const c of list ?? []) {
          if (typeof c === "string" || typeof c === "number") target.text.push(String(c));
          else if (c) target.children.push(c);
        }
        return proxy;
      };
      return () => proxy;
    },
  });
  return proxy;
}

function collectText(el, out = []) {
  const rec = el?.__rec;
  if (!rec) return out;
  out.push(...rec.text);
  for (const child of rec.children) collectText(child, out);
  return out;
}

function collectTooltips(el, out = []) {
  const rec = el?.__rec;
  if (!rec) return out;
  if (rec.tooltip) out.push(rec.tooltip);
  for (const child of rec.children) collectTooltips(child, out);
  return out;
}

globalThis.window = {
  platform: "macos",
  visible: true,
  paint_path: () => makeEl("path"),
};

mock.module("herdr", () => ({
  shared: (key) => sharedStore.get(key),
  setShared: (key, val) => { sharedStore.set(key, val); return null; },
  agents: () => mockAgents,
  spaces: () => mockSpaces,
  terminals: () => mockTerminals,
  panes: () => mockPanes,
  focused: () => null,
  run: (cmd, args) => { mockRunCalls.push({ cmd, args }); return null; },
  exec: async () => ({ code: 0, stdout: "", stderr: "" }),
  appHome: () => "/tmp",
  checking: () => mockChecking,
  readTextFile: async () => null,
  writeTextFile: async () => null,
  openOverlay: () => "ov-test",
  closeOverlay: () => null,
  props: () => mockProps,
  nextCommand: async () => new Promise(() => {}),
  layout: () => null,
  window: () => ({ platform: "macos", visible: true }),
  theme: () => ({ background: mockThemeBg }),
  settings: () => ({ zoom: 1 }),
}));
mock.module("gpui-kit", () => ({
  div: () => makeEl("div"),
  image: (src) => makeEl("image", src),
  svg: (src) => makeEl("svg", src),
  PathBuilder: {
    fill: () => {
      const b = { move_to: () => b, line_to: () => b, curve_to: () => b, cubic_bezier_to: () => b, arc_to: () => b, close: () => b, build: () => ({}) };
      return b;
    },
    stroke: () => {
      const b = { move_to: () => b, line_to: () => b, curve_to: () => b, cubic_bezier_to: () => b, arc_to: () => b, close: () => b, build: () => ({}) };
      return b;
    },
  },
  Background: {
    linear_gradient: () => ({}),
  },
  View: class {},
}));
mock.module("gpui-base", () => ({
  h_flex: () => makeEl("h_flex"),
  v_flex: () => makeEl("v_flex"),
  h_virtual_list: () => makeEl("h_virtual_list"),
  VirtualListScrollHandle: { new: () => ({ scroll_to_item: () => {} }) },
  InputState: { new: () => ({ focus() {}, on() {}, value() { return ""; }, release() {} }) },
  Input: { new: () => makeEl("input") },
}));

import S_LANDSCAPE from "../mods/studio-office/scene-data.js";
import S_PORTRAIT from "../mods/studio-office/scene-portrait.js";
import S_WIDE from "../mods/studio-office/scene-wide.js";
import {
  resolveScene,
  lookIndex,
  charEm,
  measureEm,
  layout as sceneLayout,
  signPlates,
  camera,
  keepView,
  roomView,
  roomHorizonY,
  strollSpots,
  stepStroll,
} from "../mods/studio-office/place.js";
const {
  faceIndex,
  formatShortModel,
  detectModelLabel,
  buildSpaceSessionTree,
  readSpacesRail,
  PINNED_KEY,
  RENAME_REQ_KEY,
  readPinnedSessions,
  isSessionPinned,
  toggleSessionPin,
  closeCommandForSession,
  DAYNIGHT_KEY,
  SCENE_TONE_KEY,
  readDayNightMode,
  writeDayNightMode,
  resolveDayNightTone,
  nextDayNightMode,
} = await import("../mods/studio-bar/main.js");
import { LOOK, zoomRange, zoomAt, panBy, panStep, lookCamera } from "../mods/studio-office/zoom.js";
const {
  PIP_SIZE,
  pipArea,
  pipWindowKey,
  stepSize,
  clampPlace,
} = await import("../mods/studio-office/pip.js");
const {
  DOCK,
  MINI,
  dockControlLayout,
  bandChips,
  memoWidth,
  memoRect,
  memoSummary,
  inBand,
  focusAt,
  sayBoxes,
  officeView,
  appearance,
  DAYNIGHT_KEY: OFFICE_DAYNIGHT_KEY,
  SCENE_TONE_KEY: OFFICE_SCENE_TONE_KEY,
  GAIT,
  WALK,
  walkDir,
  walkGait,
  walkMs,
  stepWalk,
  WORK_ANIM_LOOKS,
  WALK_ANIM_LOOKS,
} = await import("../mods/studio-office/office-view.js");
const {
  default: StudioOffice,
  ALIASES_KEY,
  readAliases,
  aliasForSpace,
  aliasForSession,
  explicitTabName,
  formatTaskFirstTitle,
  placesOf,
  topicOf,
} = await import("../mods/studio-office/main.js");
const {
  default: StudioPane,
  explicitTabName: paneExplicitTabName,
  formatTaskFirstTitle: paneFormatTaskFirstTitle,
} = await import("../mods/studio-pane/main.js");

const SCENES = { landscape: S_LANDSCAPE, portrait: S_PORTRAIT, wide: S_WIDE };
const LAYOUT = readJson("layouts/studio-3d.json");
const KEYS = readJson("keys.json");

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

describe("resolveScene 三态自适应场景解析", () => {
  test("auto 模式按视口宽高比准确命中 portrait / wide / landscape", () => {
    expect(resolveScene("auto", 380, 780, SCENES)).toBe(S_PORTRAIT);
    expect(resolveScene("auto", 1360, 250, SCENES)).toBe(S_WIDE);
    expect(resolveScene("auto", 480, 260, SCENES)).toBe(S_LANDSCAPE);
  });

  test("auto 模式严格遵守 1.05 与 2.65 切换阈值", () => {
    expect(resolveScene("auto", 100, 105, SCENES)).toBe(S_LANDSCAPE);
    expect(resolveScene("auto", 100, 106, SCENES)).toBe(S_PORTRAIT);
    expect(resolveScene("auto", 265, 100, SCENES)).toBe(S_LANDSCAPE);
    expect(resolveScene("auto", 266, 100, SCENES)).toBe(S_WIDE);
  });

  test("手动锁定 portrait / wide / landscape 三种模式及缺省回退", () => {
    expect(resolveScene("portrait", 1360, 250, SCENES)).toBe(S_PORTRAIT);
    expect(resolveScene("wide", 380, 780, SCENES)).toBe(S_WIDE);
    expect(resolveScene("landscape", 380, 780, SCENES)).toBe(S_LANDSCAPE);
    expect(resolveScene("portrait", 380, 780, { landscape: S_LANDSCAPE })).toBe(S_LANDSCAPE);
    expect(resolveScene("wide", 1360, 250, { landscape: S_LANDSCAPE })).toBe(S_LANDSCAPE);
  });

  test("非法宽高兜底返回横版场景", () => {
    expect(resolveScene("auto", 0, 0, SCENES)).toBe(S_LANDSCAPE);
    expect(resolveScene("auto", -10, 500, SCENES)).toBe(S_LANDSCAPE);
  });
});

describe("CJK 路牌宽度测量与布局", () => {
  test("中文字符按 1.0em、ASCII 正常估算宽度", () => {
    expect(charEm("答")).toBe(1);
    expect(measureEm("答疑台")).toBe(3);
    expect(measureEm("茶水间")).toBe(3);
    expect(measureEm("API")).toBeCloseTo(2.16, 2);
  });

  test("三种场景 layout().signs 默认为空（无「答疑台」/「茶水间」文字路牌遮挡）且 signPlates 纯函数仍正确计算宽度", () => {
    for (const scene of [S_LANDSCAPE, S_PORTRAIT, S_WIDE]) {
      const L = sceneLayout([], undefined, scene);
      expect(L.signs).toEqual([]);
      expect(signPlates(L.signs, 1, null)).toEqual([]);
    }
    const sampleSigns = [
      { x: 100, y: 80, foot: 120, label: "答疑台", zone: true },
      { x: 300, y: 80, foot: 120, label: "茶水间", zone: true },
    ];
    const plates = signPlates(sampleSigns, 1, null);
    expect(plates.length).toBe(2);
    for (const p of plates) {
      expect(p.w).toBeGreaterThan(measureEm(p.text) * p.fs);
      expect(p.h).toBeGreaterThan(p.fs);
    }
  });
});

describe("camera() 三种视口下的概览与聚焦边界", () => {
  const sampleSessions = [
    { id: "s1", space: "p1", state: "needs" },
    { id: "s2", space: "p1", state: "working" },
    { id: "s3", space: "p2", state: "done" },
  ];

  const cases = [
    { name: "竖屏右侧栏 380×780", W: 380, H: 780, scene: S_PORTRAIT, inset: DOCK.band },
    { name: "超宽底栏 1360×250", W: 1360, H: 250, scene: S_WIDE, inset: DOCK.band },
    { name: "悬浮浮窗 480×260", W: 480, H: 260, scene: S_LANDSCAPE, inset: MINI.band },
  ];

  for (const { name, W, H, scene, inset } of cases) {
    test(`${name} 概览模式 keep 区域完整落于顶栏下方`, () => {
      const L = sceneLayout(sampleSessions, undefined, scene);
      const cam = camera(W, H, null, L.bounds, { inset }, scene);
      const keep = keepView(scene);
      const k = W / cam.w;
      const sx = (x) => (x - cam.x) * k;
      const sy = (y) => (y - cam.y) * k;

      expect(cam.w).toBeGreaterThan(0);
      expect(cam.h).toBeGreaterThan(0);
      expect(sy(keep[1])).toBeGreaterThanOrEqual(inset - 0.5);
      expect(sy(keep[3])).toBeLessThanOrEqual(H + 0.5);
      expect(sx(keep[0])).toBeGreaterThanOrEqual(-0.5);
      expect(sx(keep[2])).toBeLessThanOrEqual(W + 0.5);
    });

    test(`${name} 聚焦模式人物头部与气泡完整位于可用带内`, () => {
      const L = sceneLayout(sampleSessions, undefined, scene);
      const target = L.people.s1;
      const cam = camera(W, H, target, L.bounds, { inset, at: focusAt(W) }, scene);
      const k = W / cam.w;
      const sy = (y) => (y - cam.y) * k;

      if (H >= W) {
        expect(cam.w).toBeLessThanOrEqual(660);
        expect(cam.w * (H / W)).toBeLessThanOrEqual(540.5);
      }
      const headY = sy(target.head[1]);
      const bubbleTopY = sy(target.head[1] - 54);
      const feetY = sy(target.feet[1]);
      expect(headY).toBeGreaterThan(inset);
      expect(headY).toBeLessThan(H);
      expect(bubbleTopY).toBeGreaterThanOrEqual(inset - 0.5);
      expect(feetY).toBeLessThanOrEqual(H + 0.5);

      const boxes = sayBoxes(
        [{ id: "s1", state: "needs", text: "确认是否发布？", tip: [(target.say[0] - cam.x) * k, sy(target.say[1])] }],
        { W, H, k, top: inset },
      );
      expect(boxes.length).toBe(1);
      expect(boxes[0].y).toBeGreaterThanOrEqual(inset);
      expect(boxes[0].y + boxes[0].h).toBeLessThanOrEqual(H);
    });
  }
});

describe("zoom.js 极宽与极窄视口缩放平移稳定性", () => {
  const cases = [
    { W: 380, H: 780, scene: S_PORTRAIT, inset: DOCK.band },
    { W: 1360, H: 250, scene: S_WIDE, inset: DOCK.band },
    { W: 480, H: 260, scene: S_LANDSCAPE, inset: MINI.band },
  ];

  for (const { W, H, scene, inset } of cases) {
    test(`视口 ${W}×${H} 下 zoomRange / zoomAt / panBy / panStep 均合法无 NaN`, () => {
      const bounds = roomView(scene);
      const base = camera(W, H, null, bounds, { inset }, scene);
      const range = zoomRange(base, bounds);
      expect(Number.isFinite(range.lo)).toBe(true);
      expect(Number.isFinite(range.hi)).toBe(true);
      expect(range.lo).toBeGreaterThan(0);
      expect(range.lo).toBeLessThanOrEqual(1);
      expect(range.hi).toBeGreaterThanOrEqual(1);

      // 连续放大后再缩小与平移
      let look = null;
      for (let i = 0; i < 12; i++) {
        look = zoomAt(look, base, bounds, W, H, LOOK.step, [W * 0.5, H * 0.5]);
      }
      const zoomedIn = lookCamera(base, look, bounds);
      expect(Number.isFinite(zoomedIn.w)).toBe(true);
      expect(Number.isFinite(zoomedIn.h)).toBe(true);
      if (H / W < 1) {
        expect(zoomedIn.h).toBeGreaterThanOrEqual(LOOK.minH - 1);
      }

      const panned = panBy(look, base, bounds, W, 120, -60);
      const stepped = panStep(panned, base, bounds, "right");
      const finalCam = lookCamera(base, stepped, bounds);
      expect(Number.isFinite(finalCam.x)).toBe(true);
      expect(Number.isFinite(finalCam.y)).toBe(true);
      expect(finalCam.w).toBeGreaterThan(0);
      expect(finalCam.h).toBeGreaterThan(0);
    });
  }
});

describe("pip.js 与顶栏/Memo 自适应契约", () => {
  test("PIP_SIZE.maxH >= 960 且 pipWindowKey 无 cn- 残留", () => {
    expect(PIP_SIZE.maxH).toBeGreaterThanOrEqual(960);
    expect(pipWindowKey(0)).toBe("studio-pip-0");
    expect(pipWindowKey(2, true)).toBe("studio-pip-demo-2");
    expect(pipWindowKey(0)).not.toContain("cn-");
    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).toContain("studio-pip-${gen}");
    expect(barSrc).not.toContain("cn-pip-");
    expect(barSrc).toContain("readScanReqToken");
  });

  test("stepSize 三态重置尺寸合法", () => {
    expect(stepSize(PIP_SIZE, 0, "portrait")).toEqual({ w: 320, h: 560 });
    expect(stepSize(PIP_SIZE, 0, "wide")).toEqual({ w: 680, h: 184 });
    expect(stepSize(PIP_SIZE, 0, "landscape")).toEqual({ w: PIP_SIZE.w, h: PIP_SIZE.h });
  });

  test("pipArea 在 studio-cn.json 树下避让顶栏 40px 与左右停靠栏", () => {
    const areaRightOpen = pipArea({ width: 1440, height: 900 }, LAYOUT, 1);
    expect(areaRightOpen.y).toBe(40 + 6 + 8);
    expect(areaRightOpen.x).toBe(8 + 236 + 8 + 8);
    expect(areaRightOpen.x + areaRightOpen.w).toBe(1440 - (8 + 380 + 8 + 8));

    const pipTree = structuredClone(LAYOUT);
    findNode(pipTree, "office-right").hidden = true;
    findNode(pipTree, "studio-spaces").hidden = true;
    const areaPip = pipArea({ width: 1440, height: 900 }, pipTree, 1);
    expect(areaPip.x).toBe(8 + 8);
    expect(areaPip.x + areaPip.w).toBe(1440 - (8 + 8));

    const spacesOpenTree = structuredClone(pipTree);
    findNode(spacesOpenTree, "studio-spaces").hidden = false;
    const areaSpacesOpen = pipArea({ width: 1440, height: 900 }, spacesOpenTree, 1);
    expect(areaSpacesOpen.x).toBe(8 + 236 + 8 + 8);

    const clamped = clampPlace({ x: 9999, y: -200 }, { w: 360, h: 196 }, areaPip, 1);
    expect(clamped.x + 360).toBeLessThanOrEqual(areaPip.x + areaPip.w);
    expect(clamped.y).toBeGreaterThanOrEqual(areaPip.y);
  });

  test("窄屏 W<420 折叠按钮为 R/B/F，极宽栏完整显示且不丢核心胶囊", () => {
    const narrow = dockControlLayout(380, "auto", "portrait");
    expect(narrow.compact).toBe(true);
    expect(narrow.orientLabel).toBe("Auto");
    const narrowChips = bandChips(380, {
      dock: true,
      compact: true,
      reserve: DOCK.right + narrow.totalW + 6,
      right: DOCK.right,
      top: DOCK.chipTop,
      h: DOCK.chipH,
    });
    expect(narrowChips.map((c) => c.id)).toContain("o-working");
    expect(narrowChips.map((c) => c.id)).toContain("o-needs");
    expect(narrowChips.map((c) => c.id)).toContain("o-done");

    const wide = dockControlLayout(1360, "auto", "wide");
    expect(wide.compact).toBe(false);
    expect(wide.orientLabel).toBe("Auto · Wide");
  });

  test("officeView 在深浅主题与三态视口下均能无异常渲染且包含无缝建筑延展层", () => {
    const view = {
      demo: true,
      stage: { w: 1360, h: 250 },
      sel: null,
      camFocus: false,
      dockMode: () => "bottom",
      orientMode: () => "auto",
      bandParts: () => ({ pageCount: 1, query: "", searching: false, filter: [] }),
      timeText: () => "2分",
      emptyMessage: () => "办公室暂时风平浪静",
    };
    const items = [
      { sessionId: "d1", group: "attention", raw: { cwd: "/demo/a" }, title: "联调接口", lastSentence: "请确认迁移？", viewed: false },
      { sessionId: "d2", group: "working", raw: { cwd: "/demo/b" }, title: "写单测", lastSentence: "正在运行", viewed: false },
    ];
    const findId = (el, id) => {
      const rec = el?.__rec;
      if (!rec) return null;
      if (rec.id === id) return rec;
      for (const child of rec.children) {
        const hit = findId(child, id);
        if (hit) return hit;
      }
      return null;
    };
    for (const bg of ["#FFFFFF", "#131720"]) {
      mockThemeBg = bg;
      view.stage = { w: 380, h: 780 };
      let tree = officeView(view, items, Date.now(), { dock: true, scenes: SCENES, orientMode: "auto" });
      expect(tree).toBeDefined();
      expect(view.activeOrient).toBe("portrait");
      expect(findId(tree, "o-ext-backdrop")).not.toBeNull();
      expect(findId(tree, "o-ext-wall")).not.toBeNull();
      expect(findId(tree, "o-ext-skirt")).not.toBeNull();
      expect(findId(tree, "o-ext-floor")).not.toBeNull();
      expect(findId(tree, "o-ext-seam-1")).not.toBeNull();

      view.stage = { w: 1360, h: 250 };
      tree = officeView(view, items, Date.now(), { dock: true, scenes: SCENES, orientMode: "auto" });
      expect(tree).toBeDefined();
      expect(view.activeOrient).toBe("wide");
      expect(findId(tree, "o-ext-backdrop")).not.toBeNull();

      view.stage = { w: 480, h: 260 };
      tree = officeView(view, items, Date.now(), { mini: true, scenes: SCENES, orientMode: "auto" });
      expect(tree).toBeDefined();
      expect(view.activeOrient).toBe("landscape");
      expect(findId(tree, "o-ext-backdrop")).not.toBeNull();
    }
    mockThemeBg = "#FFFFFF";
  });

  test("0° 正交满幅紧贴构图与 roomHorizonY 在四种停靠尺寸下零外 pad 缩边且无越界", () => {
    const viewports = [
      { name: "380×780 竖屏默认", W: 380, H: 780, scene: S_PORTRAIT, inset: DOCK.band },
      { name: "600×780 竖屏拉宽", W: 600, H: 780, scene: S_PORTRAIT, inset: DOCK.band },
      { name: "1360×250 底栏默认", W: 1360, H: 250, scene: S_WIDE, inset: DOCK.band },
      { name: "1360×420 底栏拉高", W: 1360, H: 420, scene: S_WIDE, inset: DOCK.band },
    ];
    for (const { W, H, scene, inset } of viewports) {
      const L = sceneLayout([], undefined, scene);
      const cam = camera(W, H, null, L.bounds, { inset }, scene);
      const keep = keepView(scene);
      const k = W / cam.w;
      const sx = (x) => (x - cam.x) * k;
      const sy = (y) => (y - cam.y) * k;

      // keep 完整位于可用带内，无越界
      expect(sx(keep[0])).toBeGreaterThanOrEqual(-0.5);
      expect(sx(keep[2])).toBeLessThanOrEqual(W + 0.5);
      expect(sy(keep[1])).toBeGreaterThanOrEqual(inset - 0.5);
      expect(sy(keep[3])).toBeLessThanOrEqual(H + 0.5);

      // 零外 pad：横向或纵向至少一轴精确贴边占满
      const fullWidth = Math.abs(sx(keep[0])) < 0.5 && Math.abs(sx(keep[2]) - W) < 0.5;
      const fullHeight = Math.abs(sy(keep[1]) - inset) < 0.5 && Math.abs(sy(keep[3]) - H) < 0.5;
      expect(fullWidth || fullHeight).toBe(true);

      // roomHorizonY 精确位于房间顶部与底部之间（合法有限数值）
      const horizonY = roomHorizonY(cam, k, scene);
      expect(Number.isFinite(horizonY)).toBe(true);
      expect(horizonY).toBeGreaterThan(inset - 20);
      expect(horizonY).toBeLessThan(H);
    }
    expect(roomHorizonY(null, 1, S_LANDSCAPE)).toBe(0);
    expect(roomHorizonY({ y: 0 }, 0, S_LANDSCAPE)).toBe(0);
  });

  test("Memo 浮卡在窄屏 380×780 与极扁 1360×250 下均不溢出视口", () => {
    const rNarrow = memoRect(190, 390, 380, 780, DOCK.band);
    expect(rNarrow.w).toBe(memoWidth(380));
    expect(rNarrow.left).toBeGreaterThanOrEqual(8);
    expect(rNarrow.left + rNarrow.w).toBeLessThanOrEqual(372);
    expect(rNarrow.top).toBeGreaterThanOrEqual(DOCK.band + 4);
    expect(rNarrow.top + rNarrow.h).toBeLessThanOrEqual(774);

    const rFlat = memoRect(680, 140, 1360, 250, DOCK.band);
    expect(rFlat.top).toBeGreaterThanOrEqual(DOCK.band + 4);
    expect(rFlat.top + rFlat.h).toBeLessThanOrEqual(244);
    expect(rFlat.placement === "right" || rFlat.placement === "left").toBe(true);
    expect(rNarrow.h).toBe(178);
    expect(rFlat.h).toBeLessThanOrEqual(148);
  });

  test("inBand 保留 PiP 顶栏空白区域拖拽判断", () => {
    expect(inBand({ local_position: { x: 120, y: 12 } }, 1, MINI.band)).toBe(true);
    expect(inBand({ local_position: { x: 120, y: 60 } }, 1, MINI.band)).toBe(false);
    expect(inBand({}, 1, MINI.band)).toBe(false);
  });
});

describe("layouts/studio-3d.json、keys.json 与模块源码契约", () => {
  test("布局无旧 rail、配备默认展开的 studio-spaces 且默认右侧展开、底部隐藏", () => {
    expect(findNode(LAYOUT, "rail")).toBeNull();
    const topbar = findNode(LAYOUT, "studio-topbar");
    expect(topbar?.size?.px).toBe(40);
    expect(topbar?.content?.mod).toBe("studio-bar");

    const body = findNode(LAYOUT, "studio-body");
    expect(body?.padding).toEqual([6, 8]);
    expect(body?.children?.[0]?.id).toBe("studio-spaces");
    const spacesRail = findNode(LAYOUT, "studio-spaces");
    expect(spacesRail).not.toBeNull();
    expect(spacesRail.hidden).toBe(false);
    expect(spacesRail.size?.px).toBe(236);
    expect(spacesRail.min).toBe(180);
    expect(spacesRail.max).toBe(360);
    expect(spacesRail.content?.mod).toBe("studio-bar");
    expect(spacesRail.content?.props?.role).toBe("spaces-rail");

    const officeRight = findNode(LAYOUT, "office-right");
    expect(officeRight).not.toBeNull();
    expect(officeRight.hidden).toBe(false);
    expect(officeRight.content?.mod).toBe("studio-office");
    expect(officeRight.content?.props?.role).toBe("dock-right");

    const officeBottom = findNode(LAYOUT, "office-bottom");
    expect(officeBottom).not.toBeNull();
    expect(officeBottom.hidden).toBe(true);
    expect(officeBottom.content?.props?.role).toBe("dock-bottom");

    const main = findNode(LAYOUT, "main");
    expect(main?.content?.pane?.header?.content?.mod).toBe("studio-pane");
    expect(main?.content?.pane?.header?.height).toBe(28);
  });

  test("keys.json 绑定 layout:studio-3d 核心快捷键", () => {
    const map = KEYS["layout:studio-3d"];
    expect(map).toBeDefined();
    expect(map["cmd-shift-n"]).toBe("studio-bar.new_session");
    expect(map["ctrl-alt-n"]).toBe("studio-bar.new_session");
    expect(map["ctrl-alt-s"]).toBe("studio-bar.spaces_toggle");
    expect(map["ctrl-alt-p"]).toBe("studio-bar.toggle");
    expect(map["ctrl-alt-d"]).toBe("studio-bar.dock_next");
    expect(map["ctrl-alt-o"]).toBe("studio-bar.orient_next");
    expect(map["cmd-="]).toBe("studio-bar.font_in");
    expect(map["cmd-+"]).toBe("studio-bar.font_in");
    expect(map["cmd--"]).toBe("studio-bar.font_out");
    expect(map["cmd-0"]).toBe("studio-bar.font_reset");
    expect(map["cmd-["]).toBe("studio-bar.prev");
    expect(map["cmd-]"]).toBe("studio-bar.next");
  });

  test("studio-bar/main.js 支持全量空间分组会话树与默认展开", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).not.toContain("max_w(460)");
    expect(barSrc).toContain("sb-spaces-rail-btn");
    expect(barSrc).toContain("sb-new-session-btn");
    expect(barSrc).toContain("new_session");
    expect(barSrc).toContain("-add-sp-");
    expect(barSrc).toContain("openNewSessionInSpace");
    expect(barSrc).toContain("sb-spaces-all-btn");
    expect(barSrc).toContain("spaces-popup");
    expect(barSrc).toContain("spaces-rail");
    expect(barSrc).toContain("spaces_toggle");
    expect(barSrc).toContain("studio-cn.spaces-rail-v2");
    expect(barSrc).toContain("buildSpaceSessionTree");
    expect(barSrc).toContain("mods/studio-bar/faces-3d-v2/");
    expect(barSrc).not.toContain("cozy-");
    expect(barSrc).not.toContain("cn-office");
    expect(barSrc).not.toContain("cn-accounts");
    expect(barSrc).not.toContain("cn-rail");
    expect(barSrc).not.toContain("cn-tabs");
  });

  test("faceIndex 与 place.js lookIndex 完全一致", () => {
    const keys = ["t1", "term-abc", "sess-kimi-9", "space:alpha", "中文会话名", "codex-42"];
    for (const key of keys) {
      expect(faceIndex(key)).toBe(lookIndex(key, S_LANDSCAPE));
      expect(faceIndex(key)).toBeGreaterThanOrEqual(0);
      expect(faceIndex(key)).toBeLessThan(24);
    }
    sharedStore.delete("studio-cn.spaces-rail-v2");
    expect(readSpacesRail()).toBe(true);
  });

  test("buildSpaceSessionTree 完整分组五路 Agent 与普通终端并保持 Tab/Pane 稳定顺序", () => {
    const now = Date.now();
    const spaceList = [
      {
        id: "sp1",
        index: 1,
        name: "核心引擎",
        folder: "/repo/core",
        active: true,
        status: "blocked",
        tabs: [
          { id: "tb1", index: 1, name: "主线", named: true, active: true, status: "working" },
          { id: "tb2", index: 2, name: "2", named: false, active: false, status: null },
        ],
      },
      {
        id: "sp2",
        index: 2,
        name: "移动端",
        folder: "/repo/app",
        active: false,
        status: "done",
        tabs: [{ id: "tb3", index: 1, name: "页面", named: true, active: true, status: "done" }],
      },
    ];
    const paneList = [
      { pane: "p1", tab: "tb1", terminal: "t1", title: "zsh", name: null, focused: true, program: { key: "claude", name: "Claude Code", agent: true } },
      { pane: "p2", tab: "tb1", terminal: "t2", title: "kimi", name: null, focused: false, program: { key: "kimi", name: "Kimi", agent: true } },
      { pane: "p3", tab: "tb2", terminal: "t3", title: "zsh", name: "日志监控", focused: false, program: { key: "shell", name: "zsh", shell: true } },
      { pane: "p4", tab: "tb3", terminal: "t4", title: "gemini", name: null, focused: false, program: { key: "gemini", name: "Gemini", agent: true } },
    ];
    const termList = [
      { address: "t1", state: "live", cwd: "/repo/core", foreground: { pid: 101, cwd: "/repo/core" }, program: { key: "claude", name: "Claude Code" } },
      { address: "t2", state: "live", cwd: "/repo/core", foreground: { pid: 102, cwd: "/repo/core" }, program: { key: "kimi", name: "Kimi" } },
      { address: "t3", state: "live", cwd: "/repo/core", foreground: { pid: 103, cwd: "/repo/core" }, program: { key: "shell", name: "zsh" } },
      { address: "t4", state: "live", cwd: "/repo/app", foreground: { pid: 104, cwd: "/repo/app" }, program: { key: "gemini", name: "Gemini" } },
    ];
    const agentList = [
      { address: "t1", pane: "p1", space: "sp1", tab: "tb1", status: "working", app: "claude-code", since: now - 120000, title: "重构调度", program: { key: "claude", name: "Claude Code", agent: true } },
      { address: "t2", pane: "p2", space: "sp1", tab: "tb1", status: "blocked", app: "kimi", since: now - 60000, title: "修权限", program: { key: "kimi", name: "Kimi", agent: true } },
      { address: "t4", pane: "p4", space: "sp2", tab: "tb3", status: "done", app: "gemini", since: now - 180000, title: "补单测", program: { key: "gemini", name: "Gemini", agent: true } },
    ];
    const scanSessions = [
      { sessionId: "s-claude", pid: 101, agent: "claude", status: "busy", cwd: "/repo/core", customTitle: "重构调度器", statusUpdatedAt: now - 120000 },
      { sessionId: "s-kimi", pid: 102, agent: "kimi", status: "waiting", cwd: "/repo/core", identity: { firstPrompt: "修复空间栏折叠问题" }, statusUpdatedAt: now - 60000 },
      { sessionId: "s-codex", pid: 205, agent: "codex", status: "idle", cwd: "/repo/app/sub", customTitle: "Codex 审查", statusUpdatedAt: now - 300000 },
      { sessionId: "s-orphan", pid: 999, agent: "codex", status: "approve", cwd: "/outside/place", customTitle: "游离任务", statusUpdatedAt: now - 30000 },
    ];
    const places = { t4: { topic: "Gemini 覆盖率验证" } };

    const groups = buildSpaceSessionTree(spaceList, agentList, termList, paneList, scanSessions, places, { now, focusedTerminal: "t1" });
    expect(groups.length).toBe(3);

    // Space 1：严格按 tabOrder -> paneOrder -> key 排列（tb1: p1 Claude -> p2 Kimi；tb2: p3 终端）
    expect(groups[0].id).toBe("sp1");
    expect(groups[0].alertCount).toBe(1);
    expect(groups[0].sessions.map((s) => `${s.badge}:${s.state}`)).toEqual([
      "Claude:working",
      "Kimi:needs",
      "Shell:shell",
    ]);
    expect(groups[0].sessions[0].active).toBe(true);
    expect(groups[0].sessions[0].jumpTarget).toEqual({ spaceId: "sp1", tabId: "tb1", paneId: "p1", terminalAddress: "t1" });
    expect(groups[0].sessions[1].avatar).toBe(`mods/studio-bar/faces-3d-v2/${lookIndex("t2", S_LANDSCAPE)}.png`);
    expect(groups[0].sessions[2].title).toBe("日志监控");

    // Space 2：按 cwd 前缀归入的 Codex + Gemini（有 Tab 的 Gemini 在前，无 Tab 游离的 Codex 在后）
    expect(groups[1].id).toBe("sp2");
    expect(groups[1].sessions.length).toBe(2);
    expect(groups[1].sessions.map((s) => s.badge)).toEqual(["Gemini", "Codex"]);
    expect(groups[1].sessions.find((s) => s.badge === "Gemini")?.title).toBe("页面");

    // 游离会话不丢数据，落入「Other Sessions」
    expect(groups[2].other).toBe(true);
    expect(groups[2].name).toBe("Other Sessions");
    expect(groups[2].sessions[0].state).toBe("approve");
  });

  test("buildSpaceSessionTree 顺序稳定：状态翻转/焦点切换/时间戳更新/改名均不改变顺序", () => {
    const baseNow = 1735300000000;
    const spaceList = [
      {
        id: "sp-stable",
        index: 1,
        name: "稳定测试",
        folder: "/repo/stable",
        active: true,
        status: "working",
        tabs: [
          { id: "tb-1", index: 1, name: "一号", named: true, active: true, status: "working" },
          { id: "tb-2", index: 2, name: "二号", named: true, active: false, status: "idle" },
          { id: "tb-3", index: 3, name: "三号", named: true, active: false, status: "done" },
        ],
      },
    ];
    const paneList = [
      { pane: "p-1a", tab: "tb-1", terminal: "t-1a", title: "claude", focused: true, program: { key: "claude", name: "Claude Code", agent: true } },
      { pane: "p-1b", tab: "tb-1", terminal: "t-1b", title: "kimi", focused: false, program: { key: "kimi", name: "Kimi", agent: true } },
      { pane: "p-2", tab: "tb-2", terminal: "t-2", title: "codex", focused: false, program: { key: "codex", name: "Codex", agent: true } },
      { pane: "p-3", tab: "tb-3", terminal: "t-3", title: "zsh", focused: false, program: { key: "shell", name: "zsh", shell: true } },
    ];
    const termList = [
      { address: "t-1a", state: "live", cwd: "/repo/stable", foreground: { pid: 11, cwd: "/repo/stable" }, program: { key: "claude", name: "Claude Code" } },
      { address: "t-1b", state: "live", cwd: "/repo/stable", foreground: { pid: 12, cwd: "/repo/stable" }, program: { key: "kimi", name: "Kimi" } },
      { address: "t-2", state: "live", cwd: "/repo/stable", foreground: { pid: 13, cwd: "/repo/stable" }, program: { key: "codex", name: "Codex" } },
      { address: "t-3", state: "live", cwd: "/repo/stable", foreground: { pid: 14, cwd: "/repo/stable" }, program: { key: "shell", name: "zsh" } },
    ];

    const runCase = ({ statuses, updatedAts, focusedTerminal, aliases, titles }) => {
      const scanSessions = [
        { sessionId: "sc-1a", pid: 11, agent: "claude", status: statuses["t-1a"], cwd: "/repo/stable", customTitle: titles["t-1a"], startedAt: baseNow - 500000, statusUpdatedAt: updatedAts["t-1a"] },
        { sessionId: "sc-1b", pid: 12, agent: "kimi", status: statuses["t-1b"], cwd: "/repo/stable", customTitle: titles["t-1b"], startedAt: baseNow - 400000, statusUpdatedAt: updatedAts["t-1b"] },
        { sessionId: "sc-2", pid: 13, agent: "codex", status: statuses["t-2"], cwd: "/repo/stable", customTitle: titles["t-2"], startedAt: baseNow - 300000, statusUpdatedAt: updatedAts["t-2"] },
        // 无对应 Herdr Tab 的游离外部会话（按 startedAt 固定排在有 Tab 会话之后）
        { sessionId: "ext-late", pid: 901, agent: "codex", status: statuses["ext-late"], cwd: "/repo/stable/sub", customTitle: titles["ext-late"], startedAt: baseNow - 100000, statusUpdatedAt: updatedAts["ext-late"] },
        { sessionId: "ext-early", pid: 902, agent: "gemini", status: statuses["ext-early"], cwd: "/repo/stable/sub", customTitle: titles["ext-early"], startedAt: baseNow - 200000, statusUpdatedAt: updatedAts["ext-early"] },
      ];
      return buildSpaceSessionTree(spaceList, [], termList, paneList, scanSessions, {}, { now: baseNow, focusedTerminal, aliases })[0];
    };

    const baseline = runCase({
      statuses: { "t-1a": "busy", "t-1b": "idle", "t-2": "idle", "ext-late": "busy", "ext-early": "idle" },
      updatedAts: { "t-1a": baseNow - 1000, "t-1b": baseNow - 2000, "t-2": baseNow - 3000, "ext-late": baseNow - 500, "ext-early": baseNow - 4000 },
      focusedTerminal: "t-1a",
      aliases: { spaces: {}, sessions: {} },
      titles: { "t-1a": "甲", "t-1b": "乙", "t-2": "丙", "ext-late": "外晚", "ext-early": "外早" },
    });
    const expectedKeys = ["t-1a", "t-1b", "t-2", "t-3", "ext-early", "ext-late"];
    expect(baseline.sessions.map((s) => s.key)).toEqual(expectedKeys);
    expect(baseline.alertCount).toBe(0);
    expect(baseline.workingCount).toBe(2);
    expect(baseline.doneCount).toBe(3);

    // 翻转状态 + 切换焦点 + 更新时间戳 + 改名（含自定义别名）
    const flipped = runCase({
      statuses: { "t-1a": "idle", "t-1b": "waiting", "t-2": "approve", "ext-late": "idle", "ext-early": "waiting" },
      updatedAts: { "t-1a": baseNow - 90000, "t-1b": baseNow - 10, "t-2": baseNow - 5, "ext-late": baseNow - 80000, "ext-early": baseNow - 1 },
      focusedTerminal: "t-2",
      aliases: { spaces: {}, sessions: { "t-1a": "Z自定义", "t-2": "A置顶名" } },
      titles: { "t-1a": "zzz", "t-1b": "aaa", "t-2": "000", "ext-late": "000晚", "ext-early": "zzz早" },
    });
    expect(flipped.sessions.map((s) => s.key)).toEqual(expectedKeys);
    expect(flipped.alertCount).toBe(3);
    expect(flipped.workingCount).toBe(0);
    expect(flipped.doneCount).toBe(2);
    expect(flipped.sessions.find((s) => s.key === "t-2")?.active).toBe(true);
    expect(flipped.sessions.find((s) => s.key === "t-1a")?.title).toBe("Z自定义");
    expect(flipped.sessions.find((s) => s.key === "t-2")?.title).toBe("A置顶名");
  });

  test("选中会话高亮 Token、竖条与失焦兜底回归测试", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).toContain('selectedBg: "#DBEAFE"');
    expect(barSrc).toContain('selectedBorder: "#93C5FD"');
    expect(barSrc).toContain('selectedText: "#1D4ED8"');
    expect(barSrc).toContain('selectedBg: "#1E3A5F"');
    expect(barSrc).toContain('selectedBorder: "#38BDF880"');
    expect(barSrc).toContain('selectedText: "#7DD3FC"');
    expect(barSrc).toContain("s-bar-");

    const spaceList = [
      {
        id: "sp-a",
        index: 1,
        name: "主空间",
        folder: "/repo/a",
        active: true,
        tabs: [
          { id: "tb-a1", index: 1, name: "后台", named: true, active: false },
          { id: "tb-a2", index: 2, name: "当前", named: true, active: true },
        ],
      },
      {
        id: "sp-b",
        index: 2,
        name: "副空间",
        folder: "/repo/b",
        active: false,
        tabs: [
          { id: "tb-b1", index: 1, name: "副线", named: true, active: true },
        ],
      },
    ];
    const paneList = [
      { pane: "pa1", tab: "tb-a1", terminal: "ta1", focused: false, program: { key: "shell", name: "zsh", shell: true } },
      { pane: "pa2-lead", tab: "tb-a2", terminal: "ta2-1", focused: false, program: { key: "claude", name: "Claude Code", agent: true } },
      { pane: "pa2-sub", tab: "tb-a2", terminal: "ta2-2", focused: false, program: { key: "kimi", name: "Kimi", agent: true } },
      { pane: "pb1", tab: "tb-b1", terminal: "tb1", focused: false, program: { key: "codex", name: "Codex", agent: true } },
    ];
    const termList = [
      { address: "ta1", state: "live", cwd: "/repo/a" },
      { address: "ta2-1", state: "live", cwd: "/repo/a" },
      { address: "ta2-2", state: "live", cwd: "/repo/a" },
      { address: "tb1", state: "live", cwd: "/repo/b" },
    ];

    // 1. focusedTerminal 为 null 且所有 pane.focused === false：兜底高亮活跃 Space & Tab 的主会话 ta2-1
    const fallbackGroups = buildSpaceSessionTree(spaceList, [], termList, paneList, [], {}, { focusedTerminal: null });
    const fallbackActiveKeys = fallbackGroups.flatMap((g) => g.sessions).filter((s) => s.active).map((s) => s.key);
    expect(fallbackActiveKeys).toEqual(["ta2-1"]);

    // 2. focusedTerminal 指向具体终端 ta2-2：精准只有 ta2-2 高亮
    const focusedGroups = buildSpaceSessionTree(spaceList, [], termList, paneList, [], {}, { focusedTerminal: "ta2-2" });
    const focusedActiveKeys = focusedGroups.flatMap((g) => g.sessions).filter((s) => s.active).map((s) => s.key);
    expect(focusedActiveKeys).toEqual(["ta2-2"]);
  });

  test("工作中会话与空间分组呼吸提示及 .loop 唯一 ID 校验", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).toContain("-s-work-");
    expect(barSrc).toContain("-s-wdot-");
    expect(barSrc).toContain("-s-adot-");
    expect(barSrc).toContain("-s-bar-");
    expect(barSrc).toContain('"Working"');
    expect(barSrc).toContain('"Done"');
    expect(barSrc).toContain("-s-dot-");
    expect(barSrc).toContain("-grp-dot-");
    expect(barSrc).toContain("-grp-wdot-");
    // 双行大卡片：状态胶囊与模型徽章全状态并行清晰展示，不互相隐藏
    expect(barSrc).toContain('const cardH = mode === "popup" ? 48 : 52;');
    expect(barSrc).toContain('const avatarSize = mode === "popup" ? 30 : 34;');
    expect(barSrc).toContain("modelLabel");
    expect(barSrc).toContain("s.modelLabel || s.badge");
    expect(barSrc).not.toContain('s.badge && s.badge !== "Shell" && !isWorking');

    // 确认每处 .loop("opacity" 所在的链式元素均包含唯一 .id(...)
    const loopMatches = [...barSrc.matchAll(/\.loop\("opacity"/g)];
    expect(loopMatches.length).toBeGreaterThanOrEqual(5);
    for (const m of loopMatches) {
      const divStart = barSrc.lastIndexOf("div()", m.index);
      const before = barSrc.slice(divStart >= 0 ? divStart : Math.max(0, m.index - 640), m.index);
      expect(before).toContain(".id(");
    }
  });

  test("formatShortModel 与 detectModelLabel 提取真实模型标签并回退 Agent 名", () => {
    expect(formatShortModel("claude-opus-4-6")).toBe("Opus 4.6");
    expect(formatShortModel("anthropic/claude-opus-4")).toBe("Opus 4");
    expect(formatShortModel("claude-sonnet-4-5")).toBe("Sonnet 4.5");
    expect(formatShortModel("claude-sonnet-4-20250514")).toBe("Sonnet 4");
    expect(formatShortModel("claude-haiku-4-5")).toBe("Haiku 4.5");
    expect(formatShortModel("gpt-5.3-codex")).toBe("GPT-5.3");
    expect(formatShortModel("gpt-5.2")).toBe("GPT-5.2");
    expect(formatShortModel("gemini-2.5-pro")).toBe("2.5 Pro");
    expect(formatShortModel("gemini-3-flash")).toBe("3 Flash");
    expect(formatShortModel("kimi-k2.5")).toBe("K2.5");
    expect(formatShortModel("kimi-k2")).toBe("K2");
    expect(formatShortModel("provider/very-long-custom-model-name-xyz")).toBe("very-long-custom-m");
    expect(formatShortModel("")).toBe("");

    // 从 raw.model / agent.report.model / argv 提取
    expect(detectModelLabel({ agent: "claude", model: "claude-opus-4-6" }, null, null, null)).toBe("Claude · Opus 4.6");
    expect(detectModelLabel({ agent: "codex" }, { report: { model: "gpt-5.3-codex" } }, null, null)).toBe("Codex · GPT-5.3");
    expect(detectModelLabel(null, { app: "gemini", program: { key: "gemini", name: "Gemini", agent: true } }, { argv: ["gemini", "--model", "gemini-2.5-pro"] }, null)).toBe("Gemini · 2.5 Pro");
    expect(detectModelLabel(null, null, { argv: ["kimi", "--model=kimi-k2.5"], program: { key: "kimi", name: "Kimi", agent: true } }, null)).toBe("Kimi · K2.5");
    // 无具体模型字段时安全回退 Agent 名或「Shell」
    expect(detectModelLabel(null, { program: { key: "antigravity", name: "Antigravity", agent: true } }, null, null)).toBe("Antigravity");
    expect(detectModelLabel(null, null, { program: { key: "shell", name: "zsh", shell: true } }, null)).toBe("Shell");
  });

  test("白天/黑夜自动与手动切换逻辑及源码契约", () => {
    const at = (h, m) => {
      const d = new Date(2026, 11, 28, h, m, 0, 0);
      return d;
    };
    expect(resolveDayNightTone("auto", at(5, 59))).toBe("dark");
    expect(resolveDayNightTone("auto", at(6, 0))).toBe("light");
    expect(resolveDayNightTone("auto", at(12, 30))).toBe("light");
    expect(resolveDayNightTone("auto", at(18, 59))).toBe("light");
    expect(resolveDayNightTone("auto", at(19, 0))).toBe("dark");
    expect(resolveDayNightTone("auto", at(23, 30))).toBe("dark");

    expect(resolveDayNightTone("light", at(2, 0))).toBe("light");
    expect(resolveDayNightTone("dark", at(12, 0))).toBe("dark");

    expect(nextDayNightMode("auto")).toBe("light");
    expect(nextDayNightMode("light")).toBe("dark");
    expect(nextDayNightMode("dark")).toBe("auto");

    sharedStore.delete(DAYNIGHT_KEY);
    localStore.delete(DAYNIGHT_KEY);
    expect(readDayNightMode()).toBe("auto");

    writeDayNightMode("dark");
    expect(readDayNightMode()).toBe("dark");
    expect(sharedStore.get(DAYNIGHT_KEY)).toBe("dark");
    expect(localStore.get(DAYNIGHT_KEY)).toBe("dark");

    sharedStore.delete(DAYNIGHT_KEY);
    expect(readDayNightMode()).toBe("dark");

    sharedStore.set(DAYNIGHT_KEY, "invalid-mode");
    localStore.set(DAYNIGHT_KEY, "invalid-mode");
    expect(readDayNightMode()).toBe("auto");

    sharedStore.delete(DAYNIGHT_KEY);
    localStore.delete(DAYNIGHT_KEY);

    expect(SCENE_TONE_KEY).toBe("studio-cn.scene-tone");
    expect(OFFICE_DAYNIGHT_KEY).toBe("studio-cn.daynight");
    expect(OFFICE_SCENE_TONE_KEY).toBe("studio-cn.scene-tone");

    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).toContain("sb-theme-btn");
    expect(barSrc).toContain("SCENE_TONE_KEY");
    expect(barSrc).toContain("setShared(SCENE_TONE_KEY");
    expect(barSrc).not.toContain('run("app.theme"');
    expect(barSrc).not.toContain("writeAppearanceSetting");
    expect(barSrc).not.toContain("nextAppearanceSettings");
    expect(barSrc).not.toContain("appearance");
    expect(barSrc).not.toContain("PathBuilder");
    expect(barSrc).not.toContain("arc_to");
    expect(barSrc).toContain("theme_next");
    expect(barSrc).toContain("theme_auto");
    expect(barSrc).toContain("theme_light");
    expect(barSrc).toContain("theme_dark");
    expect(barSrc).toContain("if (this.isCheck || checking()) return;");
  });

  test("场景独立昼夜：全局 theme() 保持暗色时仅切换 studio-office 资产与外观", () => {
    const savedBg = mockThemeBg;
    const savedMode = sharedStore.get(OFFICE_DAYNIGHT_KEY);
    const savedTone = sharedStore.get(OFFICE_SCENE_TONE_KEY);
    const collectImages = (el, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (rec.tag === "image" && typeof rec.src === "string") out.push(rec.src);
      for (const child of rec.children) collectImages(child, out);
      return out;
    };
    const view = {
      demo: true,
      stage: { w: 380, h: 780 },
      sel: null,
      camFocus: false,
      dockMode: () => "right",
      orientMode: () => "portrait",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1分",
      emptyMessage: () => "空",
    };
    const items = [
      { sessionId: "dn-1", group: "working", raw: { cwd: "/demo/a" }, title: "编码", lastSentence: "开发中", viewed: false },
    ];
    try {
      // 全局主题始终为深色（终端与侧栏保持暗色不变）
      mockThemeBg = "#131720";

      // 1. 强制白天模式
      sharedStore.set(OFFICE_DAYNIGHT_KEY, "light");
      sharedStore.set(OFFICE_SCENE_TONE_KEY, "dark");
      expect(appearance()).toBe("light");
      const lightImgs = collectImages(officeView(view, items, 10000, { dock: true, scenes: SCENES, orientMode: "portrait" }));
      expect(lightImgs.some((s) => s.includes("art/light/room-portrait.svg"))).toBe(true);
      expect(lightImgs.some((s) => s.includes("art/light/people-3d-v2/"))).toBe(true);
      expect(lightImgs.some((s) => s.includes("art/dark/room-portrait.svg"))).toBe(false);

      // 2. 强制黑夜模式
      sharedStore.set(OFFICE_DAYNIGHT_KEY, "dark");
      sharedStore.set(OFFICE_SCENE_TONE_KEY, "light");
      expect(appearance()).toBe("dark");
      const darkImgs = collectImages(officeView(view, items, 10000, { dock: true, scenes: SCENES, orientMode: "portrait" }));
      expect(darkImgs.some((s) => s.includes("art/dark/room-portrait.svg"))).toBe(true);
      expect(darkImgs.some((s) => s.includes("art/dark/people-3d-v2/"))).toBe(true);
      expect(darkImgs.some((s) => s.includes("art/light/room-portrait.svg"))).toBe(false);

      // 3. 自动模式：显式时间按 06:00~19:00 切换，无参优先跟随 studio-cn.scene-tone
      sharedStore.set(OFFICE_DAYNIGHT_KEY, "auto");
      const at = (h, m) => new Date(2026, 11, 28, h, m, 0, 0);
      expect(appearance(at(5, 59))).toBe("dark");
      expect(appearance(at(6, 0))).toBe("light");
      expect(appearance(at(18, 59))).toBe("light");
      expect(appearance(at(19, 0))).toBe("dark");
      sharedStore.set(OFFICE_SCENE_TONE_KEY, "light");
      expect(appearance()).toBe("light");
      sharedStore.set(OFFICE_SCENE_TONE_KEY, "dark");
      expect(appearance()).toBe("dark");

      // 4. 清除两个 key 后回退到 Herdr 全局 theme().background 亮度计算
      sharedStore.delete(OFFICE_DAYNIGHT_KEY);
      sharedStore.delete(OFFICE_SCENE_TONE_KEY);
      mockThemeBg = "#131720";
      expect(appearance()).toBe("dark");
      mockThemeBg = "#F7F8FA";
      expect(appearance()).toBe("light");
    } finally {
      mockThemeBg = savedBg;
      if (savedMode === undefined) sharedStore.delete(OFFICE_DAYNIGHT_KEY);
      else sharedStore.set(OFFICE_DAYNIGHT_KEY, savedMode);
      if (savedTone === undefined) sharedStore.delete(OFFICE_SCENE_TONE_KEY);
      else sharedStore.set(OFFICE_SCENE_TONE_KEY, savedTone);
    }
  });

  test("studio-office/main.js 移除 strip 与 scan.sh 轮询并对接共享总线", () => {
    const src = readText("mods/studio-office/main.js");
    expect(src).toContain('import S_WIDE from "./scene-wide.js"');
    expect(src).toContain("studio-cn.scan");
    expect(src).toContain("studio-cn.scan-req");
    expect(src).toContain("token: String(next)");
    expect(src).toContain("studio-cn.dock");
    expect(src).toContain("studio-cn.orient");
    expect(src).toContain("studio-cn.filter");
    expect(src).toContain("studio-cn.places");
    expect(src).not.toContain('role === "strip"');
    expect(src).not.toContain("scan.sh");
    expect(src).not.toContain("POLL_MS");
    expect(src).not.toContain("CozyOffice");
  });

  test("studio-pane/main.js 极简洁净且消费 studio-cn.places 与 studio-cn.aliases", () => {
    const src = readText("mods/studio-pane/main.js");
    expect(src).toContain("studio-cn.places");
    expect(src).toContain("studio-cn.aliases");
    expect(src).toContain("pane.zoom");
    expect(src).toContain("pane.close");
    expect(src).not.toContain("cozy-");
    expect(src).not.toContain("cn-pane");
    expect(src).not.toContain("cn-tabs");
  });
});

describe("自定义空间与会话别名同步 (studio-cn.aliases)", () => {
  const resetMocks = () => {
    sharedStore.clear();
    localStore.clear();
    mockAgents = [];
    mockTerminals = [];
    mockPanes = [];
    mockProps = {};
  };

  test("readAliases 缺失安全回退且过滤空白/非法值", () => {
    resetMocks();
    expect(ALIASES_KEY).toBe("studio-cn.aliases");
    expect(readAliases()).toEqual({ spaces: {}, sessions: {} });

    sharedStore.set(ALIASES_KEY, {
      spaces: { "sp-1": "  核心网关  ", "sp-2": "   " },
      sessions: { t1: "  支付重构  ", s2: "" },
    });
    expect(readAliases()).toEqual({
      spaces: { "sp-1": "核心网关" },
      sessions: { t1: "支付重构" },
    });
    expect(aliasForSpace("sp-1")).toBe("核心网关");
    expect(aliasForSpace("sp-2")).toBeNull();
    expect(aliasForSession(["missing", "t1"])).toBe("支付重构");
    expect(aliasForSession(["missing", "s2"])).toBeNull();
    expect(topicOf({ firstPrompt: "默认主题" }, null, null, "手动别名")).toBe("手动别名");
    resetMocks();
  });

  test("studio-office buildModel / placesOf / matches 优先使用自定义空间名与会话名，清除后回退", () => {
    resetMocks();
    mockTerminals = [
      { address: "t-1", state: "live", foreground: { pid: 101, cwd: "/repo/billing" }, cwd: "/repo/billing" },
    ];
    mockAgents = [
      { address: "t-1", pane: "p-1", space: "sp-bill", space_name: "orig-space", tab: "tab-1", status: "working", app: "claude-code", seq: 1 },
      { address: "t-2", pane: "p-2", space: "sp-gw", space_name: "gateway-raw", tab: "tab-2", status: "blocked", app: "codex", program: { name: "codex" }, title: "默认网关任务", seq: 2 },
    ];

    const office = new StudioOffice();
    office.demo = false;
    office.sessions = [
      {
        t: "s",
        sessionId: "sess-1",
        pid: 101,
        status: "busy",
        cwd: "/repo/billing",
        name: "默认对账会话",
        location: "orig-loc",
        statusUpdatedAt: 1000,
        lastMeaningfulAt: 1000,
        where: { terminalId: "t-1" },
      },
    ];
    office.seen = [];
    office.viewed = [];
    office.snoozed = {};
    office.since = {};
    office.query = "";
    office.showAllDone = true;
    office.showAllDoneInOffice = true;
    office.meta = { roots: 0, pages: [], unreadablePages: [] };

    // 1. 设置空间与会话自定义别名
    sharedStore.set(ALIASES_KEY, {
      spaces: { "sp-bill": "财务中台", "sp-gw": "边缘网关" },
      sessions: { "t-1": "结算主线", "tab-2": "紧急热修复" },
    });

    const dataWithAlias = office.viewData(2000);
    const s1 = dataWithAlias.model.working.find((it) => it.sessionId === "sess-1");
    const s2 = dataWithAlias.model.attention.find((it) => it.sessionId === "agent:t-2");
    expect(s1.title).toBe("结算主线");
    expect(s1.topic).toBe("结算主线");
    expect(s1.place).toBe("财务中台");
    expect(s1.spot.label).toBe("财务中台");
    expect(s2.title).toBe("紧急热修复");
    expect(s2.topic).toBe("紧急热修复");
    expect(s2.place).toBe("边缘网关");
    expect(office.places["t-1"].topic).toBe("结算主线");
    expect(office.places["t-1"].space).toBe("财务中台");
    expect(office.places["t-2"].topic).toBe("紧急热修复");
    expect(office.places["t-2"].space).toBe("边缘网关");

    // 搜索可同时命中自定义名与原名
    expect(office.matches(s1, ["结算主线"])).toBe(true);
    expect(office.matches(s1, ["财务中台"])).toBe(true);
    expect(office.matches(s1, ["默认对账会话"])).toBe(true);

    // placesOf 独立调用校验
    const pl = placesOf([s1], { spaces: { "sp-bill": "新空间" }, sessions: { "sess-1": "新会话" } });
    expect(pl["t-1"].topic).toBe("新会话");
    expect(pl["t-1"].space).toBe("新空间");

    // 2. 清除别名后回退默认名
    sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: {} });
    const dataDefault = office.viewData(3000);
    const d1 = dataDefault.model.working.find((it) => it.sessionId === "sess-1");
    const d2 = dataDefault.model.attention.find((it) => it.sessionId === "agent:t-2");
    expect(d1.title).toBe("默认对账会话");
    expect(d1.place).toBe("orig-loc");
    expect(d2.title).toBe("默认网关任务");
    expect(d2.place).toBe("gateway-raw");
    expect(office.places["t-1"].topic).toBeNull();
    resetMocks();
  });

  test("studio-pane 优先渲染自定义会话名并在 tooltip 保留原始上下文，清除后回退", () => {
    resetMocks();
    mockPanes = [
      {
        pane: "p-1",
        terminal: "t-1",
        tab: "tab-1",
        title: "zsh",
        name: null,
        cwd: "/repo/billing",
        branch: "main",
        status: "working",
        program: { name: "claude", agent: true, shell: false },
        focused: true,
        zoomed: false,
      },
    ];
    mockAgents = [{ address: "t-1", pane: "p-1", tab: "tab-1", status: "working" }];
    mockProps = { pane: "p-1", terminal: "t-1" };
    sharedStore.set("studio-cn.places", { "t-1": { key: "API-9", topic: "默认主题" } });

    const pane = new StudioPane();
    pane.init();

    // 1. 命中 terminalAddress 自定义名
    sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: { "t-1": "我的专属窗格" } });
    let tree = pane.render();
    expect(collectText(tree)).toContain("我的专属窗格");
    expect(collectTooltips(tree).some((tip) => tip.includes("Originally: 默认主题"))).toBe(true);

    // 2. 命中 tabId 自定义名
    sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: { "tab-1": "按Tab命名" } });
    tree = pane.render();
    expect(collectText(tree)).toContain("按Tab命名");

    // 3. 清除别名后回退默认主题
    sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: {} });
    tree = pane.render();
    expect(collectText(tree)).toContain("默认主题");
    expect(collectTooltips(tree).some((tip) => tip.includes("Originally:"))).toBe(false);
    resetMocks();
  });

  test("studio-bar/main.js 暴露 studio-cn.aliases / saveSpaceAlias / saveSessionAlias 契约且 312 张真 3D PNG 资产就绪", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    const viewSrc = readText("mods/studio-office/office-view.js");
    expect(barSrc).toContain('ALIASES_KEY = "studio-cn.aliases"');
    expect(barSrc).toContain("export function saveSpaceAlias");
    expect(barSrc).toContain("export function saveSessionAlias");
    expect(barSrc).not.toMatch(/mods\/studio-bar\/faces(?:-3d)?\/[^"']*\.svg/);
    expect(viewSrc).toContain("/people-3d-v2/${d.look}-${d.pose}.png");

    let count = 0;
    for (let i = 0; i < 24; i++) {
      const facePath = resolve(ROOT, `mods/studio-bar/faces-3d-v2/${i}.png`);
      expect(existsSync(facePath)).toBe(true);
      expect(statSync(facePath).size).toBeGreaterThan(0);
      count++;
      for (const tone of ["light", "dark"]) {
        for (const pose of ["stand", "sit", "back", "wave", "cheer", "cup"]) {
          const p = resolve(ROOT, `mods/studio-office/art/${tone}/people-3d-v2/${i}-${pose}.png`);
          expect(existsSync(p)).toBe(true);
          expect(statSync(p).size).toBeGreaterThan(0);
          count++;
        }
      }
    }
    expect(count).toBe(312);
  });
});

describe("办公室全员常显（零筛选/零截断/零搜索隐藏）", () => {
  const resetMocks = () => {
    sharedStore.clear();
    localStore.clear();
    mockAgents = [];
    mockTerminals = [];
    mockPanes = [];
    mockProps = {};
  };

  test("无论 studio-cn.filter、query、seen 或 >5 个已完成会话，viewData 始终返回全部人物", () => {
    resetMocks();
    const now = Date.now();
    const office = new StudioOffice();
    office.demo = false;
    office.showAllDone = false;
    office.showAllDoneInOffice = false;
    office.seen = [`done-1+${Math.floor((now - 10000) / 1000)}`];
    office.viewed = [];
    office.snoozed = {};
    office.since = {};
    office.expanded = new Set();
    office.scroll = { scroll_to_item() {} };
    office.meta = { roots: 0, pages: [], unreadablePages: [] };
    office.sessions = [
      { t: "s", sessionId: "attn-1", status: "waiting", cwd: "/repo/a", name: "等你回复A", statusUpdatedAt: now - 5000, lastMeaningfulAt: now - 5000 },
      { t: "s", sessionId: "work-1", status: "busy", cwd: "/repo/b", name: "开发中B", statusUpdatedAt: now - 4000, lastMeaningfulAt: now - 4000 },
      { t: "s", sessionId: "work-2", status: "busy", cwd: "/repo/b", name: "开发中C", statusUpdatedAt: now - 3000, lastMeaningfulAt: now - 3000 },
      ...Array.from({ length: 8 }, (_, idx) => ({
        t: "s",
        sessionId: `done-${idx + 1}`,
        status: "idle",
        cwd: `/repo/d${idx}`,
        name: `已完成${idx + 1}`,
        statusUpdatedAt: now - 10000 + idx * 1000,
        lastMeaningfulAt: now - 10000 + idx * 1000,
      })),
    ];

    // 即使共享 filter 仅选 working 且输入无匹配搜索词，也绝不隐藏任何人物
    for (const filterVal of [["working"], ["attention"], ["done"], []]) {
      sharedStore.set("studio-cn.filter", filterVal);
      office.query = "不存在的关键词";
      const data = office.viewData(now);
      expect(data.allItems.length).toBe(11);
      expect(data.groups.flatMap((g) => g.items).length).toBe(11);
      expect(data.hiddenDone).toBe(0);
      expect(data.matchedItems.length).toBe(0);
    }

    // 已标 seen 的已完成会话仍留在办公室中，仅标记为 viewed（茶水间休闲态）
    const done1 = office.viewData(now).model.done.find((it) => it.sessionId === "done-1");
    expect(done1).toBeDefined();
    expect(done1.viewed).toBe(true);

    // 搜索匹配仅用于定位高亮，不隐藏其他人
    office.query = "开发中C";
    office.sel = "attn-1";
    const scene = office.sceneData();
    expect(scene.allItems.length).toBe(11);
    expect(scene.matchedItems.map((it) => it.sessionId)).toEqual(["work-2"]);
    expect(office.sel).toBe("work-2");

    // 三个状态胶囊均可循环跳转（working / reply / done）
    const dummyCx = { notify() {}, timer: { after() {} } };
    office.officeJump("working", dummyCx);
    expect(office.sel).toBe("work-1");
    office.officeJump("working", dummyCx);
    expect(office.sel).toBe("work-2");
    office.officeJump("reply", dummyCx);
    expect(office.sel).toBe("attn-1");
    office.officeJump("done", dummyCx);
    expect(office.sel).toBe("done-1");

    // emptyMessage 与 bandParts 不再暴露筛选隐藏态
    sharedStore.set("studio-cn.filter", ["working"]);
    expect(office.emptyMessage()).toBe("All quiet in the studio");
    expect(office.bandParts().filter).toBeUndefined();
    resetMocks();
  });

  test("office-view 顶栏状态胶囊 tooltip 为跳转语义而非筛选语义", () => {
    const view = {
      demo: true,
      stage: { w: 1360, h: 250 },
      sel: null,
      camFocus: false,
      dockMode: () => "bottom",
      orientMode: () => "auto",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1m",
      emptyMessage: () => "All quiet in the studio",
    };
    const items = [
      { sessionId: "d1", group: "attention", raw: { cwd: "/demo/a" }, title: "联调", lastSentence: "Needs you", viewed: false },
      { sessionId: "d2", group: "working", raw: { cwd: "/demo/b" }, title: "编码", lastSentence: "Working", viewed: false },
      { sessionId: "d3", group: "done", raw: { cwd: "/demo/c" }, title: "完成", lastSentence: "Done", viewed: false },
    ];
    const tree = officeView(view, items, Date.now(), { dock: true, scenes: SCENES, orientMode: "auto" });
    const tips = collectTooltips(tree);
    expect(tips.some((t) => t.includes("working · click to jump"))).toBe(true);
    expect(tips.some((t) => t.includes("waiting for you · click to jump"))).toBe(true);
    expect(tips.some((t) => t.includes("done · click to jump"))).toBe(true);
    expect(tips.some((t) => t.includes("filter"))).toBe(false);
  });
});

describe("活水日常漫步与三维步态走路动画", () => {
  test("strollSpots 在三套场景下均返回有效、安全且不踩桌岛的漫步点位", () => {
    for (const scene of [S_LANDSCAPE, S_PORTRAIT, S_WIDE]) {
      const spots = strollSpots(scene);
      const keep = keepView(scene);
      expect(spots.length).toBeGreaterThanOrEqual(8);
      for (const sp of spots) {
        expect(sp.x).toBeGreaterThanOrEqual(keep[0]);
        expect(sp.x).toBeLessThanOrEqual(keep[2]);
        expect(sp.y).toBeGreaterThanOrEqual(keep[1]);
        expect(sp.y).toBeLessThanOrEqual(keep[3]);
        expect(sp.pose === "stand" || sp.pose === "cup").toBe(true);
        // 确认绝不踩上任何工位岛桌面
        for (const is of scene.islands) {
          const onDesk = sp.c >= is.c - 0.3 && sp.c <= is.c + scene.IW + 0.3
            && sp.i >= is.i - 0.5 && sp.i <= is.i + scene.ID + 0.6;
          expect(onDesk).toBe(false);
        }
      }
      // 点位互不重叠
      for (let a = 0; a < spots.length; a++) {
        for (let b = a + 1; b < spots.length; b++) {
          expect(Math.hypot(spots[a].x - spots[b].x, spots[a].y - spots[b].y)).toBeGreaterThanOrEqual(27.5);
        }
      }
    }
  });

  test("stepStroll 仅驱动 idle/done 同事错峰走动，绝不挪动 working/needs/approve", () => {
    const sessions = [
      { id: "w1", space: "s", state: "working" },
      { id: "n1", space: "s", state: "needs" },
      { id: "a1", space: "s", state: "approve" },
      { id: "i1", space: "s", state: "idle" },
      { id: "d1", space: "s", state: "done" },
    ];
    const baseLayout = sceneLayout(sessions, undefined, S_LANDSCAPE);
    const t0 = 10000;
    const init = stepStroll(sessions, null, t0, S_LANDSCAPE, () => 0.25);
    expect(init.moved).toBe(false);
    expect(Object.keys(init.state.byId).sort()).toEqual(["d1", "i1"]);
    expect(init.state.byId.w1).toBeUndefined();
    expect(init.state.byId.n1).toBeUndefined();
    expect(init.state.byId.a1).toBeUndefined();

    // 约 1.2s 后第一位同事立刻出发漫步
    const step1 = stepStroll(sessions, init.state, t0 + 1200, S_LANDSCAPE, () => 0.35);
    expect(step1.moved).toBe(true);
    const movedLayout = sceneLayout(sessions, baseLayout.seats, S_LANDSCAPE, { stroll: step1.state });
    // working / needs / approve 坐标纹丝不动
    for (const fixedId of ["w1", "n1", "a1"]) {
      expect(movedLayout.people[fixedId].feet).toEqual(baseLayout.people[fixedId].feet);
    }
    // 至少一位 idle/done 同事发生真实位移（>= WALK.still）
    const dists = ["i1", "d1"].map((id) => Math.hypot(
      movedLayout.people[id].feet[0] - baseLayout.people[id].feet[0],
      movedLayout.people[id].feet[1] - baseLayout.people[id].feet[1],
    ));
    expect(Math.max(...dists)).toBeGreaterThanOrEqual(WALK.still);

    // 推进到所有人都完成多次切换后，目标点位互不碰撞
    const step2 = stepStroll(sessions, step1.state, t0 + 12000, S_LANDSCAPE, () => 0.72);
    expect(step2.moved).toBe(true);
    const targetIndices = Object.values(step2.state.byId)
      .map((r) => r.targetIdx)
      .filter((x) => x !== null);
    expect(new Set(targetIndices).size).toBe(targetIndices.length);
  });

  test("WALK 步态参数符合清晰立体摇摆要求，officeView 在 walking 与到达态下均正常渲染", () => {
    expect(WALK.bob).toBeGreaterThanOrEqual(6);
    expect(WALK.sway).toBeGreaterThan(0);
    expect(WALK.step).toBeLessThanOrEqual(320);

    const view = {
      demo: true,
      stage: { w: 920, h: 480 },
      sel: null,
      camFocus: false,
      dockMode: () => "right",
      orientMode: () => "landscape",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1分",
      emptyMessage: () => "办公室暂时风平浪静",
    };
    const items = [
      { sessionId: "m1", group: "done", raw: { cwd: "/demo/a" }, title: "散步同事", lastSentence: "我去倒杯水", viewed: true },
      { sessionId: "w1", group: "working", raw: { cwd: "/demo/b" }, title: "专注编码", lastSentence: "开发中", viewed: false },
    ];

    const findId = (el, id) => {
      const rec = el?.__rec;
      if (!rec) return null;
      if (rec.id === id) return rec;
      for (const child of rec.children) {
        const hit = findId(child, id);
        if (hit) return hit;
      }
      return null;
    };

    // 第 1 帧：初始位置
    const t0 = 50000;
    const tree0 = officeView(view, items, t0, { dock: true, scenes: SCENES, orientMode: "landscape" });
    expect(tree0).toBeDefined();
    expect(view.nextWalkEnd).toBeNull();

    // 第 2 帧：切换漫步点位触发真实步行，应出现左右摇摆容器 sway 且记录 nextWalkEnd
    const spots = strollSpots(S_LANDSCAPE);
    const curFeet = view.walks.get("m1").to;
    const farIdx = spots.findIndex((sp) => Math.hypot(sp.x - curFeet[0], sp.y - curFeet[1]) >= 80);
    expect(farIdx).toBeGreaterThanOrEqual(0);
    view.stroll = { byId: { m1: { targetIdx: farIdx, nextMoveAt: t0 + 99999 } }, nextWakeAt: t0 + 99999 };

    const treeWalk = officeView(view, items, t0 + 100, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: new Set() });
    expect(treeWalk).toBeDefined();
    expect(view.nextWalkEnd).toBeGreaterThan(t0 + 100);
    expect(findId(treeWalk, "op-m1-sway0") || findId(treeWalk, "op-m1-sway1")).not.toBeNull();

    // 第 3 帧：到达终点后卸载 sway loop 并清空 nextWalkEnd
    const endAt = view.nextWalkEnd;
    const treeDone = officeView(view, items, endAt + 10, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: new Set() });
    expect(treeDone).toBeDefined();
    expect(view.nextWalkEnd).toBeNull();
    expect(findId(treeDone, "op-m1-sway0") || findId(treeDone, "op-m1-sway1")).toBeNull();
  });

  test("静态家具与座椅拥有永久唯一 uid，人物跨越椅子深度 key 时 od-* ID 与坐标绝不漂移", () => {
    const spots = strollSpots(S_LANDSCAPE);
    // 找一个前排点位（深度较大）与一个后排点位（深度较小），确保跨越椅子深度 key
    const sorted = spots.map((sp, idx) => ({ sp, idx })).sort((a, b) => a.sp.i - b.sp.i);
    const backIdx = sorted[0].idx;
    const frontIdx = sorted[sorted.length - 1].idx;
    expect(sorted[0].sp.i).toBeLessThan(sorted[sorted.length - 1].sp.i);

    const sessions = [
      { id: "mover", space: "s", state: "idle" },
      { id: "coder", space: "s", state: "working" },
    ];
    const staticSnapshot = (L) => {
      const map = new Map();
      for (const d of L.drawables) {
        if (d.kind === "person" || d.kind === "fx") continue;
        expect(typeof d.uid).toBe("string");
        expect(map.has(d.uid)).toBe(false); // 保证 uid 唯一不冲突
        map.set(d.uid, `${d.x},${d.y},${d.w},${d.h}`);
      }
      return map;
    };

    const LFront = sceneLayout(sessions, undefined, S_LANDSCAPE, { stroll: { mover: frontIdx } });
    const LBack = sceneLayout(sessions, LFront.seats, S_LANDSCAPE, { stroll: { mover: backIdx } });
    const sFront = staticSnapshot(LFront);
    const sBack = staticSnapshot(LBack);
    expect([...sFront.keys()].sort()).toEqual([...sBack.keys()].sort());
    for (const [uid, box] of sFront.entries()) {
      expect(sBack.get(uid)).toBe(box);
    }

    // 验证 officeView 渲染树中所有 od-* 节点 ID 集合完全一致
    const collectOdIds = (el, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (typeof rec.id === "string" && rec.id.startsWith("od-")) out.push(rec.id);
      for (const child of rec.children) collectOdIds(child, out);
      return out;
    };
    const view = {
      demo: true,
      stage: { w: 920, h: 480 },
      sel: null,
      camFocus: false,
      dockMode: () => "right",
      orientMode: () => "landscape",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1分",
      emptyMessage: () => "办公室暂时风平浪静",
    };
    const items = [
      { sessionId: "mover", group: "done", raw: { cwd: "/demo/a" }, title: "散步", lastSentence: "路过", viewed: true },
      { sessionId: "coder", group: "working", raw: { cwd: "/demo/b" }, title: "编码", lastSentence: "开发中", viewed: false },
    ];
    view.stroll = { byId: { mover: { targetIdx: frontIdx, nextMoveAt: 99999 } } };
    const odFront = collectOdIds(officeView(view, items, 1000, { dock: true, scenes: SCENES, orientMode: "landscape" }));
    view.stroll = { byId: { mover: { targetIdx: backIdx, nextMoveAt: 99999 } } };
    const odBack = collectOdIds(officeView(view, items, 2000, { dock: true, scenes: SCENES, orientMode: "landscape" }));
    expect(new Set(odFront).size).toBe(odFront.length);
    expect([...odFront].sort()).toEqual([...odBack].sort());
  });

  test("移除贴纸假手与全身抖动，接入原生 3D 双帧工作动画（sit/back a↔b 硬切错峰 + 按需心跳）", () => {
    // 确认 cast-colors.js 已删除、源码无 work-hands / cast-colors / 未验证动画 API
    expect(existsSync(resolve(ROOT, "mods/studio-office/cast-colors.js"))).toBe(false);
    expect(readText("mods/studio-office/place.js")).not.toContain("work-hands");
    const viewSrc = readText("mods/studio-office/office-view.js");
    expect(viewSrc).not.toContain("work-hands");
    expect(viewSrc).not.toContain("cast-colors");
    expect(viewSrc).not.toMatch(/\.(?:rotate|scale|transform)\(/);
    expect(WORK_ANIM_LOOKS instanceof Set).toBe(true);
    expect(WORK_ANIM_LOOKS.size).toBe(24);
    for (let i = 0; i < 24; i++) {
      expect(WORK_ANIM_LOOKS.has(i)).toBe(true);
    }
    expect(readText("mods/studio-office/main.js")).toContain("cx.timer.every(240, (cx) => this.workTick(cx))");

    // 校验全员 24 人 v3 双帧精灵图（亮/暗 × sit/back × a/b = 192 张）全部存在且非空
    const missingFrames = [];
    for (const tone of ["light", "dark"]) {
      for (let i = 0; i < 24; i++) {
        for (const frame of ["sit-a", "sit-b", "back-a", "back-b"]) {
          const p = resolve(ROOT, `mods/studio-office/art/${tone}/people-3d-v2/${i}-${frame}.png`);
          if (!existsSync(p) || statSync(p).size <= 0) missingFrames.push(`${tone}/${i}-${frame}.png`);
        }
      }
    }
    expect(missingFrames).toEqual([]);

    // 三套场景均不再生成任何 work-hands drawable
    for (const scene of [S_LANDSCAPE, S_PORTRAIT, S_WIDE]) {
      const L = sceneLayout([
        { id: "w1", space: "s", state: "working" },
        { id: "w2", space: "s", state: "working" },
        { id: "i1", space: "s", state: "idle" },
      ], undefined, scene);
      expect(L.drawables.some((d) => d.name === "work-hands")).toBe(false);
    }

    const collectImages = (el, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (rec.tag === "image" && typeof rec.src === "string") out.push(rec.src);
      for (const child of rec.children) collectImages(child, out);
      return out;
    };
    const collectByPrefix = (el, prefix, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (typeof rec.id === "string" && rec.id.startsWith(prefix)) out.push(rec);
      for (const child of rec.children) collectByPrefix(child, prefix, out);
      return out;
    };
    const findId = (el, id) => {
      const rec = el?.__rec;
      if (!rec) return null;
      if (rec.id === id) return rec;
      for (const child of rec.children) {
        const hit = findId(child, id);
        if (hit) return hit;
      }
      return null;
    };

    const lookW1 = lookIndex("w1", S_LANDSCAPE);
    const lookW2 = lookIndex("w2", S_LANDSCAPE);
    const lookI1 = lookIndex("i1", S_LANDSCAPE);
    const items = [
      { sessionId: "w1", group: "working", raw: { cwd: "/demo/a" }, title: "编码A", lastSentence: "开发中", viewed: false },
      { sessionId: "w2", group: "working", raw: { cwd: "/demo/a" }, title: "编码B", lastSentence: "开发中", viewed: false },
      { sessionId: "i1", group: "done", raw: { cwd: "/demo/b" }, title: "喝茶", lastSentence: "摸鱼中", viewed: true },
    ];
    const makeView = (workPhase = 0) => ({
      demo: true,
      stage: { w: 920, h: 480 },
      sel: null,
      camFocus: false,
      workPhase,
      dockMode: () => "right",
      orientMode: () => "landscape",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1分",
      emptyMessage: () => "办公室暂时风平浪静",
    });

    // 1. 仅让 w1 命中 workAnimLooks：w1 渲染原生双帧 a/b 且零全身抖动，w2 回退单帧
    const view = makeView(0);
    const t0 = 30000;
    const partialSet = new Set([lookW1]);
    const tree0 = officeView(view, items, t0, { dock: true, scenes: SCENES, orientMode: "landscape", workAnimLooks: partialSet });
    expect(view.hasActiveWorkAnim).toBe(true);
    expect(collectByPrefix(tree0, "od-hands-").length).toBe(0);
    expect(collectByPrefix(tree0, "op-w").filter((r) => /-work\d+$/.test(r.id)).length).toBe(0);
    expect(collectByPrefix(tree0, "op-w").filter((r) => /-glow\d+$/.test(r.id)).length).toBe(0);

    const w1Wa0 = findId(tree0, "op-w1-wa-0") || findId(tree0, "op-w1-wa-1");
    const w1Wb0 = findId(tree0, "op-w1-wb-0") || findId(tree0, "op-w1-wb-1");
    const w1P0 = findId(tree0, "op-w1-p0") || findId(tree0, "op-w1-p1");
    expect(w1Wa0).not.toBeNull();
    expect(w1Wb0).not.toBeNull();
    expect(w1P0.loops.length).toBe(0); // 身体和头 100% 稳稳不动，零抖动 loop

    const w1Imgs = collectImages({ __rec: w1P0 });
    expect(w1Imgs.some((s) => s.endsWith(`/${lookW1}-sit-a.png`) || s.endsWith(`/${lookW1}-back-a.png`))).toBe(true);
    expect(w1Imgs.some((s) => s.endsWith(`/${lookW1}-sit-b.png`) || s.endsWith(`/${lookW1}-back-b.png`))).toBe(true);

    // w2 未命中时回退单帧
    if (lookW2 !== lookW1) {
      expect(findId(tree0, "op-w2-wa-0")).toBeNull();
      expect(findId(tree0, "op-w2-wb-0")).toBeNull();
      const w2Imgs = collectImages({ __rec: findId(tree0, "op-w2-p0") });
      expect(w2Imgs.some((s) => s.endsWith(`/${lookW2}-sit.png`) || s.endsWith(`/${lookW2}-back.png`))).toBe(true);
    }

    // 翻转 workPhase 后，wa 与 wb 层 opacity 严格互斥并在 0 与 1 之间硬切（绝不同时为 1 产生重影）
    const expectedB0 = ((0 + lookW1) % 2) === 1 ? 1 : 0;
    const expectedA0 = expectedB0 === 1 ? 0 : 1;
    expect(w1Wa0.opacity).toBe(expectedA0);
    expect(w1Wb0.opacity).toBe(expectedB0);
    expect(w1Wa0.opacity + w1Wb0.opacity).toBe(1);
    view.workPhase = 1;
    const tree1 = officeView(view, items, t0 + 240, { dock: true, scenes: SCENES, orientMode: "landscape", workAnimLooks: partialSet });
    const w1Wa1 = findId(tree1, "op-w1-wa-0") || findId(tree1, "op-w1-wa-1");
    const w1Wb1 = findId(tree1, "op-w1-wb-0") || findId(tree1, "op-w1-wb-1");
    expect(w1Wa1.opacity).toBe(expectedB0);
    expect(w1Wb1.opacity).toBe(expectedA0);
    expect(w1Wa1.opacity + w1Wb1.opacity).toBe(1);

    // 保留 typing 三点脉冲微章与 screen-on 亮屏
    expect(findId(tree1, "op-w1-typing0") || findId(tree1, "op-w1-typing1")).not.toBeNull();
    expect(collectByPrefix(tree1, "od-screen-").length).toBeGreaterThanOrEqual(1);

    // 2. 空 workAnimLooks 时全部回退单帧且 hasActiveWorkAnim === false
    const viewFallback = makeView(0);
    officeView(viewFallback, items, t0, { dock: true, scenes: SCENES, orientMode: "landscape", workAnimLooks: new Set() });
    expect(viewFallback.hasActiveWorkAnim).toBe(false);

    // 3. 刚切换为 working 正在走回工位（moving === true）时自动隐藏双帧并切回 stand
    const itemsReturn = [
      { sessionId: "i1", group: "working", raw: { cwd: "/demo/b" }, title: "回工位", lastSentence: "开始编码", viewed: false },
    ];
    const viewWalk = makeView(0);
    const fullSet = new Set([lookI1]);
    officeView(viewWalk, items, t0, { dock: true, scenes: SCENES, orientMode: "landscape", workAnimLooks: fullSet });
    const treeWalk = officeView(viewWalk, itemsReturn, t0 + 50, { dock: true, scenes: SCENES, orientMode: "landscape", workAnimLooks: fullSet, walkAnimLooks: new Set() });
    expect(viewWalk.hasActiveWorkAnim).toBe(false);
    expect(findId(treeWalk, "op-i1-wa-0")).toBeNull();
    expect(findId(treeWalk, "op-i1-wa-1")).toBeNull();
    expect(collectImages(treeWalk).some((s) => s.endsWith(`/${lookI1}-stand.png`))).toBe(true);

    // 4. StudioOffice.workTick 仅在 hasActiveWorkAnim === true 时翻转并 notify
    const office = new StudioOffice();
    office.role = "dock-right";
    office.demo = false;
    office.workPhase = 0;
    office.hasActiveWorkAnim = false;
    office.isActiveDockMode = () => true;
    let notifyCount = 0;
    const dummyCx = { notify: () => { notifyCount++; } };
    office.workTick(dummyCx);
    expect(office.workPhase).toBe(0);
    expect(notifyCount).toBe(0);
    office.hasActiveWorkAnim = true;
    office.workTick(dummyCx);
    expect(office.workPhase).toBe(1);
    expect(notifyCount).toBe(1);
    office.workTick(dummyCx);
    expect(office.workPhase).toBe(0);
    expect(notifyCount).toBe(2);
  });

  test("原生 3D 四向双帧走/跑动画（walk-{dir}-{a,b} 硬切错峰 + 走跑分离双按需心跳）", () => {
    expect(WALK_ANIM_LOOKS instanceof Set).toBe(true);
    expect(WALK_ANIM_LOOKS.size).toBe(24);
    for (let i = 0; i < 24; i++) {
      expect(WALK_ANIM_LOOKS.has(i)).toBe(true);
    }
    const missingWalkFrames = [];
    for (const tone of ["light", "dark"]) {
      for (let i = 0; i < 24; i++) {
        for (const dir of ["down", "right", "left", "up"]) {
          for (const frame of ["a", "b"]) {
            const p = resolve(ROOT, `mods/studio-office/art/${tone}/people-3d-v2/${i}-walk-${dir}-${frame}.png`);
            if (!existsSync(p) || statSync(p).size <= 0) missingWalkFrames.push(`${tone}/${i}-walk-${dir}-${frame}.png`);
          }
        }
      }
    }
    expect(missingWalkFrames).toEqual([]);
    const mainSrc = readText("mods/studio-office/main.js");
    expect(mainSrc).toContain("cx.timer.every(260, (cx) => this.walkTick(cx))");
    expect(mainSrc).toContain("cx.timer.every(145, (cx) => this.runTick(cx))");

    // 1. 纯函数校验：四象限方向判定、走/跑状态映射与耗时对比
    expect(walkDir([0, 0], [100, 0])).toBe("right");
    expect(walkDir([0, 0], [-100, 10])).toBe("left");
    expect(walkDir([0, 0], [10, 100])).toBe("down");
    expect(walkDir([0, 0], [-10, -100])).toBe("up");
    expect(walkDir([0, 0], [85, 100])).toBe("right"); // |dx| >= |dy| * 0.85
    expect(walkDir([0, 0], [80, 100])).toBe("down");

    expect(walkGait("working")).toBe("run");
    expect(walkGait("needs")).toBe("run");
    expect(walkGait("approve")).toBe("run");
    expect(walkGait("idle")).toBe("walk");
    expect(walkGait("done")).toBe("walk");

    const msWalk = walkMs([0, 0], [300, 0], "walk");
    const msRun = walkMs([0, 0], [300, 0], "run");
    expect(msRun).toBeLessThan(msWalk);

    const r0 = stepWalk(undefined, [100, 100], 1000, "idle");
    expect(r0.dir).toBe("down");
    expect(r0.gait).toBe("walk");
    const rSmall = stepWalk(r0, [105, 105], 1200, "working");
    expect(rSmall.dir).toBe("down");
    expect(rSmall.gait).toBe("walk");
    const rRun = stepWalk(rSmall, [320, 105], 1500, "working");
    expect(rRun.dir).toBe("right");
    expect(rRun.gait).toBe("run");
    expect(rRun.ms).toBe(walkMs(rSmall.to, [320, 105], "run"));
    const rIdle = stepWalk(rRun, [320, 320], 5000, "done");
    expect(rIdle.dir).toBe("down");
    expect(rIdle.gait).toBe("walk");
    expect(rIdle.ms).toBe(walkMs(rRun.to, [320, 320], "walk"));

    const collectImages = (el, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (rec.tag === "image" && typeof rec.src === "string") out.push(rec.src);
      for (const child of rec.children) collectImages(child, out);
      return out;
    };
    const findId = (el, id) => {
      const rec = el?.__rec;
      if (!rec) return null;
      if (rec.id === id) return rec;
      for (const child of rec.children) {
        const hit = findId(child, id);
        if (hit) return hit;
      }
      return null;
    };

    const lookM1 = lookIndex("m1", S_LANDSCAPE);
    const spots = strollSpots(S_LANDSCAPE);
    const sorted = spots.map((sp, idx) => ({ sp, idx })).sort((a, b) => a.sp.c - b.sp.c);
    const leftIdx = sorted[0].idx;
    const rightIdx = sorted[sorted.length - 1].idx;
    const itemsIdle = [
      { sessionId: "m1", group: "done", raw: { cwd: "/demo/a" }, title: "休闲", lastSentence: "休息中", viewed: true },
    ];
    const itemsWork = [
      { sessionId: "m1", group: "working", raw: { cwd: "/demo/a" }, title: "返工", lastSentence: "跑回工位", viewed: false },
    ];
    const makeView = (walkPhase = 0, runPhase = 0) => ({
      demo: true,
      stage: { w: 920, h: 480 },
      sel: null,
      camFocus: false,
      walkPhase,
      runPhase,
      dockMode: () => "right",
      orientMode: () => "landscape",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "1分",
      emptyMessage: () => "办公室暂时风平浪静",
    });
    const walkSet = new Set([lookM1]);

    // 2. 悠闲散步（done 漫步）：walk-right-{a,b}.png、260ms 步频、由 walkPhase 驱动
    const t0 = 50000;
    const viewStroll = makeView(0, 0);
    viewStroll.stroll = { byId: { m1: { targetIdx: leftIdx, nextMoveAt: 99999 } } };
    officeView(viewStroll, itemsIdle, t0, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    viewStroll.stroll = { byId: { m1: { targetIdx: rightIdx, nextMoveAt: 99999 } } };
    const treeStroll0 = officeView(viewStroll, itemsIdle, t0 + 100, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    expect(viewStroll.hasActiveWalkAnim).toBe(true);
    expect(viewStroll.hasActiveRunAnim).toBe(false);
    expect(findId(treeStroll0, "op-m1-sway0") || findId(treeStroll0, "op-m1-sway1")).toBeNull();
    const strollSlot = findId(treeStroll0, "op-m1-wka-0") ? 0 : 1;
    const strollDir = viewStroll.walks.get("m1").dir;
    expect(strollDir).toBe("right");
    const strollWka = findId(treeStroll0, `op-m1-wka-${strollSlot}`);
    const strollWkb0 = findId(treeStroll0, `op-m1-wkb-${strollSlot}`);
    const strollBody = findId(treeStroll0, `op-m1-p${strollSlot}`);
    const strollShadow = findId(treeStroll0, `op-m1-w${strollSlot}`);
    expect(collectImages({ __rec: strollWka }).some((s) => s.endsWith(`/${lookM1}-walk-${strollDir}-a.png`))).toBe(true);
    expect(collectImages({ __rec: strollWkb0 }).some((s) => s.endsWith(`/${lookM1}-walk-${strollDir}-b.png`))).toBe(true);
    expect(strollBody.loops.length).toBe(1);
    expect(strollBody.loops[0].policy.period).toBe(GAIT.walk.step);
    expect(strollShadow.loops.some((l) => l.prop === "opacity" && l.policy.period === GAIT.walk.step)).toBe(true);

    // 翻转 walkPhase 硬切，wka 与 wkb 严格互斥（绝不同时为 1 产生双脚重影），runPhase 不干扰慢走帧
    const expectedWalkB0 = ((0 + lookM1) % 2) === 1 ? 1 : 0;
    const expectedWalkA0 = expectedWalkB0 === 1 ? 0 : 1;
    expect(strollWka.opacity).toBe(expectedWalkA0);
    expect(strollWkb0.opacity).toBe(expectedWalkB0);
    expect(strollWka.opacity + strollWkb0.opacity).toBe(1);
    viewStroll.runPhase = 1;
    const treeStrollSame = officeView(viewStroll, itemsIdle, t0 + 180, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    expect(findId(treeStrollSame, `op-m1-wka-${strollSlot}`).opacity).toBe(expectedWalkA0);
    expect(findId(treeStrollSame, `op-m1-wkb-${strollSlot}`).opacity).toBe(expectedWalkB0);
    viewStroll.walkPhase = 1;
    const treeStrollFlip = officeView(viewStroll, itemsIdle, t0 + 360, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    const strollWkaFlip = findId(treeStrollFlip, `op-m1-wka-${strollSlot}`);
    const strollWkbFlip = findId(treeStrollFlip, `op-m1-wkb-${strollSlot}`);
    expect(strollWkaFlip.opacity).toBe(expectedWalkB0);
    expect(strollWkbFlip.opacity).toBe(expectedWalkA0);
    expect(strollWkaFlip.opacity + strollWkbFlip.opacity).toBe(1);

    // 3. 赶活小跑（done→working）：walk-{dir}-{a,b}.png、145ms 步频、由 runPhase 驱动
    const viewRun = makeView(0, 0);
    officeView(viewRun, itemsIdle, t0, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    const treeRun0 = officeView(viewRun, itemsWork, t0 + 100, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    expect(viewRun.hasActiveRunAnim).toBe(true);
    expect(viewRun.hasActiveWalkAnim).toBe(false);
    expect(findId(treeRun0, "op-m1-sway0") || findId(treeRun0, "op-m1-sway1")).toBeNull();
    const runSlot = findId(treeRun0, "op-m1-wka-0") ? 0 : 1;
    const runDir = viewRun.walks.get("m1").dir;
    expect(["up", "down", "left", "right"]).toContain(runDir);
    const runWka = findId(treeRun0, `op-m1-wka-${runSlot}`);
    const runWkb0 = findId(treeRun0, `op-m1-wkb-${runSlot}`);
    const runBody = findId(treeRun0, `op-m1-p${runSlot}`);
    const runShadow = findId(treeRun0, `op-m1-w${runSlot}`);
    expect(collectImages({ __rec: runWka }).some((s) => s.endsWith(`/${lookM1}-walk-${runDir}-a.png`))).toBe(true);
    expect(collectImages({ __rec: runWkb0 }).some((s) => s.endsWith(`/${lookM1}-walk-${runDir}-b.png`))).toBe(true);
    expect(runBody.loops[0].policy.period).toBe(GAIT.run.step);
    expect(runShadow.loops.some((l) => l.prop === "opacity" && l.policy.period === GAIT.run.step)).toBe(true);

    // 翻转 runPhase 硬切，wka 与 wkb 严格互斥（绝不同时为 1 产生双脚重影），walkPhase 不干扰小跑帧
    const expectedRunB0 = ((0 + lookM1) % 2) === 1 ? 1 : 0;
    const expectedRunA0 = expectedRunB0 === 1 ? 0 : 1;
    expect(runWka.opacity).toBe(expectedRunA0);
    expect(runWkb0.opacity).toBe(expectedRunB0);
    expect(runWka.opacity + runWkb0.opacity).toBe(1);
    viewRun.walkPhase = 1;
    const treeRunSame = officeView(viewRun, itemsWork, t0 + 160, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    expect(findId(treeRunSame, `op-m1-wka-${runSlot}`).opacity).toBe(expectedRunA0);
    expect(findId(treeRunSame, `op-m1-wkb-${runSlot}`).opacity).toBe(expectedRunB0);
    viewRun.runPhase = 1;
    const treeRunFlip = officeView(viewRun, itemsWork, t0 + 260, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    const runWkaFlip = findId(treeRunFlip, `op-m1-wka-${runSlot}`);
    const runWkbFlip = findId(treeRunFlip, `op-m1-wkb-${runSlot}`);
    expect(runWkaFlip.opacity).toBe(expectedRunB0);
    expect(runWkbFlip.opacity).toBe(expectedRunA0);
    expect(runWkaFlip.opacity + runWkbFlip.opacity).toBe(1);

    // 4. 到达终点后走路槽淡出停在 walk-${dir}-a，卸载 loop 且两活跃旗标均置 false
    const treeDone = officeView(viewRun, itemsWork, t0 + 100 + GAIT.walk.max + 200, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: walkSet });
    expect(viewRun.hasActiveWalkAnim).toBe(false);
    expect(viewRun.hasActiveRunAnim).toBe(false);
    expect(findId(treeDone, `op-m1-wka-${runSlot}`)).toBeNull();
    const fadeBody = findId(treeDone, `op-m1-p${runSlot}`);
    expect(fadeBody.loops.length).toBe(0);
    expect(collectImages({ __rec: fadeBody }).some((s) => s.endsWith(`/${lookM1}-walk-${runDir}-a.png`))).toBe(true);

    // 5. 未命中 walkAnimLooks 时兼容回退 stand + sway + bob
    const viewFallback = makeView(0, 0);
    officeView(viewFallback, itemsIdle, t0, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: new Set() });
    const treeFallback = officeView(viewFallback, itemsWork, t0 + 100, { dock: true, scenes: SCENES, orientMode: "landscape", walkAnimLooks: new Set() });
    expect(viewFallback.hasActiveWalkAnim).toBe(false);
    expect(viewFallback.hasActiveRunAnim).toBe(false);
    expect(findId(treeFallback, "op-m1-wka-0") || findId(treeFallback, "op-m1-wka-1")).toBeNull();
    expect(findId(treeFallback, "op-m1-sway0") || findId(treeFallback, "op-m1-sway1")).not.toBeNull();
    expect(collectImages(treeFallback).some((s) => s.endsWith(`/${lookM1}-stand.png`))).toBe(true);

    // 6. StudioOffice.walkTick 与 runTick 双按需门控零空转
    const office = new StudioOffice();
    office.role = "dock-right";
    office.demo = false;
    office.walkPhase = 0;
    office.hasActiveWalkAnim = false;
    office.runPhase = 0;
    office.hasActiveRunAnim = false;
    let active = true;
    office.isActiveDockMode = () => active;
    let notifyCount = 0;
    const dummyCx = { notify: () => { notifyCount++; } };
    office.walkTick(dummyCx);
    office.runTick(dummyCx);
    expect(notifyCount).toBe(0);
    office.hasActiveWalkAnim = true;
    office.walkTick(dummyCx);
    expect(office.walkPhase).toBe(1);
    expect(office.runPhase).toBe(0);
    expect(notifyCount).toBe(1);
    office.hasActiveRunAnim = true;
    office.runTick(dummyCx);
    expect(office.runPhase).toBe(1);
    expect(notifyCount).toBe(2);
    active = false;
    office.walkTick(dummyCx);
    office.runTick(dummyCx);
    expect(office.walkPhase).toBe(1);
    expect(office.runPhase).toBe(1);
    expect(notifyCount).toBe(2);
  });
});

describe("人物浮卡状态信息与快捷操作交互修复", () => {
  const findById = (el, id) => {
    const rec = el?.__rec;
    if (!rec) return null;
    if (rec.id === id) return rec;
    for (const child of rec.children) {
      const hit = findById(child, id);
      if (hit) return hit;
    }
    return null;
  };

  test("memoSummary 与 agentItems 状态正文准确，非待回复态绝不显示「Waiting for your reply」或「等待你的回复」", () => {
    // 1. 纯函数各状态摘要
    expect(memoSummary({ title: "A", nowLine: "Antigravity Working", answer: "Waiting for your reply" }, "working")).toBe("Antigravity Working");
    expect(memoSummary({ title: "A", nowLine: null, answer: "Waiting for your reply" }, "working")).toBe("Working on task...");
    expect(memoSummary({ title: "A", nowLine: "Antigravity Idle", answer: "Waiting for your reply" }, "idle")).toBe("Antigravity Idle");
    expect(memoSummary({ title: "A", replyTail: "Fixed double-foot ghosting", answer: "Waiting for your reply" }, "done")).toBe("Fixed double-foot ghosting");
    expect(memoSummary({ title: "A", answer: "Waiting for your reply" }, "done")).toBe("Done — click to open terminal");
    expect(memoSummary({ title: "A", answer: "Please confirm release" }, "needs")).toBe("Please confirm release");
    expect(memoSummary({ title: "A", answer: null }, "approve")).toBe("Waiting for approval");

    // 2. agentItems 真实映射 antigravity 原生 Agent 四种状态
    const savedAgents = mockAgents;
    try {
      mockAgents = [
        { address: "t-work", app: "antigravity", status: "working", seq: 1, space: "s1", space_name: "Studio Space", program: { name: "Antigravity" } },
        { address: "t-idle", app: "antigravity", status: "idle", seq: 2, space: "s1", space_name: "Studio Space", program: { name: "Antigravity" } },
        { address: "t-done", app: "antigravity", status: "done", seq: 3, space: "s1", space_name: "Studio Space", program: { name: "Antigravity" } },
        { address: "t-block", app: "antigravity", status: "blocked", seq: 4, space: "s1", space_name: "Studio Space", program: { name: "Antigravity" } },
      ];
      const office = new StudioOffice();
      office.demo = false;
      office.since = {};
      office.viewed = [];
      const list = office.agentItems(10000, new Set(), { spaces: {}, sessions: {} });
      const byAddr = new Map(list.map((it) => [it.terminal, it]));
      expect(byAddr.get("t-work").answer).toBeNull();
      expect(byAddr.get("t-work").nowLine).toBe("Antigravity Working");
      expect(byAddr.get("t-work").programName).toBe("Antigravity");
      expect(byAddr.get("t-idle").answer).toBeNull();
      expect(byAddr.get("t-idle").nowLine).toBe("Antigravity Idle");
      expect(byAddr.get("t-done").answer).toBeNull();
      expect(byAddr.get("t-done").nowLine).toBe("Antigravity Finished");
      expect(byAddr.get("t-block").answer).toBe("Waiting for your reply");
      expect(byAddr.get("t-block").nowLine).toBe("Antigravity Waiting for your reply");
    } finally {
      mockAgents = savedAgents;
    }

    // 3. 浮卡渲染：working / idle / done 不含「Waiting for your reply」与「等待你的回复」，展示准确英文状态词与空间·程序副标
    const cases = [
      { item: { sessionId: "ag-w", group: "working", place: "Main Space", programName: "Antigravity", title: "Task W", nowLine: "Antigravity Working", answer: null }, word: "Working", expectText: "Antigravity Working", forbidWait: true },
      { item: { sessionId: "ag-i", group: "done", viewed: true, place: "Main Space", programName: "Antigravity", title: "Task I", nowLine: "Antigravity Idle", answer: null }, word: "Idle", expectText: "Antigravity Idle", forbidWait: true },
      { item: { sessionId: "ag-d", group: "done", viewed: false, place: "Main Space", programName: "Antigravity", title: "Task D", nowLine: "Antigravity Finished", answer: null }, word: "Done", expectText: "Done — click to open terminal", forbidWait: true },
      { item: { sessionId: "ag-n", group: "attention", bucket: "wait", place: "Main Space", programName: "Antigravity", title: "Task N", answer: "Waiting for your reply" }, word: "Needs you", expectText: "Waiting for your reply", forbidWait: false },
      { item: { sessionId: "ag-a", group: "attention", bucket: "wait", place: "Main Space", programName: "Claude", title: "Task A", raw: { waitingFor: "permission prompt" }, answer: null }, word: "Approve", expectText: "Waiting for approval", forbidWait: false },
    ];
    for (const c of cases) {
      const view = {
        demo: true,
        stage: { w: 920, h: 520 },
        sel: c.item.sessionId,
        camFocus: true,
        dockMode: () => "right",
        orientMode: () => "landscape",
        bandParts: () => ({ pageCount: 0, query: "", searching: false }),
        timeText: () => "1m",
        hasCardActions: () => false,
        emptyMessage: () => "All quiet in the studio",
      };
      const tree = officeView(view, [c.item], 20000, { dock: true, scenes: SCENES, orientMode: "landscape" });
      const memoEl = findById(tree, "o-memo");
      expect(memoEl).not.toBeNull();
      const texts = collectText({ __rec: memoEl });
      expect(texts).toContain(c.word);
      expect(texts).toContain(c.expectText);
      expect(texts.some((t) => t.includes("Main Space") && t.includes(c.item.programName))).toBe(true);
      if (c.forbidWait) {
        expect(texts.some((t) => t.includes("Waiting for your reply") || t.includes("等待你的回复"))).toBe(false);
      }
    }
  });

  test("浮卡快捷操作按钮可点击触发，无效按钮按条件隐藏且步骤支持点击展开", () => {
    const calls = { goTo: [], closeMemo: 0, openLinks: [], ack: [], toggleSteps: [] };
    const cx = { stop_propagation() {}, notify() {} };
    const makeView = (sel, opts = {}) => ({
      demo: true,
      stage: { w: 920, h: 520 },
      sel,
      camFocus: true,
      expanded: new Set(),
      visibleSteps: (it) => it.steps ?? [],
      dockMode: () => "right",
      orientMode: () => "landscape",
      bandParts: () => ({ pageCount: 0, query: "", searching: false }),
      timeText: () => "2分",
      emptyMessage: () => "空",
      hasCardActions: (it) => Boolean(it.prLinks?.length),
      goTo: (it) => calls.goTo.push(it.sessionId),
      closeMemo: () => { calls.closeMemo++; },
      openLinks: (key) => calls.openLinks.push(key),
      acknowledge: (it) => calls.ack.push(it.sessionId),
      toggleSteps: (it) => calls.toggleSteps.push(it.sessionId),
      ...opts,
    });

    // 1. 无链接的 working 会话：有 o-memo-open / o-memo-close / 步骤展开，无 o-memo-links / o-memo-ack
    const workItem = {
      sessionId: "w-plain",
      group: "working",
      place: "空间A",
      programName: "Antigravity",
      title: "普通开发中",
      nowLine: "Antigravity 正在处理中",
      answer: null,
      prLinks: [],
      steps: [{ state: "now", label: "跑测试" }],
    };
    const treeWork = officeView(makeView("w-plain"), [workItem], 30000, { dock: true, scenes: SCENES, orientMode: "landscape" });
    const openBtn = findById(treeWork, "o-memo-open");
    const closeBtn = findById(treeWork, "o-memo-close");
    const stepsBtn = findById(treeWork, "o-memo-steps-toggle");
    expect(openBtn?.onClick).toBeTypeOf("function");
    expect(closeBtn?.onClick).toBeTypeOf("function");
    expect(stepsBtn?.onClick).toBeTypeOf("function");
    expect(collectText({ __rec: openBtn })).toContain("↩ Open");
    expect(findById(treeWork, "o-memo-links")).toBeNull();
    expect(findById(treeWork, "o-memo-ack")).toBeNull();
    openBtn.onClick({}, cx);
    closeBtn.onClick({}, cx);
    stepsBtn.onClick({}, cx);
    expect(calls.goTo).toEqual(["w-plain"]);
    expect(calls.closeMemo).toBe(1);
    expect(calls.toggleSteps).toEqual(["w-plain"]);

    // 2. 有链接且已完成的会话：同时显示并可点击 o-memo-links 与 o-memo-ack
    const doneItem = {
      sessionId: "d-link",
      group: "done",
      viewed: false,
      place: "空间B",
      programName: "Claude",
      title: "已完成带PR",
      replyTail: "已提交 PR",
      prLinks: [{ url: "https://example.com/pr/1", tag: "#1" }],
    };
    const viewDone = makeView("d-link");
    const treeDone = officeView(viewDone, [doneItem], 30000, { dock: true, scenes: SCENES, orientMode: "landscape" });
    const linksBtn = findById(treeDone, "o-memo-links");
    const ackBtn = findById(treeDone, "o-memo-ack");
    expect(linksBtn?.onClick).toBeTypeOf("function");
    expect(ackBtn?.onClick).toBeTypeOf("function");
    expect(collectText({ __rec: linksBtn })).toContain("⌘↩ Links");
    expect(collectText({ __rec: ackBtn })).toContain("⌫ Mark read");
    linksBtn.onClick({}, cx);
    ackBtn.onClick({}, cx);
    expect(calls.openLinks).toEqual(["card-d-link"]);
    expect(calls.ack).toEqual(["d-link"]);
    expect(viewDone.camFocus).toBe(false);

    // 3. clickPerson 在 dock 模式下同样 grabKeys，goTo 退出 camFocus，closeMemo 干净收起
    const office = new StudioOffice();
    office.role = "dock-right";
    office.demo = false;
    office.camFocus = false;
    office.sel = "";
    office.expanded = new Set();
    let grabbed = 0;
    let left = 0;
    office.grabKeys = () => { grabbed++; };
    office.leaveKeys = () => { left++; };
    office.clickPerson(workItem, { notify() {} });
    expect(grabbed).toBe(1);
    expect(office.camFocus).toBe(true);
    expect(office.sel).toBe("w-plain");
    office.closeMemo({ notify() {} });
    expect(office.camFocus).toBe(false);
    expect(left).toBe(1);

    // 4. hasCardActions 与 toggleSteps 行为校验
    expect(office.hasCardActions(workItem)).toBe(false);
    expect(office.hasCardActions(doneItem)).toBe(true);
    office.stepTop = {};
    office.toggleSteps(workItem, { notify() {} });
    expect(office.expanded.has("w-plain")).toBe(true);
    office.toggleSteps(workItem, { notify() {} });
    expect(office.expanded.has("w-plain")).toBe(false);
  });
});

describe("Herdr 原生 tab.rename 标题同步 (studio-office & studio-pane)", () => {
  test("explicitTabName 过滤未显式命名、纯数字与 tb* 占位名", () => {
    expect(explicitTabName({ id: "tb1", name: "支付重构", named: true })).toBe("支付重构");
    expect(explicitTabName({ id: "tb1", name: "  支付重构  ", named: true })).toBe("支付重构");
    expect(explicitTabName({ id: "tb1", name: "支付重构", named: false })).toBeNull();
    expect(explicitTabName({ id: "tb1", name: "1", named: true })).toBeNull();
    expect(explicitTabName({ id: "tb1", name: "tb12", named: true })).toBeNull();
    expect(explicitTabName({ id: "tb1", name: "   ", named: true })).toBeNull();
    expect(explicitTabName(null, { tab_name: "订单结算" })).toBe("订单结算");
    expect(explicitTabName(null, { tab_name: "3" })).toBeNull();
    expect(explicitTabName(null, { tab_name: "tb2" })).toBeNull();
    expect(explicitTabName({ id: "tb1", name: "1", named: false }, { tab_name: "旧名" })).toBeNull();

    expect(paneExplicitTabName({ id: "tb1", name: "支付重构", named: true })).toBe("支付重构");
    expect(paneExplicitTabName({ id: "tb1", name: "tb1", named: true })).toBeNull();
    expect(paneExplicitTabName({ id: "tb1", name: "2", named: true })).toBeNull();
    expect(paneExplicitTabName({ id: "tb1", name: "未命名", named: false })).toBeNull();
  });

  test("studio-office agentItems 与 buildModel（含 placesOf）优先采用 tab.rename 标题，且 sessionAlias 仍可覆盖", () => {
    const savedSpaces = mockSpaces;
    const savedAgents = mockAgents;
    const savedTerminals = mockTerminals;
    const savedAliases = sharedStore.get(ALIASES_KEY);
    try {
      sharedStore.delete(ALIASES_KEY);
      localStore.clear();
      mockSpaces = [
        {
          id: "sp1",
          name: "核心空间",
          tabs: [
            { id: "tb-ag", name: "支付重构", named: true },
            { id: "tb-sc", name: "支付重构", named: true },
            { id: "tb-num", name: "12", named: true },
          ],
        },
      ];
      mockTerminals = [
        { address: "term-sc", cwd: "/repo/pay", foreground: { pid: 4001, cwd: "/repo/pay" }, state: "live" },
      ];
      mockAgents = [
        { address: "term-ag", app: "antigravity", status: "working", seq: 1, space: "sp1", space_name: "核心空间", tab: "tb-ag", title: "原始 Agent 标题", program: { name: "Antigravity" } },
        { address: "term-num", app: "antigravity", status: "idle", seq: 2, space: "sp1", space_name: "核心空间", tab: "tb-num", title: "默认会话标题", program: { name: "Antigravity" } },
        { address: "term-sc", app: "claude-code", status: "working", seq: 3, space: "sp1", space_name: "核心空间", tab: "tb-sc", title: "原始扫描标题", program: { name: "claude" } },
      ];

      const office = new StudioOffice();
      office.demo = false;
      office.since = {};
      office.viewed = [];
      office.seen = [];
      office.snoozed = {};
      office.meta = {};
      office.sessions = [
        {
          sessionId: "sess-sc",
          pid: 4001,
          status: "busy",
          customTitle: "扫描自定义旧标题",
          lastPrompt: "帮我看看支付代码",
          cwd: "/repo/pay",
          startedAt: 1000,
          statusUpdatedAt: 2000,
        },
      ];

      const model = office.buildModel(5000);
      const all = [...model.attention, ...model.working, ...model.done];
      const agItem = all.find((it) => it.sessionId === "agent:term-ag");
      const numItem = all.find((it) => it.sessionId === "agent:term-num");
      const scItem = all.find((it) => it.sessionId === "sess-sc");
      expect(agItem?.title).toBe("支付重构");
      expect(agItem?.topic).toBe("支付重构");
      expect(numItem?.title).toBe("默认会话标题"); // 纯数字 tab.name 不覆盖真实标题
      expect(scItem?.title).toBe("支付重构");
      expect(scItem?.topic).toBe("支付重构");

      const published = placesOf(all, { spaces: {}, sessions: {} });
      expect(published["term-ag"]?.topic).toBe("支付重构");
      expect(published["term-sc"]?.topic).toBe("支付重构");

      // sessionAlias 依然拥有最高覆盖优先级
      sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: { "term-ag": "手写别名", "term-sc": "扫描手写别名" } });
      const modelAliased = office.buildModel(5000);
      const allAliased = [...modelAliased.attention, ...modelAliased.working, ...modelAliased.done];
      expect(allAliased.find((it) => it.sessionId === "agent:term-ag")?.title).toBe("手写别名");
      expect(allAliased.find((it) => it.sessionId === "sess-sc")?.title).toBe("扫描手写别名");
    } finally {
      mockSpaces = savedSpaces;
      mockAgents = savedAgents;
      mockTerminals = savedTerminals;
      if (savedAliases === undefined) sharedStore.delete(ALIASES_KEY);
      else sharedStore.set(ALIASES_KEY, savedAliases);
    }
  });

  test("studio-pane 优先渲染 tab.rename 标题（优于 place.topic 与 p.title，仅低于 p.name 与 sessionAlias）", () => {
    const savedSpaces = mockSpaces;
    const savedAgents = mockAgents;
    const savedPanes = mockPanes;
    const savedProps = mockProps;
    const savedPlaces = sharedStore.get("studio-cn.places");
    const savedAliases = sharedStore.get(ALIASES_KEY);
    try {
      sharedStore.delete(ALIASES_KEY);
      localStore.clear();
      mockProps = { pane: "p-ren" };
      mockSpaces = [
        { id: "sp1", name: "核心空间", tabs: [{ id: "tb-ren", name: "支付重构", named: true }] },
      ];
      mockAgents = [
        { address: "term-ren", pane: "p-ren", tab: "tb-ren", status: "working", program: { name: "Antigravity" } },
      ];
      mockPanes = [
        { pane: "p-ren", terminal: "term-ren", tab: "tb-ren", title: "原始窗格标题", name: null, status: "working", focused: true, zoomed: false },
      ];
      sharedStore.set("studio-cn.places", { "term-ren": { topic: "旧话题标题" } });

      const pane = new StudioPane();
      pane.init();
      const texts1 = collectText(pane.render());
      expect(texts1).toContain("支付重构");
      expect(texts1).not.toContain("旧话题标题");
      expect(texts1).not.toContain("原始窗格标题");

      // 手动窗格名 p.name 仍高于 tab.name
      mockPanes = [
        { pane: "p-ren", terminal: "term-ren", tab: "tb-ren", title: "原始窗格标题", name: "手动窗格名", status: "working", focused: true, zoomed: false },
      ];
      const texts2 = collectText(pane.render());
      expect(texts2).toContain("手动窗格名");

      // sessionAlias 仍高于 defaultTitle
      sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: { "term-ren": "用户别名" } });
      const texts3 = collectText(pane.render());
      expect(texts3).toContain("用户别名");
    } finally {
      mockSpaces = savedSpaces;
      mockAgents = savedAgents;
      mockPanes = savedPanes;
      mockProps = savedProps;
      if (savedPlaces === undefined) sharedStore.delete("studio-cn.places");
      else sharedStore.set("studio-cn.places", savedPlaces);
      if (savedAliases === undefined) sharedStore.delete(ALIASES_KEY);
      else sharedStore.set(ALIASES_KEY, savedAliases);
    }
  });
});

describe("Momentide 墙面招牌与国际版品牌资产", () => {
  test("momentide-logo.png 存在非空且三份 scene-*.js 导出合法 brandSign", () => {
    const logoPath = resolve(ROOT, "mods/studio-office/art/brand/momentide-logo.png");
    expect(existsSync(logoPath)).toBe(true);
    expect(statSync(logoPath).size).toBeGreaterThan(0);
    for (const scene of [S_LANDSCAPE, S_PORTRAIT, S_WIDE]) {
      const bs = scene.brandSign;
      expect(bs).toBeDefined();
      expect(Number.isFinite(bs.cx)).toBe(true);
      expect(Number.isFinite(bs.cy)).toBe(true);
      expect(bs.w).toBeGreaterThan(0);
      expect(bs.h).toBeGreaterThan(0);
    }
  });

  test("officeView 在 3 种视口 × 亮暗主题下均于 o-room 之后、op-* 之前渲染可点击 Momentide 招牌", () => {
    const savedMode = sharedStore.get(OFFICE_DAYNIGHT_KEY);
    const savedTone = sharedStore.get(OFFICE_SCENE_TONE_KEY);
    const collectImages = (el, out = []) => {
      const rec = el?.__rec;
      if (!rec) return out;
      if (rec.tag === "image" && typeof rec.src === "string") out.push(rec.src);
      for (const child of rec.children) collectImages(child, out);
      return out;
    };
    const cases = [
      { name: "right-portrait", w: 380, h: 780, orient: "portrait", dock: true, mini: false, scene: S_PORTRAIT },
      { name: "bottom-wide", w: 1360, h: 250, orient: "wide", dock: true, mini: false, scene: S_WIDE },
      { name: "pip-landscape", w: 480, h: 260, orient: "landscape", dock: false, mini: true, scene: S_LANDSCAPE },
    ];
    const items = [
      { sessionId: "bm-1", group: "working", raw: { cwd: "/demo/a" }, title: "Coding", lastSentence: "Working", viewed: false },
    ];
    try {
      for (const tone of ["light", "dark"]) {
        sharedStore.set(OFFICE_DAYNIGHT_KEY, tone);
        for (const c of cases) {
          let opened = 0;
          const view = {
            demo: true,
            stage: { w: c.w, h: c.h },
            sel: null,
            camFocus: false,
            dockMode: () => (c.mini ? "pip" : c.orient === "wide" ? "bottom" : "right"),
            orientMode: () => c.orient,
            bandParts: () => ({ pageCount: 0, query: "", searching: false }),
            timeText: () => "1m",
            emptyMessage: () => "All quiet in the studio",
            openBrandSite: () => { opened++; },
          };
          const tree = officeView(view, items, 10000, { dock: c.dock, mini: c.mini, scenes: SCENES, orientMode: c.orient });
          const children = tree.__rec.children;
          const roomIdx = children.findIndex((el) => el?.__rec?.id === "od-room");
          const signIdx = children.findIndex((el) => el?.__rec?.id === "o-brand-sign");
          const firstPersonIdx = children.findIndex((el) => typeof el?.__rec?.id === "string" && el.__rec.id.startsWith("op-"));
          expect(roomIdx).toBeGreaterThanOrEqual(0);
          expect(signIdx).toBeGreaterThan(roomIdx);
          expect(firstPersonIdx).toBeGreaterThan(signIdx);

          const signRec = children[signIdx].__rec;
          const roomRec = children[roomIdx].__rec;
          // 精确校验已减去 scene.room[0] / scene.room[1] 原点偏移，零错位贴合形象墙。
          const cam = view.cams.shown;
          const k = view.cams.W / cam.w;
          const bs = c.scene.brandSign;
          const wx = bs.cx - c.scene.room[0];
          const wy = bs.cy - c.scene.room[1];
          const expectLeft = (wx - cam.x) * k - (bs.w * k) / 2;
          const expectTop = (wy - cam.y) * k - (bs.h * k) / 2;
          expect(signRec.left).toBeCloseTo(expectLeft, 4);
          expect(signRec.top).toBeCloseTo(expectTop, 4);
          if (c.orient === "portrait") {
            const centerRatioY = (signRec.top + signRec.h / 2 - roomRec.top) / roomRec.h;
            // room-portrait 高度为 715 - (-104) = 819，世界坐标 cy=339.48 -> 比例 ≈ 0.4145（修复前为 0.2875 落到沙发区）。
            expect(centerRatioY).toBeGreaterThan(0.40);
            expect(centerRatioY).toBeLessThan(0.43);
          }

          const signTexts = collectText({ __rec: signRec });
          const signImgs = collectImages({ __rec: signRec });
          expect(signTexts).toContain("Momentide");
          expect(signTexts).toContain("momentide.app");
          expect(signImgs.some((s) => s.endsWith("art/brand/momentide-logo.png"))).toBe(true);
          expect(signRec.onClick).toBeTypeOf("function");
          signRec.onClick({}, { stop_propagation() {} });
          expect(opened).toBe(1);
        }
      }
    } finally {
      if (savedMode === undefined) sharedStore.delete(OFFICE_DAYNIGHT_KEY);
      else sharedStore.set(OFFICE_DAYNIGHT_KEY, savedMode);
      if (savedTone === undefined) sharedStore.delete(OFFICE_SCENE_TONE_KEY);
      else sharedStore.set(OFFICE_SCENE_TONE_KEY, savedTone);
    }
  });
});

describe("会话标题任务优先重排 (formatTaskFirstTitle 跨三端同步)", () => {
  test("formatTaskFirstTitle 在 studio-office 与 studio-pane 均精准重排且不误伤普通标题", () => {
    const cases = [
      ["Antigravity CLI · Create 3D Chinese office layout theme", "Create 3D Chinese office layout theme · Antigravity CLI"],
      ["Antigravity CLI · pocketAqurium", "pocketAqurium · Antigravity CLI"],
      ["Claude Code - Fix login bug", "Fix login bug · Claude Code"],
      ["Gemini CLI: Refactor API", "Refactor API · Gemini CLI"],
      ["Kimi CLI · 账单索引重构", "账单索引重构 · Kimi CLI"],
      ["Claude Opus 4.6 · Optimize SQL", "Optimize SQL · Claude Opus 4.6"],
      ["GPT-5.3 · Build UI", "Build UI · GPT-5.3"],
      ["Cloud Billing · Ledger Index", "Cloud Billing · Ledger Index"],
      ["HerdrLayout", "HerdrLayout"],
      ["Antigravity CLI · Antigravity CLI", "Antigravity CLI · Antigravity CLI"],
    ];
    for (const [input, expected] of cases) {
      expect(formatTaskFirstTitle(input)).toBe(expected);
      expect(paneFormatTaskFirstTitle(input)).toBe(expected);
    }
    // 传入 programName（长度 >= 2）时精确匹配前置程序名，但不误拆无分隔符或含短连字符的名字
    expect(formatTaskFirstTitle("MyAgent | Ship release", "MyAgent")).toBe("Ship release · MyAgent");
    expect(paneFormatTaskFirstTitle("claude-code · Fix parser", "claude-code")).toBe("Fix parser · claude-code");
    expect(formatTaskFirstTitle("X · Keep", "X")).toBe("X · Keep");
  });

  test("studio-bar / studio-office / studio-pane 端到端显示任务在前模型在后，且保留用户手动别名", () => {
    const savedSpaces = mockSpaces;
    const savedAgents = mockAgents;
    const savedTerminals = mockTerminals;
    const savedPanes = mockPanes;
    const savedProps = mockProps;
    const savedPlaces = sharedStore.get("studio-cn.places");
    const savedAliases = sharedStore.get(ALIASES_KEY);
    const rawTabTitle = "Antigravity CLI · pocketAqurium";
    const expected = "pocketAqurium · Antigravity CLI";
    try {
      sharedStore.delete(ALIASES_KEY);
      localStore.clear();
      mockSpaces = [
        {
          id: "sp-tf",
          name: "Studio",
          active: true,
          tabs: [{ id: "tb-tf", index: 1, name: rawTabTitle, named: true, active: true }],
        },
      ];
      mockTerminals = [
        { address: "t-tf-ag", state: "live", cwd: "/repo/pa" },
        { address: "t-tf-sc", state: "live", cwd: "/repo/pa", foreground: { pid: 9101, cwd: "/repo/pa" } },
      ];
      mockAgents = [
        { address: "t-tf-ag", pane: "p-tf-ag", space: "sp-tf", space_name: "Studio", tab: "tb-tf", status: "working", seq: 1, app: "antigravity", title: rawTabTitle, program: { name: "Antigravity CLI", agent: true } },
        { address: "t-tf-sc", pane: "p-tf-sc", space: "sp-tf", space_name: "Studio", tab: "tb-tf", status: "working", seq: 2, app: "claude-code", title: rawTabTitle, program: { name: "Claude Code", agent: true } },
      ];
      mockPanes = [
        { pane: "p-tf-ag", terminal: "t-tf-ag", tab: "tb-tf", title: rawTabTitle, name: null, status: "working", focused: true, zoomed: false, program: { name: "Antigravity CLI", agent: true } },
      ];

      // 1. studio-office agentItems 与 buildModel（含 placesOf）
      const office = new StudioOffice();
      office.demo = false;
      office.since = {};
      office.viewed = [];
      office.seen = [];
      office.snoozed = {};
      office.meta = {};
      office.sessions = [
        { sessionId: "s-tf-sc", pid: 9101, status: "busy", customTitle: rawTabTitle, cwd: "/repo/pa", startedAt: 1000, statusUpdatedAt: 2000 },
      ];
      const model = office.buildModel(5000);
      const all = [...model.attention, ...model.working, ...model.done];
      expect(all.find((it) => it.sessionId === "agent:t-tf-ag")?.title).toBe(expected);
      expect(all.find((it) => it.sessionId === "agent:t-tf-ag")?.topic).toBe(expected);
      expect(all.find((it) => it.sessionId === "s-tf-sc")?.title).toBe(expected);
      expect(all.find((it) => it.sessionId === "s-tf-sc")?.topic).toBe(expected);
      const published = placesOf(all, { spaces: {}, sessions: {} });
      expect(published["t-tf-ag"]?.topic).toBe(expected);
      expect(published["t-tf-sc"]?.topic).toBe(expected);

      // 2. studio-pane
      mockProps = { pane: "p-tf-ag" };
      sharedStore.set("studio-cn.places", published);
      const pane = new StudioPane();
      pane.init();
      expect(collectText(pane.render())).toContain(expected);

      // 3. studio-bar buildSpaceSessionTree
      const groups = buildSpaceSessionTree(mockSpaces, mockAgents, mockTerminals, mockPanes, office.sessions, published, { now: 5000, focusedTerminal: "t-tf-ag" });
      expect(groups[0]?.sessions.find((s) => s.jumpTarget?.terminalAddress === "t-tf-ag")?.title).toBe(expected);

      // 4. 用户手动别名保持原样不重排
      const manualAlias = "Antigravity CLI · My Manual Name";
      sharedStore.set(ALIASES_KEY, { spaces: {}, sessions: { "t-tf-ag": manualAlias } });
      const modelAliased = office.buildModel(5000);
      const allAliased = [...modelAliased.attention, ...modelAliased.working, ...modelAliased.done];
      expect(allAliased.find((it) => it.sessionId === "agent:t-tf-ag")?.title).toBe(manualAlias);
      expect(collectText(pane.render())).toContain(manualAlias);
      const groupsAliased = buildSpaceSessionTree(mockSpaces, mockAgents, mockTerminals, mockPanes, office.sessions, published, { now: 5000, focusedTerminal: "t-tf-ag", aliases: { spaces: {}, sessions: { "t-tf-ag": manualAlias } } });
      expect(groupsAliased[0]?.sessions.find((s) => s.jumpTarget?.terminalAddress === "t-tf-ag")?.title).toBe(manualAlias);
    } finally {
      mockSpaces = savedSpaces;
      mockAgents = savedAgents;
      mockTerminals = savedTerminals;
      mockPanes = savedPanes;
      mockProps = savedProps;
      if (savedPlaces === undefined) sharedStore.delete("studio-cn.places");
      else sharedStore.set("studio-cn.places", savedPlaces);
      if (savedAliases === undefined) sharedStore.delete(ALIASES_KEY);
      else sharedStore.set(ALIASES_KEY, savedAliases);
    }
  });
});

describe("会话右键菜单：重命名 / 置顶 / 删除 (session-menu)", () => {
  test("readPinnedSessions / toggleSessionPin 读写去重、取消置顶与同步 terminal.pin", () => {
    const prevChecking = mockChecking;
    try {
      sharedStore.delete(PINNED_KEY);
      localStore.delete(PINNED_KEY);
      mockRunCalls.length = 0;

      // 初始空数组与非法值回退
      expect(PINNED_KEY).toBe("studio-cn.pinned");
      expect(readPinnedSessions()).toEqual([]);
      sharedStore.set(PINNED_KEY, "bad-value");
      localStore.set(PINNED_KEY, "{not-json");
      expect(readPinnedSessions()).toEqual([]);
      sharedStore.delete(PINNED_KEY);
      localStore.delete(PINNED_KEY);

      // 非 check 模式下置顶并去重，同时调用 terminal.pin
      mockChecking = false;
      const r1 = toggleSessionPin(["t1", "sess-1", "t1", " "], true, "t1");
      expect(r1.pinned).toBe(true);
      expect(r1.list).toEqual(["t1", "sess-1"]);
      expect(sharedStore.get(PINNED_KEY)).toEqual(["t1", "sess-1"]);
      expect(JSON.parse(localStore.get(PINNED_KEY))).toEqual(["t1", "sess-1"]);
      expect(mockRunCalls).toEqual([{ cmd: "terminal.pin", args: { terminal: "t1", pinned: true } }]);

      // shared 缺失时从 localStorage 回退恢复
      sharedStore.delete(PINNED_KEY);
      expect(readPinnedSessions()).toEqual(["t1", "sess-1"]);

      // nextPinned=null 自动取反取消置顶，并清除全部关联 key
      mockRunCalls.length = 0;
      const r2 = toggleSessionPin(["sess-1", "t1"], null, "t1");
      expect(r2.pinned).toBe(false);
      expect(r2.list).toEqual([]);
      expect(readPinnedSessions()).toEqual([]);
      expect(mockRunCalls).toEqual([{ cmd: "terminal.pin", args: { terminal: "t1", pinned: false } }]);

      // 保留其他会话的置顶记录
      toggleSessionPin(["t2"], true, null);
      toggleSessionPin(["t3"], true, null);
      toggleSessionPin(["t2"], false, null);
      expect(readPinnedSessions()).toEqual(["t3"]);

      // checking() === true 时绝不触发 run("terminal.pin")
      mockChecking = true;
      mockRunCalls.length = 0;
      toggleSessionPin(["t4"], true, "t4");
      expect(mockRunCalls).toEqual([]);
    } finally {
      mockChecking = prevChecking;
      mockRunCalls.length = 0;
      sharedStore.delete(PINNED_KEY);
      localStore.delete(PINNED_KEY);
    }
  });

  test("buildSpaceSessionTree 置顶优先且组内保持稳定 Tab/Pane 顺序（含原生 agent.pinned）", () => {
    const baseNow = 1735300000000;
    const spaceList = [
      {
        id: "sp-pin",
        index: 1,
        name: "Pin Space",
        folder: "/repo/pin",
        active: true,
        tabs: [
          { id: "tb-1", index: 1, name: "Tab 1", named: true, active: true },
          { id: "tb-2", index: 2, name: "Tab 2", named: true, active: false },
          { id: "tb-3", index: 3, name: "Tab 3", named: true, active: false },
          { id: "tb-4", index: 4, name: "Tab 4", named: true, active: false },
        ],
      },
    ];
    const paneList = [
      { pane: "p1", tab: "tb-1", terminal: "t1", title: "claude", focused: true, program: { key: "claude", name: "Claude Code", agent: true } },
      { pane: "p2", tab: "tb-2", terminal: "t2", title: "kimi", focused: false, program: { key: "kimi", name: "Kimi", agent: true } },
      { pane: "p3", tab: "tb-3", terminal: "t3", title: "codex", focused: false, program: { key: "codex", name: "Codex", agent: true } },
      { pane: "p4", tab: "tb-4", terminal: "t4", title: "zsh", focused: false, program: { key: "shell", name: "zsh", shell: true } },
    ];
    const termList = [
      { address: "t1", state: "live", cwd: "/repo/pin", foreground: { pid: 1, cwd: "/repo/pin" } },
      { address: "t2", state: "live", cwd: "/repo/pin", foreground: { pid: 2, cwd: "/repo/pin" } },
      { address: "t3", state: "live", cwd: "/repo/pin", foreground: { pid: 3, cwd: "/repo/pin" } },
      { address: "t4", state: "live", cwd: "/repo/pin", foreground: { pid: 4, cwd: "/repo/pin" } },
    ];
    // t2 通过原生 agent.pinned 置顶，t4 通过本地 studio-cn.pinned 置顶；t1/t3 未置顶
    const agentList = [
      { address: "t1", pane: "p1", space: "sp-pin", tab: "tb-1", status: "blocked", pinned: false },
      { address: "t2", pane: "p2", space: "sp-pin", tab: "tb-2", status: "done", pinned: true },
      { address: "t3", pane: "p3", space: "sp-pin", tab: "tb-3", status: "working", pinned: false },
    ];
    const groups = buildSpaceSessionTree(spaceList, agentList, termList, paneList, [], {}, {
      now: baseNow,
      pinned: ["t4"],
    });
    const sessions = groups[0].sessions;
    // 置顶组 [t2, t4] 在前并维持 Tab 顺序，非置顶组 [t1, t3] 在后并维持 Tab 顺序（不被 blocked/working 扰乱）
    expect(sessions.map((s) => s.key)).toEqual(["t2", "t4", "t1", "t3"]);
    expect(sessions.map((s) => s.pinned)).toEqual([true, true, false, false]);
    expect(isSessionPinned(["t2"], [], { pinned: true })).toBe(true);
    expect(isSessionPinned(["t2"], [], { pinned: false })).toBe(false);
  });

  test("closeCommandForSession 完整覆盖 5 种路由分支", () => {
    const splitPanes = [
      { pane: "p1", tab: "tb-split", terminal: "t1" },
      { pane: "p2", tab: "tb-split", terminal: "t2" },
      { pane: "p3", tab: "tb-single", terminal: "t3" },
    ];
    // 1. 分屏多窗格 -> pane.close
    expect(closeCommandForSession({ tabId: "tb-split", paneId: "p2", terminalAddress: "t2" }, splitPanes))
      .toEqual({ command: "pane.close", args: { pane: "p2" } });
    // 2. 单窗格 Tab -> tab.close
    expect(closeCommandForSession({ tabId: "tb-single", paneId: "p3", terminalAddress: "t3" }, splitPanes))
      .toEqual({ command: "tab.close", args: { id: "tb-single" } });
    // 3. 无 Tab 但有 Pane -> pane.close
    expect(closeCommandForSession({ tabId: null, paneId: "p9", terminalAddress: "t9" }, splitPanes))
      .toEqual({ command: "pane.close", args: { pane: "p9" } });
    // 4. 纯后台终端 -> terminal.kill
    expect(closeCommandForSession({ tabId: null, paneId: null, terminalAddress: "t-bg" }, splitPanes))
      .toEqual({ command: "terminal.kill", args: { terminal: "t-bg" } });
    // 5. 无任何目标 -> null
    expect(closeCommandForSession({ tabId: null, paneId: null, terminalAddress: null }, splitPanes))
      .toBeNull();
    expect(closeCommandForSession(null, splitPanes)).toBeNull();
  });

  test("studio-bar/main.js 源码契约包含右键触发、session-menu 三项、图钉微标与 RENAME_REQ_KEY", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    expect(RENAME_REQ_KEY).toBe("studio-cn.rename-req");
    expect(barSrc).toContain('PINNED_KEY = "studio-cn.pinned"');
    expect(barSrc).toContain('RENAME_REQ_KEY = "studio-cn.rename-req"');
    expect(barSrc).toContain('.on_mouse_down("right"');
    expect(barSrc).toContain("this.openSessionMenu(group, s, allPanes, mode)");
    expect(barSrc).toContain('role: "session-menu"');
    expect(barSrc).toContain('if (this.role === "session-menu") return this.renderSessionMenu();');
    expect(barSrc).toContain("sb-smenu-rename");
    expect(barSrc).toContain("sb-smenu-pin");
    expect(barSrc).toContain("sb-smenu-delete");
    expect(barSrc).toContain("-s-pin-");
    expect(barSrc).toContain("consumeRenameRequest");
    expect(barSrc).toContain("Pin to top");
    expect(barSrc).toContain("Unpin");
    expect(barSrc).toContain('"menu_item"');
    expect(barSrc).not.toContain('"menuitem"');
  });
});
