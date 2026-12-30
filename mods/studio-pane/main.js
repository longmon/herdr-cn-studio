// 现代研发室 28px 极简窗格标题栏。
// 消费 shared("studio-cn.places") 与 agents() 渲染左侧状态呼吸圆点、语义标题、Git 分支微标，
// 以及右侧纯矢量放大/关闭按钮（零外部 SVG 文件依赖）。

import { View, div, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, agents, spaces, props, run, shared, theme } from "herdr";

const PLACES_KEY = "studio-cn.places";
const ALIASES_KEY = "studio-cn.aliases";
const FONT = "Geist";
const MONO_FONT = "Geist Mono";

const TOKENS = {
  light: {
    surface: "#FFFFFF",
    raised: "#F8FAFC",
    border: "#E4E7EC",
    hover: "#F1F5F9",
    dangerHover: "#FEE2E2",
    text: "#111827",
    muted: "#667085",
    dim: "#98A2B3",
    accent: "#2563EB",
    needs: "#EF4444",
    approve: "#F59E0B",
    working: "#2563EB",
    done: "#10B981",
    idle: "#94A3B8",
  },
  dark: {
    surface: "#181D29",
    raised: "#1F2636",
    border: "#262D3D",
    hover: "#242C3D",
    dangerHover: "#3F1D26",
    text: "#F1F5F9",
    muted: "#94A3B8",
    dim: "#64748B",
    accent: "#38BDF8",
    needs: "#FB7185",
    approve: "#FBBF24",
    working: "#38BDF8",
    done: "#34D399",
    idle: "#64748B",
  },
};

const AGENT_TITLE_PREFIX_SOURCE = [
  "Antigravity(?:\\s+CLI)?",
  "Claude(?:\\s+Code)?",
  "Codex(?:\\s+CLI)?",
  "Gemini(?:\\s+CLI)?",
  "Kimi(?:\\s+CLI)?",
  "OpenCode",
  "Cursor(?:\\s+Agent)?",
  "Aider",
  "Windsurf",
  "Copilot(?:\\s+CLI)?",
  "Amp",
  "Pi",
  "GPT-[A-Za-z0-9._-]+",
  "(?:Claude\\s+)?(?:Opus|Sonnet|Haiku)(?:\\s+[0-9][0-9.]*)?",
].join("|");
const AGENT_TITLE_PREFIX_RE = new RegExp(`^(${AGENT_TITLE_PREFIX_SOURCE})(?:\\s*[·•|—–:]\\s*|\\s+-\\s+)(.+)$`, "i");

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 将前置 AI Agent/模型名标题重排为「任务简要 · 模型」，普通标题与无分隔符文本保持原样。 */
export function formatTaskFirstTitle(raw, programName = "") {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  let model = "";
  let task = "";
  const prog = typeof programName === "string" ? programName.trim() : "";
  if (prog.length >= 2) {
    const progRe = new RegExp(`^(${escapeRegExp(prog)})(?:\\s*[·•|—–:]\\s*|\\s+-\\s+)(.+)$`, "i");
    const pm = text.match(progRe);
    if (pm) {
      model = pm[1].trim();
      task = pm[2].trim();
    }
  }
  if (!model) {
    const m = text.match(AGENT_TITLE_PREFIX_RE);
    if (m) {
      model = m[1].trim();
      task = m[2].trim();
    }
  }
  if (!model || !task || task.toLowerCase() === model.toLowerCase()) return text;
  return `${task} · ${model}`;
}

export function explicitTabName(tab) {
  if (!tab?.named || typeof tab.name !== "string") return null;
  const name = tab.name.trim();
  return name && !/^(?:\d+|tb\d+)$/.test(name) ? name : null;
}

function appearance() {
  const bg = String(theme()?.background ?? "#ffffff").replace("#", "");
  if (bg.length < 6) return "light";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45 ? "dark" : "light";
}

function normalizeAliasMap(map) {
  const out = {};
  if (!map || typeof map !== "object" || Array.isArray(map)) return out;
  for (const [k, v] of Object.entries(map)) {
    if (typeof k !== "string" || !k.trim() || typeof v !== "string") continue;
    const trimmed = v.trim();
    if (trimmed) out[k] = trimmed;
  }
  return out;
}

