import { describe, expect, test, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const readText = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(readText(rel));

// 轻量 mock Herdr / gpui-kit 运行时，使 pip.js 与 office-view.js 可在 bun test 中直接加载。
const sharedStore = new Map();
let mockThemeBg = "#FFFFFF";
mock.module("herdr", () => ({
  shared: (key) => sharedStore.get(key),
  setShared: (key, val) => { sharedStore.set(key, val); return null; },
  agents: () => [],
  spaces: () => [],
  theme: () => ({ background: mockThemeBg }),
  settings: () => ({ zoom: 1 }),
}));
mock.module("gpui-kit", () => {
  const makeEl = () => new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "when") return (cond, fn) => (cond ? fn(makeEl()) : makeEl());
      return () => makeEl();
    },
  });
  return {
    div: makeEl,
    image: makeEl,
    svg: makeEl,
    View: class {},
  };
});

import S_LANDSCAPE from "../mods/studio-office/scene-data.js";
import S_PORTRAIT from "../mods/studio-office/scene-portrait.js";
import S_WIDE from "../mods/studio-office/scene-wide.js";
import {
  resolveScene,
  charEm,
  measureEm,
  layout as sceneLayout,
  signPlates,
  camera,
  keepView,
  roomView,
} from "../mods/studio-office/place.js";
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
  inBand,
  focusAt,
  sayBoxes,
  officeView,
} = await import("../mods/studio-office/office-view.js");

const SCENES = { landscape: S_LANDSCAPE, portrait: S_PORTRAIT, wide: S_WIDE };
const LAYOUT = readJson("layouts/studio-cn.json");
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

  test("三种场景的 答疑台 / 茶水间 路牌尺寸足够容纳中文文字", () => {
    for (const scene of [S_LANDSCAPE, S_PORTRAIT, S_WIDE]) {
      const L = sceneLayout([], undefined, scene);
      const labels = L.signs.map((s) => s.label);
      expect(labels).toContain("答疑台");
      expect(labels).toContain("茶水间");
      const plates = signPlates(L.signs, 1, null);
      expect(plates.length).toBe(2);
      for (const p of plates) {
        expect(p.w).toBeGreaterThan(measureEm(p.text) * p.fs);
        expect(p.h).toBeGreaterThan(p.fs);
      }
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

  test("pipArea 在 studio-cn.json 树下避让顶栏 40px 与右侧停靠栏", () => {
    const areaRightOpen = pipArea({ width: 1440, height: 900 }, LAYOUT, 1);
    expect(areaRightOpen.y).toBe(40 + 6 + 8);
    expect(areaRightOpen.x).toBe(8 + 8);
    expect(areaRightOpen.x + areaRightOpen.w).toBe(1440 - (8 + 380 + 8 + 8));

    const pipTree = structuredClone(LAYOUT);
    findNode(pipTree, "office-right").hidden = true;
    const areaPip = pipArea({ width: 1440, height: 900 }, pipTree, 1);
    expect(areaPip.x + areaPip.w).toBe(1440 - (8 + 8));

    const spacesOpenTree = structuredClone(pipTree);
    findNode(spacesOpenTree, "studio-spaces").hidden = false;
    const areaSpacesOpen = pipArea({ width: 1440, height: 900 }, spacesOpenTree, 1);
    expect(areaSpacesOpen.x).toBe(8 + 216 + 8 + 8);

    const clamped = clampPlace({ x: 9999, y: -200 }, { w: 360, h: 196 }, areaPip, 1);
    expect(clamped.x + 360).toBeLessThanOrEqual(areaPip.x + areaPip.w);
    expect(clamped.y).toBeGreaterThanOrEqual(areaPip.y);
  });

  test("窄屏 W<420 折叠按钮为 右/底/浮，极宽栏完整显示且不丢核心胶囊", () => {
    const narrow = dockControlLayout(380, "auto", "portrait");
    expect(narrow.compact).toBe(true);
    expect(narrow.orientLabel).toBe("自动");
    const narrowChips = bandChips(380, {
      dock: true,
      compact: true,
      reserve: DOCK.right + narrow.totalW + 6,
      right: DOCK.right,
      top: DOCK.chipTop,
      h: DOCK.chipH,
    });
    expect(narrowChips.map((c) => c.id)).toContain("o-search");
    expect(narrowChips.map((c) => c.id)).toContain("o-working");
    expect(narrowChips.map((c) => c.id)).toContain("o-needs");
    expect(narrowChips.map((c) => c.id)).toContain("o-done");

    const wide = dockControlLayout(1360, "auto", "wide");
    expect(wide.compact).toBe(false);
    expect(wide.orientLabel).toBe("自动·超宽");
  });

  test("officeView 在深浅主题与三态视口下均能无异常渲染", () => {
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
    for (const bg of ["#FFFFFF", "#131720"]) {
      mockThemeBg = bg;
      view.stage = { w: 380, h: 780 };
      expect(officeView(view, items, Date.now(), { dock: true, scenes: SCENES, orientMode: "auto" })).toBeDefined();
      expect(view.activeOrient).toBe("portrait");

      view.stage = { w: 1360, h: 250 };
      expect(officeView(view, items, Date.now(), { dock: true, scenes: SCENES, orientMode: "auto" })).toBeDefined();
      expect(view.activeOrient).toBe("wide");

      view.stage = { w: 480, h: 260 };
      expect(officeView(view, items, Date.now(), { mini: true, scenes: SCENES, orientMode: "auto" })).toBeDefined();
      expect(view.activeOrient).toBe("landscape");
    }
    mockThemeBg = "#FFFFFF";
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
  });

  test("inBand 保留 PiP 顶栏空白区域拖拽判断", () => {
    expect(inBand({ local_position: { x: 120, y: 12 } }, 1, MINI.band)).toBe(true);
    expect(inBand({ local_position: { x: 120, y: 60 } }, 1, MINI.band)).toBe(false);
    expect(inBand({}, 1, MINI.band)).toBe(false);
  });
});

describe("layouts/studio-cn.json、keys.json 与模块源码契约", () => {
  test("布局无旧 rail、配备默认折叠的 studio-spaces 且默认右侧展开、底部隐藏", () => {
    expect(findNode(LAYOUT, "rail")).toBeNull();
    const topbar = findNode(LAYOUT, "studio-topbar");
    expect(topbar?.size?.px).toBe(40);
    expect(topbar?.content?.mod).toBe("studio-bar");

    const body = findNode(LAYOUT, "studio-body");
    expect(body?.padding).toEqual([6, 8]);
    expect(body?.children?.[0]?.id).toBe("studio-spaces");
    const spacesRail = findNode(LAYOUT, "studio-spaces");
    expect(spacesRail).not.toBeNull();
    expect(spacesRail.hidden).toBe(true);
    expect(spacesRail.size?.px).toBe(216);
    expect(spacesRail.min).toBe(170);
    expect(spacesRail.max).toBe(320);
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

  test("keys.json 绑定 layout:studio-cn 核心快捷键", () => {
    const map = KEYS["layout:studio-cn"];
    expect(map).toBeDefined();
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

  test("studio-bar/main.js 支持全量空间查看（无 max_w 锁死、含侧栏与下拉弹窗）", () => {
    const barSrc = readText("mods/studio-bar/main.js");
    expect(barSrc).not.toContain("max_w(460)");
    expect(barSrc).toContain("sb-spaces-rail-btn");
    expect(barSrc).toContain("sb-spaces-all-btn");
    expect(barSrc).toContain("spaces-popup");
    expect(barSrc).toContain("spaces-rail");
    expect(barSrc).toContain("spaces_toggle");
    expect(barSrc).toContain("studio-cn.spaces-rail");
    expect(barSrc).not.toContain("cozy-");
    expect(barSrc).not.toContain("cn-office");
    expect(barSrc).not.toContain("cn-accounts");
    expect(barSrc).not.toContain("cn-rail");
    expect(barSrc).not.toContain("cn-tabs");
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

  test("studio-pane/main.js 极简洁净且消费 studio-cn.places", () => {
    const src = readText("mods/studio-pane/main.js");
    expect(src).toContain("studio-cn.places");
    expect(src).toContain("pane.zoom");
    expect(src).toContain("pane.close");
    expect(src).not.toContain("cozy-");
    expect(src).not.toContain("cn-pane");
    expect(src).not.toContain("cn-tabs");
  });
});