export function readAliases() {
  const raw = shared(ALIASES_KEY);
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return {
      spaces: normalizeAliasMap(raw.spaces),
      sessions: normalizeAliasMap(raw.sessions),
    };
  }
  try {
    const stored = localStorage.getItem(ALIASES_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return {
          spaces: normalizeAliasMap(parsed.spaces),
          sessions: normalizeAliasMap(parsed.sessions),
        };
      }
    }
  } catch {}
  return { spaces: {}, sessions: {} };
}

export function aliasForSession(keys, aliases = readAliases()) {
  const map = aliases?.sessions;
  if (!map || typeof map !== "object") return null;
  for (const key of Array.isArray(keys) ? keys : [keys]) {
    if (typeof key !== "string" || !key.trim()) continue;
    const val = map[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function readPlace(terminal) {
  if (!terminal) return null;
  const map = shared(PLACES_KEY);
  if (!map || typeof map !== "object" || Array.isArray(map)) return null;
  const entry = map[terminal];
  return entry && typeof entry === "object" ? entry : null;
}

function statusMeta(t, status) {
  if (status === "blocked") {
    return { kind: "needs", color: t.needs, label: "Needs you", pulse: true, period: 1000, minOpacity: 0.28 };
  }
  if (status === "working") {
    return { kind: "working", color: t.working, label: "Working", pulse: true, period: 1200, minOpacity: 0.35 };
  }
  if (status === "done") {
    return { kind: "done", color: t.done, label: "Done", pulse: false };
  }
  if (status === "idle") {
    return { kind: "idle", color: t.idle, label: "", pulse: false };
  }
  return null;
}

function vectorIcon(kind, color, size = 12) {
  const pb = PathBuilder.stroke(1.35);
  if (kind === "zoom") {
    pb.move_to("58%", "17%").line_to("83%", "17%").line_to("83%", "42%")
      .move_to("83%", "17%").line_to("56%", "44%")
      .move_to("42%", "83%").line_to("17%", "83%").line_to("17%", "58%")
      .move_to("17%", "83%").line_to("44%", "56%");
  } else if (kind === "unzoom") {
    pb.move_to("58%", "17%").line_to("58%", "42%").line_to("83%", "42%")
      .move_to("42%", "83%").line_to("42%", "58%").line_to("17%", "58%");
  } else {
    pb.move_to("24%", "24%").line_to("76%", "76%")
      .move_to("76%", "24%").line_to("24%", "76%");
  }
  return div().size(size).flex_none()
    .child(window.paint_path(pb.build(), color).size_full());
}

const DEMO_PANE = {
  pane: "demo",
  terminal: null,
  title: "Billing Index Refactor",
  name: null,
  cwd: null,
  branch: "feat/reconcile",
  program: { name: "claude", agent: true, shell: false },
  status: "working",
  focused: true,
  zoomed: false,
};

export default class StudioPane extends View {
  init() {
    this.hovered = false;
  }

  me() {
    if (props()?.demo === true) return DEMO_PANE;
    const paneId = props()?.pane;
    return panes().find((item) => item.pane === paneId) ?? null;
  }

  agentFor(p) {
    if (!p) return null;
    const list = agents();
    if (!Array.isArray(list)) return null;
    if (p.terminal) {
      const byTerm = list.find((a) => a.address === p.terminal);
      if (byTerm) return byTerm;
    }
    return list.find((a) => a.pane === p.pane) ?? null;
  }

  tabFor(p) {
    const tabId = p?.tab;
    if (!tabId) return null;
    const list = spaces();
    if (!Array.isArray(list)) return null;
    for (const sp of list) {
      if (!Array.isArray(sp?.tabs)) continue;
      const hit = sp.tabs.find((tab) => tab?.id === tabId);
      if (hit) return hit;
    }
    return null;
  }

  titleOf(p, place, tab = null) {
    const manual = typeof p.name === "string" ? p.name.trim() : "";
    if (manual) return manual;
    const prog = p?.program?.name ?? "";
    const tabName = explicitTabName(tab);
    if (tabName) return formatTaskFirstTitle(tabName, prog);
    const topic = typeof place?.topic === "string" ? place.topic.trim() : "";
    if (topic) return formatTaskFirstTitle(topic, prog);
    if ((p.program?.agent || p.program?.shell) && p.program?.name) return p.program.name;
    const rawTitle = (typeof p.title === "string" && p.title.trim()) || p.program?.name || "Shell";
    return formatTaskFirstTitle(rawTitle, prog);
  }

  actionButton(t, id, kind, tip, active, danger, onClick) {
    const iconColor = active ? t.accent : t.muted;
    return h_flex()
      .id(id)
      .size(20)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(5)
      .cursor_pointer()
      .opacity(active || this.hovered ? 1 : 0.45)
      .hover((s) => s.bg(danger ? t.dangerHover : t.hover).opacity(1))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onClick();
      })
      .child(vectorIcon(kind, iconColor, 11));
  }

  render() {
    const t = TOKENS[appearance()];
    const demo = props()?.demo === true;
    const p = this.me();
    if (!p) return div().size_full().bg(t.surface);

    const agent = demo ? null : this.agentFor(p);
    const place = demo ? null : readPlace(p.terminal ?? agent?.address ?? null);
    const aliases = demo ? { spaces: {}, sessions: {} } : readAliases();
    const sessionAlias = demo
      ? null
      : aliasForSession([p.terminal, agent?.address, p.tab, agent?.tab], aliases);
    const status = statusMeta(t, agent?.status ?? p.status ?? null);
    const tab = demo ? null : this.tabFor(p);
    const defaultTitle = this.titleOf(p, place, tab);
    const title = sessionAlias ?? defaultTitle;
    const titleTip = sessionAlias
      ? `${sessionAlias}\nOriginally: ${defaultTitle}${p.cwd ? ` · ${p.cwd}` : ""}`
      : null;
    const keyTag = typeof place?.key === "string" && place.key.trim() && place.key.trim() !== title
      ? place.key.trim()
      : null;
    const branch = typeof p.branch === "string" && p.branch.trim() ? p.branch.trim() : null;
    const pane = p.pane;

    const statusDot = status
      ? div().id(`sp-dot-${pane}`).size(7).flex_none().rounded(4).bg(status.color)
        .when(status.pulse, (el) => el.loop("opacity", {
          from: 1,
          to: status.minOpacity,
          period: status.period,
          easing: "ease-in-out",
        }))
      : div().id(`sp-dot-${pane}`).size(6).flex_none().rounded(3)
        .bg(p.focused ? t.accent : t.dim)
        .opacity(p.focused ? 0.75 : 0.45);

    return h_flex()
      .id(`studio-pane-${pane}`)
      .size_full()
      .px(10)
      .gap(7)
      .items_center()
      .rounded_tl(9)
      .rounded_tr(9)
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .font_family(FONT)
      .text_size(12)
      .on_hover((hovered, cx) => {
        if (this.hovered === hovered) return;
        this.hovered = hovered;
        cx.notify();
      })
      .on_click(() => {
        if (!demo) run("pane.focus", { pane });
      })
      .child(statusDot)
      .when(Boolean(keyTag), (el) => el.child(
        h_flex().flex_none().h(17).px(5).rounded(4).items_center()
          .bg(t.raised).border(1).border_color(t.border)
          .child(div().text_size(10).font_family(MONO_FONT).font_semibold().text_color(t.muted).child(keyTag)),
      ))
      .child(div().flex_none().min_w(0).max_w(280).truncate()
        .font_weight(p.focused ? 600 : 500)
        .text_color(p.focused ? t.text : t.muted)
        .when(Boolean(titleTip), (el) => el.tooltip(titleTip))
        .child(title))
      .when(Boolean(status?.label) && (status.kind === "needs" || status.kind === "working"), (el) => el.child(
        h_flex().flex_none().h(17).px(6).rounded(9).items_center()
          .bg(`${status.color}18`)
          .child(div().whitespace_nowrap().text_size(10).font_semibold().text_color(status.color).child(status.label)),
      ))
      .when(Boolean(branch), (el) => el.child(
        h_flex().flex_none().max_w(160).h(17).px(6).rounded(5).items_center()
          .bg(t.raised).border(1).border_color(t.border)
          .child(div().truncate().text_size(10).font_family(MONO_FONT).text_color(t.muted).child(branch)),
      ))
      .child(div().flex_1().min_w(0))
      .when(!demo, (el) => el
        .child(this.actionButton(
          t,
          `sp-zoom-${pane}`,
          p.zoomed ? "unzoom" : "zoom",
          p.zoomed ? "Restore pane" : "Zoom pane",
          Boolean(p.zoomed),
          false,
          () => run("pane.zoom", { pane }),
        ))
        .child(this.actionButton(
          t,
          `sp-close-${pane}`,
          "close",
          "Close pane",
          false,
          true,
          () => run("pane.close", { pane }),
        )));
  }
}
