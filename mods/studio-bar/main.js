// 现代研发室 · 40px 极简顶部指挥条（兼全局唯一单例引擎）
// 角色：
// - 默认 "bar"：左侧空间/标签轻切换，中段拖拽友好的五路 Agent 状态摘要与异常提醒，
//   右侧四态停靠切换、方向切换、极简账号额度胶囊与设置入口；同时承担唯一 scan.sh 轮询、
//   四态停靠协调、PiP 浮窗生命周期、全局快捷键响应与最近终端焦点历史。
// - "popup"：280×340 轻量账号切换与额度弹窗（读取 mods/studio-bar/cca --porcelain）。

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import {
  spaces,
  agents,
  terminals,
  panes,
  focused,
  run,
  exec,
  appHome,
  checking,
  settings,
  readTextFile,
  writeTextFile,
  openOverlay,
  closeOverlay,
  props,
  shared,
  setShared,
  nextCommand,
  theme,
  layout,
  window as appWindow,
} from "herdr";

// 共享状态键（与 studio-office 对齐）
export const DOCK_KEY = "studio-cn.dock";
export const DOCK_LAST_KEY = "studio-cn.dock-last";
export const ORIENT_KEY = "studio-cn.orient";
export const SPACES_RAIL_KEY = "studio-cn.spaces-rail-v2";
export const PLACES_KEY = "studio-cn.places";
export const ALIASES_KEY = "studio-cn.aliases";
export const PINNED_KEY = "studio-cn.pinned";
export const RENAME_REQ_KEY = "studio-cn.rename-req";
export const PIP_FLAG_KEY = "studio-cn.pip";
export const PIP_PLACE_KEY = "studio-cn.pip-place";
export const PIP_SIZE_KEY = "studio-cn.pip-size";
export const SCAN_SHARED_KEY = "studio-cn.scan";
export const SCAN_REQ_KEY = "studio-cn.scan-req";
export const FILTER_KEY = "studio-cn.filter";
export const NOTICE_KEY = "studio-cn.notice";
export const NOTICE_ACT_KEY = "studio-cn.notice-act";
export const ACCOUNT_UPDATED_KEY = "studio-cn.account-updated";
export const DAYNIGHT_KEY = "studio-cn.daynight";
export const SCENE_TONE_KEY = "studio-cn.scene-tone";
export const DAYNIGHT_MODES = ["auto", "light", "dark"];
export const DAY_START_HOUR = 6;
export const NIGHT_START_HOUR = 19;

const DAYNIGHT_MODE_SET = new Set(DAYNIGHT_MODES);
const DAYNIGHT_LABELS = { auto: "Auto", light: "Day", dark: "Night" };
const DAYNIGHT_CHECK_MS = 60_000;

const DOCK_MODES = new Set(["right", "bottom", "pip", "hidden"]);
const DOCK_CYCLE = ["right", "bottom", "pip"];
const DOCK_CYCLE_SET = new Set(DOCK_CYCLE);
const ORIENT_MODES = new Set(["auto", "portrait", "wide", "landscape"]);
const ORIENT_CYCLE = ["auto", "portrait", "wide", "landscape"];

const DOCK_OPTIONS = [
  { id: "right", label: "Right", tip: "Dock on the right (Ctrl+Option+D to cycle)" },
  { id: "bottom", label: "Bottom", tip: "Dock at the bottom (Ctrl+Option+D to cycle)" },
  { id: "pip", label: "Float", tip: "Switch to floating window (Ctrl+Option+D to cycle)" },
  { id: "hidden", label: "Hide", tip: "Hide office (Ctrl+Option+P to toggle)" },
];

const ORIENT_LABELS = {
  auto: "Auto",
  portrait: "Portrait",
  wide: "Wide",
  landscape: "Landscape",
};

const POLL_MS = 3000;
const TICK_MS = 250;
const ACCOUNT_POLL_MS = 30000;
const PULSE_MS = 850;
const STALL_MS = 10 * 60 * 1000;
const HISTORY_MAX = 50;
const TERM_FONT = 14;
const TERM_FONT_MIN = 8;
const TERM_FONT_MAX = 32;
const PIP_DEFAULT_SIZE = { w: 360, h: 196 };
const PIP_MARGIN = 10;
const TOPBAR_H = 40;
const POPUP_W = 280;
const POPUP_H = 340;
const SPACES_POPUP_W = 280;
const SPACES_POPUP_H = 440;
const ACCOUNT_NAME_RE = /^[A-Za-z0-9_-]+$/;
const RESERVED_NAMES = new Set(["ls", "add", "share", "use", "current", "launch", "shell-init", "help"]);
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONO = "Geist Mono";
const CLEAR = "#00000000";

const PALETTE = {
  light: {
    chrome: "#F2F4F7",
    canvas: "#F7F8FA",
    surface: "#FFFFFF",
    raised: "#F8FAFC",
    border: "#E4E7EC",
    selected: "#EFF6FF",
    selectedBg: "#DBEAFE",
    selectedBorder: "#93C5FD",
    selectedText: "#1D4ED8",
    hover: "#E8EDF3",
    hoverSoft: "#F1F5F9",
    text: "#111827",
    muted: "#667085",
    dim: "#98A2B3",
    accent: "#2563EB",
    accentText: "#FFFFFF",
    working: "#2563EB",
    blocked: "#EF4444",
    warn: "#D97706",
    done: "#10B981",
    idle: "#94A3B8",
    track: "#E2E8F0",
  },
  dark: {
    chrome: "#0D1017",
    canvas: "#11141C",
    surface: "#181D29",
    raised: "#1F2636",
    border: "#262D3D",
    selected: "#1B2A42",
    selectedBg: "#1E3A5F",
    selectedBorder: "#38BDF880",
    selectedText: "#7DD3FC",
    hover: "#222A3A",
    hoverSoft: "#1E2534",
    text: "#F1F5F9",
    muted: "#94A3B8",
    dim: "#64748B",
    accent: "#38BDF8",
    accentText: "#0B1120",
    working: "#38BDF8",
    blocked: "#FB7185",
    warn: "#FBBF24",
    done: "#34D399",
    idle: "#64748B",
    track: "#263044",
  },
};

const isDarkHex = (hex) => {
  const clean = String(hex ?? "").replace("#", "");
  if (clean.length < 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
};

function tokens() {
  const t = theme() ?? {};
  const dark = isDarkHex(t.chrome ?? t.background ?? "#F2F4F7");
  const base = dark ? PALETTE.dark : PALETTE.light;
  return {
    dark,
    chrome: t.chrome ?? base.chrome,
    canvas: t.canvas ?? base.canvas,
    surface: t.surface ?? base.surface,
    raised: t.raised ?? base.raised,
    border: t.border ?? base.border,
    selected: t.selected ?? base.selected,
    selectedBg: base.selectedBg,
    selectedBorder: base.selectedBorder,
    selectedText: base.selectedText,
    hover: t.hover ?? base.hover,
    hoverSoft: base.hoverSoft,
    text: t.foreground ?? base.text,
    muted: t.muted ?? base.muted,
    dim: t.dim ?? base.dim,
    accent: t.accent ?? base.accent,
    accentText: t.accent_foreground ?? base.accentText,
    working: t.working ?? base.working,
    blocked: t.blocked ?? base.blocked,
    warn: base.warn,
    done: t.done ?? base.done,
    idle: t.idle ?? base.idle,
    track: base.track,
  };
}

const ccaPath = () => `${appHome()}/mods/studio-bar/cca`;
const scanPath = () => `${appHome()}/mods/studio-office/scan.sh`;
const shellQuote = (s) => `'${String(s ?? "").replace(/'/g, "'\\''")}'`;
const errorText = (res, fallback) => {
  const msg = String(res?.stderr || res?.stdout || "").trim().replace(/\.$/, "");
  return msg || fallback;
};

function readPref(key, allowed, fallback) {
  try {
    const stored = localStorage.getItem(key);
    if (typeof stored === "string" && allowed.has(stored)) return stored;
  } catch {}
  const fromShared = shared(key);
  if (typeof fromShared === "string" && allowed.has(fromShared)) return fromShared;
  return fallback;
}

function readDockMode() {
  const fromShared = shared(DOCK_KEY);
  if (typeof fromShared === "string" && DOCK_MODES.has(fromShared)) return fromShared;
  return readPref(DOCK_KEY, DOCK_MODES, "right");
}

function readDockLast() {
  const fromShared = shared(DOCK_LAST_KEY);
  if (typeof fromShared === "string" && DOCK_CYCLE_SET.has(fromShared)) return fromShared;
  return readPref(DOCK_LAST_KEY, DOCK_CYCLE_SET, "right");
}

export function readOrientMode() {
  const fromShared = shared(ORIENT_KEY);
  if (typeof fromShared === "string" && ORIENT_MODES.has(fromShared)) return fromShared;
  return readPref(ORIENT_KEY, ORIENT_MODES, "auto");
}

export function readDayNightMode() {
  const fromShared = shared(DAYNIGHT_KEY);
  if (typeof fromShared === "string" && DAYNIGHT_MODE_SET.has(fromShared)) return fromShared;
  try {
    const stored = localStorage.getItem(DAYNIGHT_KEY);
    if (typeof stored === "string" && DAYNIGHT_MODE_SET.has(stored)) return stored;
  } catch {}
  return "auto";
}

export function writeDayNightMode(mode) {
  const next = DAYNIGHT_MODE_SET.has(mode) ? mode : "auto";
  setShared(DAYNIGHT_KEY, next);
  try {
    localStorage.setItem(DAYNIGHT_KEY, next);
  } catch {}
  return next;
}

export function resolveDayNightTone(mode, now = new Date()) {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  const date = now instanceof Date ? now : new Date(now);
  const hour = Number.isFinite(date.getHours()) ? date.getHours() : 12;
  return hour >= DAY_START_HOUR && hour < NIGHT_START_HOUR ? "light" : "dark";
}

export function nextDayNightMode(mode) {
  const idx = DAYNIGHT_MODES.indexOf(DAYNIGHT_MODE_SET.has(mode) ? mode : "auto");
  return DAYNIGHT_MODES[(idx + 1) % DAYNIGHT_MODES.length];
}

function savePref(key, value) {
  setShared(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function readSpacesRail() {
  const fromShared = shared(SPACES_RAIL_KEY);
  if (typeof fromShared === "boolean") return fromShared;
  try {
    const stored = localStorage.getItem(SPACES_RAIL_KEY);
    if (stored === "true" || stored === "1") return true;
    if (stored === "false" || stored === "0") return false;
  } catch {}
  return true;
}

function normalizeAliases(raw) {
  const out = { spaces: {}, sessions: {} };
  if (!raw || typeof raw !== "object") return out;
  if (raw.spaces && typeof raw.spaces === "object") {
    for (const [k, v] of Object.entries(raw.spaces)) {
      const key = String(k ?? "").trim();
      const val = typeof v === "string" ? v.trim() : "";
      if (key && val) out.spaces[key] = val;
    }
  }
  if (raw.sessions && typeof raw.sessions === "object") {
    for (const [k, v] of Object.entries(raw.sessions)) {
      const key = String(k ?? "").trim();
      const val = typeof v === "string" ? v.trim() : "";
      if (key && val) out.sessions[key] = val;
    }
  }
  return out;
}

export function readAliases() {
  const fromShared = shared(ALIASES_KEY);
  if (fromShared && typeof fromShared === "object" && (fromShared.spaces || fromShared.sessions)) {
    return normalizeAliases(fromShared);
  }
  try {
    const stored = localStorage.getItem(ALIASES_KEY);
    if (stored) return normalizeAliases(JSON.parse(stored));
  } catch {}
  return { spaces: {}, sessions: {} };
}

function persistAliases(next) {
  const clean = normalizeAliases(next);
  setShared(ALIASES_KEY, clean);
  try {
    localStorage.setItem(ALIASES_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

function uniqueKeys(keys) {
  const seen = new Set();
  const list = Array.isArray(keys) ? keys : [keys];
  for (const raw of list) {
    const k = String(raw ?? "").trim();
    if (k) seen.add(k);
  }
  return [...seen];
}

export function resolveSpaceAlias(space, aliases = null) {
  const id = typeof space === "string" ? space : space?.id;
  if (!id) return null;
  const map = aliases ? normalizeAliases(aliases) : readAliases();
  const val = map.spaces[String(id)];
  return val ? val : null;
}

export function resolveSessionAlias(keys, aliases = null) {
  const list = uniqueKeys(keys);
  if (!list.length) return null;
  const map = aliases ? normalizeAliases(aliases) : readAliases();
  for (const k of list) {
    if (map.sessions[k]) return map.sessions[k];
  }
  return null;
}

export function saveSpaceAlias(spaceId, name) {
  const id = String(spaceId ?? "").trim();
  if (!id) return readAliases();
  const next = readAliases();
  const trimmed = String(name ?? "").trim();
  if (trimmed) next.spaces[id] = trimmed;
  else delete next.spaces[id];
  const saved = persistAliases(next);
  if (!checking()) {
    try {
      run("space.rename", { id, name: trimmed });
    } catch {}
  }
  return saved;
}

export function explicitTabName(tab, agent) {
  if (tab?.named && typeof tab.name === "string") {
    const name = tab.name.trim();
    if (name && !/^(?:\d+|tb\d+)$/.test(name)) return name;
  }
  if ((!tab || tab.named !== false) && typeof agent?.tab_name === "string") {
    const name = agent.tab_name.trim();
    if (name && !/^(?:\d+|tb\d+)$/.test(name)) return name;
  }
  return "";
}

export function saveSessionAlias(keys, name, tabId = null) {
  const list = uniqueKeys(keys);
  if (!list.length) return readAliases();
  const next = readAliases();
  const trimmed = String(name ?? "").trim();
  for (const k of list) {
    if (trimmed) next.sessions[k] = trimmed;
    else delete next.sessions[k];
  }
  const saved = persistAliases(next);
  const tid = typeof tabId === "string" ? tabId.trim() : "";
  if (tid && !checking()) {
    try {
      run("tab.rename", { id: tid, name: trimmed });
    } catch {}
  }
  return saved;
}

function normalizePinnedList(raw) {
  if (!Array.isArray(raw)) return [];
  return uniqueKeys(raw);
}

export function readPinnedSessions() {
  const fromShared = shared(PINNED_KEY);
  if (Array.isArray(fromShared)) return normalizePinnedList(fromShared);
  try {
    const stored = localStorage.getItem(PINNED_KEY);
    if (stored) return normalizePinnedList(JSON.parse(stored));
  } catch {}
  return [];
}

function persistPinnedSessions(list) {
  const clean = normalizePinnedList(list);
  setShared(PINNED_KEY, clean);
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

export function isSessionPinned(keys, pinnedList, agent = null) {
  if (agent?.pinned === true) return true;
  const list = Array.isArray(pinnedList) ? pinnedList : [];
  if (!list.length) return false;
  const pinnedSet = new Set(list);
  for (const k of uniqueKeys(keys)) {
    if (pinnedSet.has(k)) return true;
  }
  return false;
}

export function toggleSessionPin(keys, nextPinned = null, terminalAddress = null) {
  const normKeys = uniqueKeys(keys);
  const currentList = readPinnedSessions();
  const curPinned = isSessionPinned(normKeys, currentList);
  const finalPinned = nextPinned === null || nextPinned === undefined ? !curPinned : Boolean(nextPinned);
  let nextList;
  if (finalPinned) {
    nextList = uniqueKeys([...currentList, ...normKeys]);
  } else {
    const removeSet = new Set(normKeys);
    nextList = currentList.filter((k) => !removeSet.has(k));
  }
  const list = persistPinnedSessions(nextList);
  const addr = typeof terminalAddress === "string" ? terminalAddress.trim() : "";
  if (addr && !checking()) {
    try {
      run("terminal.pin", { terminal: addr, pinned: finalPinned });
    } catch {}
  }
  return { pinned: finalPinned, list };
}

export function closeCommandForSession(jumpTarget, allPanes = []) {
  const paneId = jumpTarget?.paneId ?? null;
  const tabId = jumpTarget?.tabId ?? null;
  const terminalAddress = jumpTarget?.terminalAddress ?? null;
  const pList = Array.isArray(allPanes) ? allPanes : [];
  const tabPaneCount = tabId ? pList.filter((p) => p?.tab === tabId).length : 0;
  if (paneId && tabId && tabPaneCount > 1) {
    return { command: "pane.close", args: { pane: paneId } };
  }
  if (tabId) {
    return { command: "tab.close", args: { id: tabId } };
  }
  if (paneId) {
    return { command: "pane.close", args: { pane: paneId } };
  }
  if (terminalAddress) {
    return { command: "terminal.kill", args: { terminal: terminalAddress } };
  }
  return null;
}

export function faceIndex(key, count = 24) {
  let h = 2166136261;
  for (const ch of String(key ?? "")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % count;
}

const SESSION_STATE_WORD = {
  needs: "Needs you",
  approve: "Approve",
  working: "Working",
  done: "Done",
  idle: "Idle",
  shell: "Shell",
};

function normPath(p) {
  return String(p ?? "").replace(/\/+$/, "");
}

function cleanSnippet(value, limit = 44) {
  const text = String(value ?? "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

const KNOWN_AGENT_PREFIX_SRC = [
  "Antigravity(?:\\s+CLI)?",
  "Claude(?:\\s+Code)?(?:\\s+(?:Opus|Sonnet|Haiku)(?:\\s+[0-9][0-9.]*)?)?",
  "(?:Opus|Sonnet|Haiku)(?:\\s+[0-9][0-9.]*)?",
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
].join("|");
const TASK_FIRST_RE = new RegExp(`^(${KNOWN_AGENT_PREFIX_SRC})(?:\\s*[·•|—–:/]\\s*|\\s+-\\s+)(.+)$`, "i");

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function formatTaskFirstTitle(raw, programName = "") {
  const text = String(raw ?? "").trim();
  if (!text) return "";

  let match = text.match(TASK_FIRST_RE);
  if (!match) {
    const prog = String(programName ?? "").trim();
    if (prog.length >= 2) {
      const progRe = new RegExp(`^(${escapeRegExp(prog)})\\s*(?:[·•|—–:]|\\s-\\s)\\s*(.+)$`, "i");
      match = text.match(progRe);
    }
  }
  if (!match) return text;

  const model = String(match[1] ?? "").trim();
  const task = String(match[2] ?? "").trim();
  if (!task || !model || task.toLowerCase() === model.toLowerCase()) return text;
  return `${task} · ${model}`;
}

function cleanLiveTitle(raw, programName = "") {
  const text = String(raw ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  if (!text || /^[~/]/.test(text) || text.includes("@") || text === programName) return "";
  if (/^(zsh|bash|fish|sh|nu)$/i.test(text)) return "";
  return text;
}

function detectBadge(raw, agent, term, pane) {
  const hints = [
    raw?.agent,
    agent?.app,
    agent?.program?.key,
    term?.program?.key,
    pane?.program?.key,
    raw?.program,
  ].filter(Boolean).map((v) => String(v).toLowerCase());
  if (hints.some((h) => h.includes("kimi"))) return "Kimi";
  if (hints.some((h) => h.includes("codex"))) return "Codex";
  if (hints.some((h) => h.includes("gemini"))) return "Gemini";
  if (hints.some((h) => h.includes("claude"))) return "Claude";
  if (agent?.program?.agent || pane?.program?.agent || term?.program?.agent) {
    return agent?.program?.name || pane?.program?.name || term?.program?.name || "Agent";
  }
  return "Shell";
}

function extractModelFromArgv(argv) {
  if (!Array.isArray(argv)) return "";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] ?? "").trim();
    if (arg.startsWith("--model=")) {
      const val = arg.slice("--model=".length).trim();
      if (val) return val;
    } else if (arg === "--model" || arg === "-m") {
      const next = String(argv[i + 1] ?? "").trim();
      if (next && !next.startsWith("-")) return next;
    }
  }
  return "";
}

export function formatShortModel(modelRaw) {
  const raw = String(modelRaw ?? "").trim();
  if (!raw) return "";
  const cleaned = raw.includes("/") ? raw.slice(raw.lastIndexOf("/") + 1).trim() : raw;
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();

  const claudeMatch = lower.match(/^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:$|[-_@:])/);
  if (claudeMatch) {
    const tier = claudeMatch[1][0].toUpperCase() + claudeMatch[1].slice(1);
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    return `${tier} ${ver}`;
  }

  const gptMatch = lower.match(/^gpt-(\d+(?:\.\d+)?)(?:-codex)?(?:$|[-_@:])/);
  if (gptMatch) {
    return `GPT-${gptMatch[1]}`;
  }

  const geminiMatch = lower.match(/^gemini-(\d+(?:\.\d+)?)-(pro|flash|ultra|lite)(?:$|[-_@:])/);
  if (geminiMatch) {
    const tier = geminiMatch[2][0].toUpperCase() + geminiMatch[2].slice(1);
    return `${geminiMatch[1]} ${tier}`;
  }

  const kimiMatch = lower.match(/^kimi-(k\d+(?:\.\d+)?)(?:$|[-_@:])/);
  if (kimiMatch) {
    return kimiMatch[1].toUpperCase();
  }

  return cleaned.length > 18 ? cleaned.slice(0, 18) : cleaned;
}

export function detectModelLabel(raw, agent, term, pane) {
  const badge = detectBadge(raw, agent, term, pane);
  const rawModel = [
    raw?.model,
    agent?.model,
    agent?.report?.model,
    term?.report?.model,
    extractModelFromArgv(term?.argv),
    extractModelFromArgv(raw?.argv),
  ].find((v) => typeof v === "string" && v.trim());
  const shortModel = formatShortModel(rawModel);
  if (shortModel) {
    if (badge !== "Shell" && !shortModel.toLowerCase().includes(badge.toLowerCase())) {
      return `${badge} · ${shortModel}`;
    }
    return shortModel;
  }
  return badge;
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const min = Math.floor(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

function matchSpaceByCwd(cwd, spaceList) {
  const target = normPath(cwd);
  if (!target) return null;
  let best = null;
  let bestLen = 0;
  for (const space of spaceList) {
    const folder = normPath(space?.folder);
    if (!folder) continue;
    if (target === folder || target.startsWith(`${folder}/`)) {
      if (folder.length > bestLen) {
        best = space;
        bestLen = folder.length;
      }
    }
  }
  return best;
}

export function buildSpaceSessionTree(
  spaceList,
  agentList,
  termList,
  paneList,
  scanSessions,
  places = {},
  options = {},
) {
  const sList = Array.isArray(spaceList) ? spaceList : [];
  const aList = Array.isArray(agentList) ? agentList : [];
  const tList = Array.isArray(termList) ? termList : [];
  const pList = Array.isArray(paneList) ? paneList : [];
  const scList = foldHandoffs(Array.isArray(scanSessions) ? scanSessions : []);
  const placeMap = places && typeof places === "object" ? places : {};
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const focusedTerm = options.focusedTerminal ?? null;
  const aliases = options.aliases ? normalizeAliases(options.aliases) : readAliases();
  const pinnedList = Array.isArray(options.pinned) ? normalizePinnedList(options.pinned) : readPinnedSessions();

  const groups = sList.map((space) => {
    const rawName = spaceDisplayName(space);
    const customName = resolveSpaceAlias(space, aliases);
    return {
      id: space.id,
      name: customName || rawName,
      rawName,
      custom: Boolean(customName),
      active: Boolean(space.active),
      other: false,
      space,
      sessions: [],
      alertCount: 0,
      workingCount: 0,
      doneCount: 0,
    };
  });
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const otherGroup = {
    id: "__other__",
    name: "Other Sessions",
    active: false,
    other: true,
    space: null,
    sessions: [],
    alertCount: 0,
    workingCount: 0,
    doneCount: 0,
  };

  const tabInfo = new Map();
  const tabOrderById = new Map();
  for (const space of sList) {
    let tabIdx = 0;
    for (const tab of space.tabs ?? []) {
      tabInfo.set(tab.id, { space, tab });
      if (!tabOrderById.has(tab.id)) tabOrderById.set(tab.id, tabIdx);
      tabIdx += 1;
    }
  }

  const termByAddr = new Map(tList.filter((t) => t?.address).map((t) => [t.address, t]));
  const liveTerms = tList.filter((t) => t?.state === "live" && !String(t.address ?? "").includes("/"));
  const agentByAddr = new Map(aList.filter((a) => a?.address).map((a) => [a.address, a]));
  const paneById = new Map(pList.filter((p) => p?.pane).map((p) => [p.pane, p]));
  const paneOrderById = new Map();
  const paneOrderByTerm = new Map();
  const paneByTerm = new Map();
  const termLocation = new Map();

  for (let i = 0; i < pList.length; i += 1) {
    const pane = pList[i];
    if (pane?.pane && !paneOrderById.has(pane.pane)) paneOrderById.set(pane.pane, i);
    if (!pane?.terminal) continue;
    if (!paneOrderByTerm.has(pane.terminal)) paneOrderByTerm.set(pane.terminal, i);
    if (!paneByTerm.has(pane.terminal)) paneByTerm.set(pane.terminal, pane);
    const info = tabInfo.get(pane.tab);
    if (info && !termLocation.has(pane.terminal)) {
      termLocation.set(pane.terminal, { space: info.space, tab: info.tab, pane });
    }
  }
  for (const agent of aList) {
    if (!agent?.address || termLocation.has(agent.address)) continue;
    const grp = groupById.get(agent.space);
    if (grp) {
      const tab = (grp.space.tabs ?? []).find((t) => t.id === agent.tab) ?? null;
      const pane = agent.pane ? paneById.get(agent.pane) ?? null : null;
      termLocation.set(agent.address, { space: grp.space, tab, pane });
    }
  }

  const claimedTerms = new Set();
  const coveredTabs = new Set();
  const pushSession = (targetSpaceId, session) => {
    const grp = (targetSpaceId && groupById.get(targetSpaceId)) || otherGroup;
    grp.sessions.push(session);
    if (session.jumpTarget?.tabId) coveredTabs.add(session.jumpTarget.tabId);
  };

  // 1. 扫描会话（五路 Agent：Claude / Codex / Gemini / Kimi 等）
  for (const raw of scList) {
    let term = liveTerms.find((t) => Number(t.foreground?.pid) === Number(raw.pid)) ?? null;
    let pane = null;
    if (!term && raw.where?.paneId && paneById.has(raw.where.paneId)) {
      pane = paneById.get(raw.where.paneId);
      if (pane?.terminal) term = termByAddr.get(pane.terminal) ?? null;
    }
    if (!term && raw.where?.terminalId) {
      const cand = termByAddr.get(raw.where.terminalId);
      if (cand) {
        const normCwd = normPath(raw.cwd);
        const here = [cand.foreground?.cwd, cand.cwd].filter(Boolean).map(normPath);
        if (!normCwd || !here.length || here.includes(normCwd)) term = cand;
      }
    }

    const addr = term?.address ?? null;
    if (addr) {
      claimedTerms.add(addr);
      if (!pane) pane = paneByTerm.get(addr) ?? null;
    }
    const loc = addr ? termLocation.get(addr) : null;
    const agent = addr ? agentByAddr.get(addr) : null;
    let space = loc?.space ?? matchSpaceByCwd(raw.cwd, sList);
    if (!space && raw.location) {
      const locName = String(raw.location).toLowerCase();
      space = sList.find((s) => String(s.name ?? "").toLowerCase().includes(locName)) ?? null;
    }
    const tab = loc?.tab ?? (pane?.tab ? tabInfo.get(pane.tab)?.tab ?? null : null);

    const deadhd = raw.deadhd ?? null;
    const hasChecklist = Boolean(deadhd && !deadhd.off && deadhd.counts && (deadhd.total ?? 0) > 0);
    const counts = hasChecklist ? deadhd.counts : null;
    const bgTotal = raw.background?.total ?? 0;

    let state;
    if (raw.status === "waiting" || raw.status === "blocked" || raw.status === "needs") {
      state = "needs";
    } else if (raw.status === "approve" || raw.status === "approval") {
      state = "approve";
    } else if (raw.status === "busy" || raw.status === "working") {
      state = bgTotal <= 0 && raw.lastMeaningfulAt && now - raw.lastMeaningfulAt > STALL_MS ? "needs" : "working";
    } else if (raw.status === "shell") {
      state = (counts?.blocked ?? 0) > 0 ? "needs" : "shell";
    } else if (raw.status === "idle" || raw.status === "done") {
      state = agent?.status === "idle" ? "idle" : "done";
    } else {
      state = "working";
    }

    if (raw.agent && raw.agent !== "claude" && agent) {
      if (agent.status === "blocked" || agent.status === "needs") state = "needs";
      else if (agent.status === "approve" || agent.status === "approval") state = "approve";
    }

    const key = addr || raw.sessionId || tab?.id || `${raw.agent ?? "s"}-${raw.pid ?? Math.random()}`;
    const aliasKeys = uniqueKeys([addr, raw.sessionId]);
    if (!aliasKeys.length && tab?.id) aliasKeys.push(String(tab.id));
    const face = faceIndex(key);
    const placeTopic = addr ? placeMap[addr]?.topic : null;
    const rawTitle = cleanSnippet(
      formatTaskFirstTitle(
        explicitTabName(tab, agent)
          || placeTopic
          || raw.customTitle
          || (hasChecklist ? deadhd.title : "")
          || raw.identity?.firstPrompt
          || cleanLiveTitle(agent?.title, agent?.program?.name)
          || pane?.name
          || raw.agentName
          || raw.name
          || term?.program?.name
          || "Session",
        agent?.program?.name || pane?.program?.name || term?.program?.name || "",
      ),
      40,
    ) || "Session";
    const customTitle = resolveSessionAlias(aliasKeys, aliases);
    const title = customTitle || rawTitle;
    const since = raw.statusUpdatedAt ?? raw.lastMeaningfulAt ?? raw.startedAt ?? agent?.since ?? null;
    const updatedAt = Math.max(raw.statusUpdatedAt ?? 0, raw.lastMeaningfulAt ?? 0, agent?.since ?? 0) || 0;
    const isActive = Boolean(
      focusedTerm ? addr && addr === focusedTerm : (space?.active && tab?.active && pane?.focused),
    );

    pushSession(space?.id ?? null, {
      key,
      aliasKeys,
      face,
      avatar: `mods/studio-bar/faces-3d-v2/${face}.png`,
      state,
      stateWord: SESSION_STATE_WORD[state] ?? "Session",
      title,
      rawTitle,
      custom: Boolean(customTitle),
      badge: detectBadge(raw, agent, term, pane),
      modelLabel: detectModelLabel(raw, agent, term, pane),
      elapsed: since ? formatElapsed(now - since) : "",
      startedAt: Number.isFinite(raw.startedAt) ? raw.startedAt : Number.MAX_SAFE_INTEGER,
      updatedAt,
      active: isActive,
      pinned: isSessionPinned(aliasKeys, pinnedList, agent),
      jumpTarget: {
        spaceId: space?.id ?? null,
        tabId: tab?.id ?? pane?.tab ?? null,
        paneId: pane?.pane ?? agent?.pane ?? null,
        terminalAddress: addr,
      },
    });
  }

  // 2. Herdr 上报但未被扫描会话认领的 Agent
  for (const agent of aList) {
    if (!agent?.address || claimedTerms.has(agent.address)) continue;
    claimedTerms.add(agent.address);
    const term = termByAddr.get(agent.address) ?? null;
    const pane = paneByTerm.get(agent.address) ?? (agent.pane ? paneById.get(agent.pane) ?? null : null);
    const loc = termLocation.get(agent.address);
    const space = loc?.space ?? groupById.get(agent.space)?.space ?? null;
    const tab = loc?.tab ?? (pane?.tab ? tabInfo.get(pane.tab)?.tab ?? null : null);

    let state = "idle";
    if (agent.status === "blocked" || agent.status === "needs") state = "needs";
    else if (agent.status === "approve" || agent.status === "approval") state = "approve";
    else if (agent.status === "working" || agent.status === "busy") state = "working";
    else if (agent.status === "done") state = "done";

    const key = agent.address;
    const aliasKeys = uniqueKeys([key]);
    const face = faceIndex(key);
    const rawTitle = cleanSnippet(
      formatTaskFirstTitle(
        explicitTabName(tab, agent)
          || placeMap[key]?.topic
          || cleanLiveTitle(agent.title, agent.program?.name)
          || pane?.name
          || agent.pane_name
          || agent.program?.name
          || "Agent",
        agent.program?.name || pane?.program?.name || term?.program?.name || "",
      ),
      40,
    ) || "Agent";
    const customTitle = resolveSessionAlias(aliasKeys, aliases);
    const title = customTitle || rawTitle;
    const since = agent.since ?? null;
    const isActive = Boolean(
      focusedTerm ? key === focusedTerm : (agent.focused || (space?.active && tab?.active && pane?.focused)),
    );

    pushSession(space?.id ?? null, {
      key,
      aliasKeys,
      face,
      avatar: `mods/studio-bar/faces-3d-v2/${face}.png`,
      state,
      stateWord: SESSION_STATE_WORD[state] ?? "Agent",
      title,
      rawTitle,
      custom: Boolean(customTitle),
      badge: detectBadge(null, agent, term, pane),
      modelLabel: detectModelLabel(null, agent, term, pane),
      elapsed: since ? formatElapsed(now - since) : "",
      updatedAt: since ?? 0,
      active: isActive,
      pinned: isSessionPinned(aliasKeys, pinnedList, agent),
      jumpTarget: {
        spaceId: space?.id ?? null,
        tabId: tab?.id ?? agent.tab ?? null,
        paneId: pane?.pane ?? agent.pane ?? null,
        terminalAddress: key,
      },
    });
  }

  // 3. 普通终端与无会话占位 Tab（确保每个 Space 下一个都不漏）
  for (const space of sList) {
    for (const tab of space.tabs ?? []) {
      const tabPanes = pList.filter((p) => p.tab === tab.id);
      let addedForTab = coveredTabs.has(tab.id);
      for (const pane of tabPanes) {
        if (!pane?.terminal || claimedTerms.has(pane.terminal)) continue;
        claimedTerms.add(pane.terminal);
        addedForTab = true;
        const term = termByAddr.get(pane.terminal) ?? null;
        const key = pane.terminal;
        const aliasKeys = uniqueKeys([key]);
        const face = faceIndex(key);
        const liveTitle = cleanLiveTitle(pane.title || term?.title, pane.program?.name || term?.program?.name);
        const rawTitle = cleanSnippet(
          formatTaskFirstTitle(
            explicitTabName(tab, null)
              || placeMap[key]?.topic
              || pane.name
              || liveTitle
              || pane.program?.name
              || term?.program?.name
              || "Shell",
            pane.program?.name || term?.program?.name || "",
          ),
          40,
        ) || "Shell";
        const customTitle = resolveSessionAlias(aliasKeys, aliases);
        const title = customTitle || rawTitle;
        const isActive = Boolean(
          focusedTerm ? key === focusedTerm : (space.active && tab.active && pane.focused),
        );
        pushSession(space.id, {
          key,
          aliasKeys,
          face,
          avatar: `mods/studio-bar/faces-3d-v2/${face}.png`,
          state: "shell",
          stateWord: "Shell",
          title,
          rawTitle,
          custom: Boolean(customTitle),
          badge: detectBadge(null, null, term, pane),
          modelLabel: detectModelLabel(null, null, term, pane),
          elapsed: "",
          updatedAt: 0,
          active: isActive,
          pinned: isSessionPinned(aliasKeys, pinnedList, null),
          jumpTarget: {
            spaceId: space.id,
            tabId: tab.id,
            paneId: pane.pane,
            terminalAddress: key,
          },
        });
      }
      if (!addedForTab) {
        const key = tab.id;
        const aliasKeys = uniqueKeys([key]);
        const face = faceIndex(key);
        const rawTitle = cleanSnippet(
          formatTaskFirstTitle(tabDisplayName(tab, pList, space) || "Shell"),
          40,
        ) || "Shell";
        const customTitle = resolveSessionAlias(aliasKeys, aliases);
        const title = customTitle || rawTitle;
        pushSession(space.id, {
          key,
          aliasKeys,
          face,
          avatar: `mods/studio-bar/faces-3d-v2/${face}.png`,
          state: "shell",
          stateWord: "Shell",
          title,
          rawTitle,
          custom: Boolean(customTitle),
          badge: "Shell",
          modelLabel: "Shell",
          elapsed: "",
          updatedAt: 0,
          active: Boolean(space.active && tab.active && !focusedTerm),
          pinned: isSessionPinned(aliasKeys, pinnedList, null),
          jumpTarget: {
            spaceId: space.id,
            tabId: tab.id,
            paneId: null,
            terminalAddress: null,
          },
        });
      }
    }
  }

  const finalGroups = otherGroup.sessions.length > 0 ? [...groups, otherGroup] : groups;
  const tabOrderOf = (s) => {
    const tid = s.jumpTarget?.tabId;
    return tid && tabOrderById.has(tid) ? tabOrderById.get(tid) : Number.MAX_SAFE_INTEGER;
  };
  const paneOrderOf = (s) => {
    const pid = s.jumpTarget?.paneId;
    if (pid && paneOrderById.has(pid)) return paneOrderById.get(pid);
    const addr = s.jumpTarget?.terminalAddress;
    if (addr && paneOrderByTerm.has(addr)) return paneOrderByTerm.get(addr);
    return Number.MAX_SAFE_INTEGER;
  };
  const startedAtOf = (s) => (Number.isFinite(s.startedAt) ? s.startedAt : Number.MAX_SAFE_INTEGER);

  for (const grp of finalGroups) {
    grp.sessions.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      const ta = tabOrderOf(a);
      const tb = tabOrderOf(b);
      if (ta !== tb) return ta - tb;
      if (ta !== Number.MAX_SAFE_INTEGER) {
        const pa = paneOrderOf(a);
        const pb = paneOrderOf(b);
        if (pa !== pb) return pa - pb;
        return String(a.key).localeCompare(String(b.key));
      }
      const sa = startedAtOf(a);
      const sb = startedAtOf(b);
      if (sa !== sb) return sa - sb;
      return String(a.key).localeCompare(String(b.key));
    });
    grp.alertCount = grp.sessions.filter((s) => s.state === "needs" || s.state === "approve").length;
    grp.workingCount = grp.sessions.filter((s) => s.state === "working").length;
    grp.doneCount = grp.sessions.filter((s) => s.state === "done").length;
  }

  // 失焦兜底：焦点离开终端（例如点击右侧 3D 办公室）且无任何 pane.focused 时，
  // 保持当前活跃 Space & Tab 的主会话高亮。
  const hasAnyActive = finalGroups.some((grp) => grp.sessions.some((s) => s.active));
  if (!hasAnyActive) {
    const activeGroup = finalGroups.find((grp) => grp.active && grp.space);
    if (activeGroup) {
      const activeTab = (activeGroup.space.tabs ?? []).find((tb) => tb.active);
      if (activeTab) {
        const lead = activeGroup.sessions.find((s) => s.jumpTarget?.tabId === activeTab.id);
        if (lead) lead.active = true;
      }
    }
  }

  return finalGroups;
}

function jumpToSession(target, closeAfter) {
  if (!target) return;
  if (target.paneId) {
    run("pane.focus", { pane: target.paneId });
  } else {
    if (target.spaceId) run("space.select", { id: target.spaceId });
    if (target.tabId) run("tab.select", { id: target.tabId });
    if (target.terminalAddress) run("pane.focus", { terminal: target.terminalAddress });
  }
  if (closeAfter) closeAfter();
}

function saveSpacesRail(open) {
  const next = Boolean(open);
  setShared(SPACES_RAIL_KEY, next);
  try {
    localStorage.setItem(SPACES_RAIL_KEY, next ? "true" : "false");
  } catch {}
  return next;
}

function spaceMetaOf(space, paneList, termState) {
  const tabs = Array.isArray(space?.tabs) ? space.tabs : [];
  const tabIds = new Set(tabs.map((tab) => tab.id));
  let hasNeeds = false;
  let hasWorking = false;
  let hasDone = false;
  for (const pane of paneList) {
    if (!pane.terminal || !tabIds.has(pane.tab)) continue;
    const st = termState.get(pane.terminal);
    if (st === "needs") hasNeeds = true;
    else if (st === "working") hasWorking = true;
    else if (st === "done") hasDone = true;
  }
  const alert = space?.status === "blocked" || hasNeeds;
  const working = !alert && (space?.status === "working" || hasWorking);
  const done = !alert && !working && (space?.status === "done" || hasDone);
  return { alert, working, done, tabCount: tabs.length };
}

function readSharedScanSessions() {
  const snap = shared(SCAN_SHARED_KEY);
  return Array.isArray(snap?.sessions) ? snap.sessions : [];
}

function zoomOf(s = settings()) {
  const z = Number(s?.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function readViewport() {
  try {
    return globalThis.window?.viewport_size?.() ?? null;
  } catch {
    return null;
  }
}

export function nextSettings(person, command, shown = TERM_FONT) {
  const next = { ...(person && typeof person === "object" ? person : {}) };
  if (command === "font_reset") {
    delete next.font_size;
    next.zoom = 1;
    return next;
  }
  const delta = command === "font_in" ? 1 : command === "font_out" ? -1 : 0;
  if (!delta) return null;
  const current = Number(next.font_size ?? shown) || TERM_FONT;
  next.font_size = Math.max(TERM_FONT_MIN, Math.min(TERM_FONT_MAX, Math.round(current) + delta));
  return next;
}

export function visitHistory(history, terminal) {
  if (!terminal || history.list[history.at] === terminal) return history;
  let list = [...history.list.slice(0, history.at + 1), terminal];
  if (list.length > HISTORY_MAX) list = list.slice(list.length - HISTORY_MAX);
  return { list, at: list.length - 1 };
}

export function stepHistory(history, delta, alive) {
  const { list, at } = history;
  for (let i = at + delta; i >= 0 && i < list.length; i += delta) {
    const candidate = list[i];
    if (alive.has(candidate) && candidate !== list[at]) {
      return { history: { list, at: i }, target: candidate };
    }
  }
  return { history, target: null };
}

export function foldHandoffs(sessions) {
  const list = Array.isArray(sessions) ? sessions : [];
  const jobs = new Map(list.filter((raw) => raw?.kind === "bg" && raw.jobId).map((raw) => [raw.jobId, raw]));
  const heirs = new Map();
  for (const old of list) {
    const bg = old?.kind !== "bg" && old?.parkedJobId ? jobs.get(old.parkedJobId) : null;
    if (bg && !heirs.has(bg)) heirs.set(bg, old);
  }
  if (!heirs.size) return list;
  const replaced = new Set(heirs.values());
  return list.filter((raw) => !replaced.has(raw)).map((raw) => {
    const old = heirs.get(raw);
    return old ? { ...raw, where: old.where ?? raw.where, deadhd: raw.deadhd ?? old.deadhd } : raw;
  });
}

function terminalOf(raw, live) {
  const byPid = live.find((t) => Number(t.foreground?.pid) === Number(raw.pid));
  if (byPid) return byPid;
  const id = raw.where?.terminalId;
  const t = id ? live.find((cand) => cand.address === id) : null;
  if (!t || !raw.cwd) return null;
  const norm = (p) => String(p ?? "").replace(/\/+$/, "");
  const here = [t.foreground?.cwd, t.cwd].filter(Boolean).map(norm);
  return here.includes(norm(raw.cwd)) ? t : null;
}

export function parseScan(output) {
  const sessions = [];
  let meta = null;
  for (const line of String(output ?? "").split("\n")) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (obj?.t === "s") sessions.push(obj);
    else if (obj?.t === "meta") meta = obj;
  }
  return { sessions, meta };
}

export function summarizeStatus(scanSessions, agentList, termList, now = Date.now()) {
  const live = (Array.isArray(termList) ? termList : [])
    .filter((t) => t?.state === "live" && !String(t.address ?? "").includes("/"));
  const list = Array.isArray(agentList) ? agentList : [];
  const agentByAddr = new Map(list.map((a) => [a.address, a]));
  const claimed = new Set();
  const termState = new Map();
  let needs = 0;
  let working = 0;
  let done = 0;

  for (const raw of foldHandoffs(scanSessions)) {
    const term = terminalOf(raw, live);
    if (term) claimed.add(term.address);

    const deadhd = raw.deadhd ?? null;
    const hasChecklist = Boolean(deadhd && !deadhd.off && deadhd.counts && (deadhd.total ?? 0) > 0);
    const counts = hasChecklist ? deadhd.counts : null;
    const bgTotal = raw.background?.total ?? 0;

    let bucket;
    if (raw.status === "waiting" || raw.status === "blocked" || raw.status === "needs" || raw.status === "approve") {
      bucket = "needs";
    } else if (raw.status === "busy" || raw.status === "working") {
      bucket = bgTotal <= 0 && raw.lastMeaningfulAt && now - raw.lastMeaningfulAt > STALL_MS ? "needs" : "working";
    } else if (raw.status === "shell") {
      bucket = (counts?.blocked ?? 0) > 0 ? "needs" : "working";
    } else if (raw.status === "idle" || raw.status === "done") {
      bucket = "done";
    } else {
      bucket = "working";
    }

    if (raw.agent && raw.agent !== "claude" && term) {
      const spoke = agentByAddr.get(term.address);
      if (spoke?.status === "blocked" || spoke?.status === "needs" || spoke?.status === "approve") {
        bucket = "needs";
      }
    }

    if (bucket === "needs") needs += 1;
    else if (bucket === "done") done += 1;
    else working += 1;

    if (term) {
      const prev = termState.get(term.address);
      const rank = { needs: 3, working: 2, done: 1 };
      if (!prev || (rank[bucket] ?? 0) > (rank[prev] ?? 0)) termState.set(term.address, bucket);
    }
  }

  for (const a of list) {
    if (claimed.has(a.address) || a.app === "claude-code") continue;
    const st = a.status;
    let bucket;
    if (st === "blocked" || st === "needs" || st === "approve" || st === "approval") {
      needs += 1;
      bucket = "needs";
    } else if (st === "working" || st === "busy") {
      working += 1;
      bucket = "working";
    } else {
      done += 1;
      bucket = "done";
    }
    const prev = termState.get(a.address);
    const rank = { needs: 3, working: 2, done: 1 };
    if (!prev || (rank[bucket] ?? 0) > (rank[prev] ?? 0)) termState.set(a.address, bucket);
  }

  return { needs, working, done, total: needs + working + done, termState };
}

export function normalizeCommand(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  return text.replace(/^(studio-cn|studio-bar)\./, "");
}

export function readScanReqToken(val) {
  if (val == null) return null;
  if (typeof val === "number" || typeof val === "string") {
    const s = String(val).trim();
    return s || null;
  }
  if (typeof val === "object") {
    if (val.token != null && String(val.token).trim()) return String(val.token).trim();
    if (val.seq != null && String(val.seq).trim()) return String(val.seq).trim();
  }
  return null;
}

function liveWindow(w, now = Date.now()) {
  if (!w) return null;
  if (w.reset && w.reset * 1000 <= now) return { used: 0, reset: null };
  return w;
}

export function windowRemainingPct(w, now = Date.now()) {
  const live = liveWindow(w, now);
  if (!live || !Number.isFinite(live.used)) return null;
  return Math.max(0, Math.min(100, Math.round(100 - live.used)));
}

function resetLabel(at, now = Date.now()) {
  if (!at) return "";
  const d = new Date(at * 1000);
  if (d.getTime() - now < 86400000) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return WEEKDAYS[d.getDay()];
}

export function parsePorcelain(text) {
  const out = {
    current: "default",
    globalDefault: "default",
    accounts: [],
    models: [],
    labels: {},
    codex: { active: "default", accounts: [] },
  };
  const byName = {};
  const codexByName = {};
  const win = (u, at) => (/^\d+(\.\d+)?$/.test(u ?? "")
    ? { used: Number(u), reset: /^\d+$/.test(at ?? "") ? Number(at) : null }
    : null);
  const cleanEmail = (raw) => {
    const val = String(raw ?? "").trim();
    return val === "not signed in" || val === "未登录" ? "" : val;
  };
  const ensureCodex = (name) => {
    if (name !== "default" && !ACCOUNT_NAME_RE.test(name ?? "")) return null;
    if (!codexByName[name]) {
      codexByName[name] = { name, email: "", usage: null, plan: null, label: null };
      out.codex.accounts.push(codexByName[name]);
    }
    return codexByName[name];
  };
  ensureCodex("default");

  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const f = line.split("\t");
    const kind = f[0];
    const name = f[1];
    if (kind === "C" && name) out.current = name;
    else if (kind === "D" && ACCOUNT_NAME_RE.test(name ?? "")) out.globalDefault = name;
    else if (kind === "A" && ACCOUNT_NAME_RE.test(name ?? "")) {
      if (!byName[name]) {
        byName[name] = { name, email: cleanEmail(f[2]), usage: null, label: null, plan: null };
        out.accounts.push(byName[name]);
      }
    } else if (kind === "M" && ACCOUNT_NAME_RE.test(name ?? "")) {
      if (!byName[name]) {
        byName[name] = {
          name,
          kind: "model",
          command: String(f[2] ?? "").trim(),
          resumable: f[3] === "1",
          email: "",
          usage: null,
          label: null,
          plan: null,
        };
        out.models.push(byName[name]);
      }
    } else if (kind === "E" && byName[name]?.kind === "model") {
      byName[name].email = cleanEmail(f[2]);
    } else if (kind === "L" && name && String(f[2] ?? "").trim()) {
      out.labels[name] = String(f[2]).trim();
    } else if (kind === "U" && byName[name]) {
      byName[name].usage = { five: win(f[2], f[3]), seven: win(f[4], f[5]), fable: win(f[6], f[7]) };
    } else if (kind === "P" && byName[name]) {
      byName[name].plan = String(f[2] ?? "").trim() || null;
    } else if (kind === "Y" && (name === "default" || ACCOUNT_NAME_RE.test(name ?? ""))) {
      out.codex.active = name;
    } else if (kind === "X") {
      const c = ensureCodex(name);
      if (c) c.email = cleanEmail(f[2]);
    } else if (kind === "V") {
      const c = ensureCodex(name);
      if (c) c.usage = { five: win(f[2], f[3]), seven: win(f[4], f[5]), fable: null };
    } else if (kind === "Q") {
      const c = ensureCodex(name);
      if (c) c.plan = String(f[2] ?? "").trim() || null;
    }
  }

  for (const a of out.accounts) a.label = out.labels[a.name] ?? null;
  for (const m of out.models) m.label = out.labels[m.name] ?? null;
  for (const c of out.codex.accounts) c.label = out.labels[`codex:${c.name}`] ?? null;
  return out;
}

const accountLabel = (a) => a?.label || (a?.name === "default" ? "Default" : (a?.name || "Account"));
const isUltra = (a) => /ultra/i.test(String(a?.plan ?? ""));

function quotaColor(remaining, t) {
  if (remaining == null) return t.idle;
  if (remaining <= 10) return t.blocked;
  if (remaining <= 30) return t.warn;
  return t.done;
}

function spaceDisplayName(space) {
  const raw = String(space?.name ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  if (!raw || raw === "~") return raw || `Space ${space?.index ?? ""}`.trim();
  return raw;
}

function tabDisplayName(tab, paneList, space) {
  const lead = paneList.find((p) => p.tab === tab.id && p.program?.agent)
    ?? paneList.find((p) => p.tab === tab.id && p.focused)
    ?? paneList.find((p) => p.tab === tab.id);
  const live = String(lead?.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
  const telling = live && !/^[~/]/.test(live) && !live.includes("@") && live !== lead?.program?.name;
  const progName = lead?.program?.name ?? "";
  if (tab.named && !/^tb\d+$/.test(tab.name)) return formatTaskFirstTitle(tab.name, progName);
  if (telling) return formatTaskFirstTitle(live, progName);
  if (tab.named) return formatTaskFirstTitle(lead?.program?.name || `Tab ${tab.index ?? ""}`.trim(), progName);
  return formatTaskFirstTitle(spaceDisplayName(space) || `Tab ${tab.index ?? ""}`.trim(), progName);
}

function pipDefaultPlace(viewport, size, z) {
  const vw = Number(viewport?.width);
  const vh = Number(viewport?.height);
  if (!(vw > 0 && vh > 0)) return { x: 80, y: 60 };
  const minY = (TOPBAR_H + PIP_MARGIN) * z;
  const maxX = Math.max(PIP_MARGIN * z, vw - size.w * z - PIP_MARGIN * z);
  const maxY = Math.max(minY, vh - size.h * z - PIP_MARGIN * z);
  return { x: Math.round(maxX), y: Math.round(maxY) };
}

function readPipSize() {
  const raw = shared(PIP_SIZE_KEY);
  const w = Number(raw?.w);
  const h = Number(raw?.h);
  if (Number.isFinite(w) && w >= 240 && Number.isFinite(h) && h >= 132) {
    return { w: Math.round(w), h: Math.round(h) };
  }
  return { ...PIP_DEFAULT_SIZE };
}

function orientIcon(mode, color) {
  if (mode === "portrait") {
    return div().w(9).h(12).rounded(2).border(1.5).border_color(color).flex_none();
  }
  if (mode === "wide") {
    return div().w(14).h(8).rounded(2).border(1.5).border_color(color).flex_none();
  }
  if (mode === "landscape") {
    return div().w(12).h(9).rounded(2).border(1.5).border_color(color).flex_none();
  }
  return h_flex().w(12).h(10).flex_none().items_center().justify_center()
    .child(div().w(10).h(10).rounded(3).border(1.5).border_color(color).flex().items_center().justify_center()
      .child(div().size(3).rounded(1.5).bg(color)));
}

function dayNightIcon(mode, activeTone, color, surfaceBg, accentColor = color) {
  const box = div().relative().size(12).flex_none();
  if (activeTone === "dark") {
    // 纯 GPUI 双圆遮罩弯月，无外部图形依赖
    box
      .child(div().absolute().left(1.5).top(1.5).size(9).rounded_full().bg(color))
      .child(div().absolute().left(4.5).top(0.5).size(7).rounded_full().bg(surfaceBg));
  } else {
    // 纯 GPUI 太阳：中心 5×5 圆 + 四向短光芒
    box
      .child(div().absolute().left(3.5).top(3.5).size(5).rounded_full().bg(color))
      .child(div().absolute().left(5.3).top(0.4).w(1.4).h(2.2).rounded_full().bg(color))
      .child(div().absolute().left(5.3).top(9.4).w(1.4).h(2.2).rounded_full().bg(color))
      .child(div().absolute().left(0.4).top(5.3).w(2.2).h(1.4).rounded_full().bg(color))
      .child(div().absolute().left(9.4).top(5.3).w(2.2).h(1.4).rounded_full().bg(color));
  }
  return box.when(mode === "auto", (el) => el.child(
    div()
      .absolute()
      .right(-1)
      .bottom(-1)
      .size(3.5)
      .rounded_full()
      .bg(accentColor),
  ));
}

function settingsIcon(color) {
  const row = (dotLeft) => div().relative().w(12).h(3).flex().items_center()
    .child(div().w_full().h(1.5).rounded(1).bg(color).opacity(0.65))
    .child(div().absolute().left(dotLeft).top(0).size(3).rounded(1.5).bg(color));
  return v_flex().w(12).h(11).flex_none().justify_between().items_center()
    .child(row(2))
    .child(row(7))
    .child(row(4));
}

function plusIcon(color) {
  return div().relative().size(10).flex_none()
    .child(div().absolute().left(0).top(4).w(10).h(1.5).rounded(1).bg(color))
    .child(div().absolute().left(4).top(0).w(1.5).h(10).rounded(1).bg(color));
}

function sidebarIcon(color) {
  return div().relative().w(13).h(11).flex_none().rounded(2.5).border(1.5).border_color(color)
    .child(div().absolute().left(3.5).top(0).bottom(0).w(1.5).bg(color));
}

function refreshIcon(color) {
  return div().size(11).flex_none().rounded(5.5).border(1.5).border_color(color)
    .relative()
    .child(div().absolute().right(-1).top(-1).size(3).rounded(1.5).bg(color));
}

function pinIcon(color, size = 11) {
  const s = size / 11;
  return div().relative().size(size).flex_none()
    .child(div().absolute().left(2 * s).top(1.2 * s).w(7 * s).h(2 * s).rounded(1 * s).bg(color))
    .child(div().absolute().left(3.5 * s).top(3 * s).w(4 * s).h(3.2 * s).rounded(0.8 * s).bg(color))
    .child(div().absolute().left(1.6 * s).top(5.8 * s).w(7.8 * s).h(1.6 * s).rounded(0.8 * s).bg(color))
    .child(div().absolute().left(4.8 * s).top(7.2 * s).w(1.4 * s).h(3.2 * s).rounded(0.7 * s).bg(color));
}

function renameIcon(color) {
  return div().relative().size(12).flex_none()
    .child(div().absolute().left(1.2).top(1.8).w(8.5).h(6.8).rounded(1.5).border(1.2).border_color(color))
    .child(div().absolute().left(3).top(4.6).w(4.2).h(1.3).rounded(0.6).bg(color))
    .child(div().absolute().left(1.5).top(9.6).w(9).h(1.2).rounded(0.6).bg(color));
}

function trashIcon(color) {
  return div().relative().size(12).flex_none()
    .child(div().absolute().left(4).top(1.1).w(4).h(1.3).rounded(0.6).bg(color))
    .child(div().absolute().left(1.6).top(2.5).w(8.8).h(1.3).rounded(0.6).bg(color))
    .child(div().absolute().left(2.6).top(3.8).w(6.8).h(6.8).rounded_b(1.5).border(1.2).border_color(color))
    .child(div().absolute().left(4.8).top(5.6).w(1).h(3.2).rounded(0.5).bg(color))
    .child(div().absolute().left(6.2).top(5.6).w(1).h(3.2).rounded(0.5).bg(color));
}

function accountAvatar(label, bg, fg, size = 18) {
  const first = [...String(label ?? "?")][0]?.toUpperCase() ?? "?";
  return div().size(size).flex_none().rounded_full().bg(bg)
    .flex().items_center().justify_center()
    .text_size(size <= 18 ? 10 : 11).font_weight(700).text_color(fg)
    .child(first);
}

function stopDrag(_event, cx) {
  cx.stop_propagation();
}

export default class StudioBar extends View {
  init(_props, cx) {
    const p = props() ?? {};
    const role = p.role;
    this.role = role === "popup" || role === "spaces-popup" || role === "spaces-rail" || role === "session-menu"
      ? role
      : "bar";
    this.isCheck = Boolean(checking());
    this.seenSpaceNames = new Map();
    this.seenTabNames = new Map();

    if (this.role === "popup") {
      this.initPopup(p, cx);
      return;
    }
    if (this.role === "spaces-popup") {
      this.initSpacesPopup(cx);
      return;
    }
    if (this.role === "spaces-rail") {
      this.initSpacesRail();
      return;
    }
    if (this.role === "session-menu") {
      this.initSessionMenu(p, cx);
      return;
    }

    this.initBar(cx);
  }

  initSessionMenu(p, cx) {
    this.menuProps = p && typeof p === "object" ? p : {};
    this.menuActive = 0;
    this.menuHandle = cx.focus_handle();
    if (this.isCheck) return;
    this.menuHandle.focus();
  }

  initSpacesPopup(cx) {
    this.collapsedSpaces = new Set();
    this.hoverKey = null;
    this.renaming = null;
    this.lastRenameReqToken = null;
    this.spacesPopupHandle = cx.focus_handle();
    if (this.isCheck) return;
    this.spacesPopupHandle.focus();
  }

  initSpacesRail() {
    // 轻量只读视图：默认展开全部 Space 分组，绝不启动 scan.sh、账号轮询或 nextCommand()
    this.collapsedSpaces = new Set();
    this.hoverKey = null;
    this.renaming = null;
    this.lastRenameReqToken = null;
  }

  initBar(cx) {
    const initialDock = readDockMode();
    const initialLast = readDockLast();
    const initialOrient = readOrientMode();
    const initialSpacesRail = readSpacesRail();

    this.appliedDock = initialDock;
    this.appliedSpacesRail = initialSpacesRail;
    this.pipOverlayId = null;
    this.pipOpenedAt = 0;

    savePref(DOCK_KEY, initialDock);
    savePref(DOCK_LAST_KEY, initialDock === "hidden" ? initialLast : initialDock);
    savePref(ORIENT_KEY, initialOrient);
    saveSpacesRail(initialSpacesRail);
    writeDayNightMode(readDayNightMode());
    // 启动时把持久化自定义名称与置顶列表同步至 shared()，供相关视图实时读取
    persistAliases(readAliases());
    persistPinnedSessions(readPinnedSessions());
    setShared(PIP_FLAG_KEY, initialDock === "pip");

    const existingScan = shared(SCAN_SHARED_KEY);
    this.scanSessions = Array.isArray(existingScan?.sessions) ? existingScan.sessions : [];
    this.scanMeta = existingScan?.meta && typeof existingScan.meta === "object"
      ? existingScan.meta
      : { roots: 0, pages: [], unreadablePages: [] };
    this.scanErr = existingScan?.err ?? null;
    this.publishedScan = null;
    this.scanning = false;
    this.lastScanReq = readScanReqToken(shared(SCAN_REQ_KEY));
    this.lastAccountSignal = shared(ACCOUNT_UPDATED_KEY) ?? null;

    this.history = { list: [], at: -1 };
    this.navTarget = null;
    this.pulseOn = true;
    this.hasPulseTarget = false;

    this.accountState = {
      current: "default",
      globalDefault: "default",
      accounts: [],
      models: [],
      codex: { active: "default", accounts: [] },
      error: null,
      loaded: false,
    };
    this.readingAccounts = false;

    if (this.isCheck || checking()) return;

    this.applyDockLayout(initialDock);
    this.applySpacesRailLayout(initialSpacesRail);
    this.applyDayNight(readDayNightMode());

    cx.spawn(async (later) => {
      for (;;) {
        const cmd = await nextCommand();
        await this.handleCommand(cmd, later);
      }
    });

    cx.timer.every(POLL_MS, (later) => this.pollScan(later));
    cx.timer.every(TICK_MS, (later) => this.tick(later));
    cx.timer.every(ACCOUNT_POLL_MS, (later) => this.pollAccounts(later));
    cx.timer.every(DAYNIGHT_CHECK_MS, (later) => {
      if (appWindow()?.visible === false) return;
      if (readDayNightMode() === "auto") {
        this.applyDayNight("auto");
        later.notify();
      }
    });
    cx.timer.every(PULSE_MS, (later) => {
      if (!this.hasPulseTarget) return;
      this.pulseOn = !this.pulseOn;
      later.notify();
    });

    this.pollScan(cx, true);
    this.pollAccounts(cx);
  }

  initPopup(p, cx) {
    this.accountState = {
      current: p.current ?? "default",
      globalDefault: p.globalDefault ?? "default",
      accounts: Array.isArray(p.accounts) ? p.accounts : [],
      models: Array.isArray(p.models) ? p.models : [],
      codex: p.codex && typeof p.codex === "object" ? p.codex : { active: "default", accounts: [] },
      error: p.error ?? null,
      loaded: Array.isArray(p.accounts) && p.accounts.length > 0,
    };
    this.readingAccounts = false;
    this.switching = null;
    this.addingOpen = false;
    this.addingBusy = false;
    this.actionMsg = null;
    this.copied = false;
    this.addInput = null;
    this.popupHandle = cx.focus_handle();

    if (this.isCheck) return;
    this.popupHandle.focus();
    this.pollAccounts(cx, true);
  }

  releaseRenameInput() {
    const old = this.renaming;
    this.renaming = null;
    if (old) {
      old.closed = true;
      try {
        old.input?.release?.();
      } catch {}
    }
  }

  startRename(spec, cx) {
    this.releaseRenameInput();
    const input = InputState.new({
      value: spec.currentName ?? "",
      placeholder: spec.placeholder ?? "Enter name (empty to reset)",
    });
    const entry = { ...spec, input, closed: false };
    input.on("submit", (_e, later) => {
      if (this.renaming === entry && !entry.closed) this.commitRename(later);
    });
    input.on("blur", (_e, later) => {
      later.timer.after(120, (afterCx) => {
        if (this.renaming === entry && !entry.closed) this.cancelRename(afterCx);
      });
    });
    this.renaming = entry;
    input.focus();
    cx.timer.after(60, () => {
      if (this.renaming === entry && !entry.closed) input.focus();
    });
    cx.notify();
  }

  commitRename(cx) {
    const entry = this.renaming;
    if (!entry || entry.closed) return;
    entry.closed = true;
    const val = String(entry.input.value() ?? "").trim();
    if (entry.kind === "space") saveSpaceAlias(entry.id, val);
    else saveSessionAlias(entry.keys, val, entry.tabId ?? null);
    this.releaseRenameInput();
    if (this.role === "spaces-popup") this.spacesPopupHandle?.focus?.();
    cx?.notify?.();
  }

  reconcileNativeRenames(spaceList, paneList) {
    if (this.isCheck || !Array.isArray(spaceList)) return;
    if (!this.seenSpaceNames) this.seenSpaceNames = new Map();
    if (!this.seenTabNames) this.seenTabNames = new Map();

    const aliases = readAliases();
    const pList = Array.isArray(paneList) ? paneList : [];
    const scanList = this.role === "bar" && Array.isArray(this.scanSessions)
      ? this.scanSessions
      : readSharedScanSessions();
    const termList = terminals();
    let dirty = false;

    for (const space of spaceList) {
      if (!space?.id) continue;
      const curSpaceName = space.named ? String(space.name ?? "").trim() : "";
      if (this.seenSpaceNames.has(space.id)) {
        const prevSpaceName = this.seenSpaceNames.get(space.id);
        if (prevSpaceName !== curSpaceName) {
          const oldAlias = aliases.spaces[space.id];
          if (oldAlias && oldAlias !== curSpaceName) {
            delete aliases.spaces[space.id];
            dirty = true;
          }
        }
      }
      this.seenSpaceNames.set(space.id, curSpaceName);

      for (const tab of space.tabs ?? []) {
        if (!tab?.id) continue;
        const curTabName = tab.named ? String(tab.name ?? "").trim() : "";
        if (this.seenTabNames.has(tab.id)) {
          const prevTabName = this.seenTabNames.get(tab.id);
          if (prevTabName !== curTabName) {
            const tabPanes = pList.filter((p) => p.tab === tab.id && p.terminal);
            const staleKeys = [tab.id];
            if (tabPanes.length === 1 && tabPanes[0].terminal) {
              const solePane = tabPanes[0];
              const soleTerm = solePane.terminal;
              staleKeys.push(soleTerm);
              const termObj = termList.find((item) => item?.address === soleTerm);
              const fgPid = Number(termObj?.foreground?.pid);
              for (const raw of scanList) {
                if (!raw?.sessionId) continue;
                const matchPane = raw.where?.paneId && raw.where.paneId === solePane.pane;
                const matchTerm = raw.where?.terminalId && raw.where.terminalId === soleTerm;
                const matchPid = Number.isFinite(fgPid) && fgPid > 0 && Number(raw.pid) === fgPid;
                if (matchPane || matchTerm || matchPid) staleKeys.push(raw.sessionId);
              }
            }
            for (const key of uniqueKeys(staleKeys)) {
              const oldAlias = aliases.sessions[key];
              if (oldAlias && oldAlias !== curTabName) {
                delete aliases.sessions[key];
                dirty = true;
              }
            }
          }
        }
        this.seenTabNames.set(tab.id, curTabName);
      }
    }

    if (dirty) {
      persistAliases(aliases);
    }
  }

  cancelRename(cx) {
    const entry = this.renaming;
    if (!entry || entry.closed) return;
    entry.closed = true;
    this.releaseRenameInput();
    if (this.role === "spaces-popup") this.spacesPopupHandle?.focus?.();
    cx?.notify?.();
  }

  consumeRenameRequest(mode, cx) {
    if (this.isCheck) return;
    const req = shared(RENAME_REQ_KEY);
    if (!req || typeof req !== "object" || !req.token) return;
    if (req.token === this.lastRenameReqToken || req.targetMode !== mode || !req.spec) return;
    this.lastRenameReqToken = req.token;
    if (cx?.timer?.after) {
      cx.timer.after(0, (later) => {
        const latest = shared(RENAME_REQ_KEY);
        if (latest?.token === req.token) setShared(RENAME_REQ_KEY, null);
        this.startRename(req.spec, later);
      });
    }
  }

  openSessionMenu(group, session, allPanes, sourceMode) {
    if (this.isCheck) return;
    const targetTabId = session.jumpTarget?.tabId ?? null;
    const pList = Array.isArray(allPanes) ? allPanes : [];
    const tabTermCount = targetTabId
      ? pList.filter((p) => p?.tab === targetTabId && p?.terminal).length
      : 0;
    const syncTabId = targetTabId && tabTermCount <= 1 ? targetTabId : null;
    const closeAction = closeCommandForSession(session.jumpTarget, pList);
    openOverlay({
      mod: "studio-bar",
      kind: "popup",
      width: 176,
      height: 118,
      props: {
        role: "session-menu",
        sourceMode,
        groupId: group.id,
        sessionKey: session.key,
        aliasKeys: session.aliasKeys ?? [session.key],
        tabId: syncTabId,
        title: session.title,
        rawTitle: session.rawTitle,
        pinned: Boolean(session.pinned),
        terminalAddress: session.jumpTarget?.terminalAddress ?? null,
        closeAction,
      },
    });
  }

  renderSessionMenu() {
    const t = tokens();
    const p = this.menuProps ?? props() ?? {};
    const overlayId = props()?.overlay ?? p.overlay ?? null;
    const closeSelf = () => {
      if (overlayId) {
        try {
          closeOverlay(overlayId);
        } catch {}
      }
    };
    const sourceMode = p.sourceMode === "popup" ? "popup" : "rail";
    const groupId = p.groupId ?? "";
    const sessionKey = p.sessionKey ?? "";
    const aliasKeys = Array.isArray(p.aliasKeys) && p.aliasKeys.length ? p.aliasKeys : [sessionKey];
    const tabId = p.tabId ?? null;
    const title = p.title ?? "";
    const rawTitle = p.rawTitle ?? title;
    const isPinned = Boolean(p.pinned);
    const terminalAddress = p.terminalAddress ?? null;
    const closeAction = p.closeAction && typeof p.closeAction.command === "string"
      ? p.closeAction
      : null;

    const actions = [
      {
        id: "sb-smenu-rename",
        label: "Rename",
        danger: false,
        disabled: false,
        icon: (color) => renameIcon(color),
        run: () => {
          closeSelf();
          setShared(RENAME_REQ_KEY, {
            token: `${Date.now()}-${Math.random()}`,
            targetMode: sourceMode,
            spec: {
              kind: "session",
              id: `${groupId}:${sessionKey}`,
              keys: aliasKeys,
              tabId,
              currentName: title,
              rawName: rawTitle,
              placeholder: "Session name (empty to reset)",
            },
          });
        },
      },
      {
        id: "sb-smenu-pin",
        label: isPinned ? "Unpin" : "Pin to top",
        danger: false,
        disabled: false,
        icon: (color) => pinIcon(color, 11),
        run: () => {
          toggleSessionPin(aliasKeys, !isPinned, terminalAddress);
          closeSelf();
        },
      },
      {
        id: "sb-smenu-delete",
        label: "Delete",
        danger: true,
        disabled: !closeAction,
        icon: (color) => trashIcon(color),
        run: () => {
          if (!closeAction) return;
          closeSelf();
          if (!this.isCheck) run(closeAction.command, closeAction.args ?? {});
        },
      },
    ];

    const moveActive = (delta, cx) => {
      const n = actions.length;
      let idx = this.menuActive ?? 0;
      for (let i = 0; i < n; i += 1) {
        idx = (idx + delta + n) % n;
        if (!actions[idx].disabled) {
          this.menuActive = idx;
          cx?.notify?.();
          return;
        }
      }
    };

    const renderItem = (item, idx) => {
      const active = this.menuActive === idx && !item.disabled;
      const dangerBg = t.dark ? "#3B1D27" : "#FEF2F2";
      const fg = item.disabled
        ? t.dim
        : item.danger
          ? t.blocked
          : t.text;
      const iconCol = item.disabled
        ? t.dim
        : item.danger
          ? t.blocked
          : active
            ? t.accent
            : t.muted;

      return h_flex()
        .id(item.id)
        .w_full()
        .h(30)
        .px(9)
        .gap(8)
        .flex_none()
        .items_center()
        .rounded(7)
        .role("menu_item")
        .bg(active ? (item.danger ? dangerBg : t.hoverSoft) : CLEAR)
        .opacity(item.disabled ? 0.45 : 1)
        .when(!item.disabled, (el) => el
          .cursor_pointer()
          .hover((h) => h.bg(item.danger ? dangerBg : t.hoverSoft))
          .on_hover((hovered, cx) => {
            if (hovered && this.menuActive !== idx) {
              this.menuActive = idx;
              cx.notify();
            }
          })
          .on_click(() => item.run()))
        .child(item.icon(iconCol))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(12)
            .font_weight(500)
            .text_color(fg)
            .child(item.label),
        );
    };

    return v_flex()
      .id("studio-session-menu")
      .size_full()
      .p(5)
      .gap(2)
      .bg(t.raised)
      .border(1)
      .border_color(t.border)
      .rounded(10)
      .overflow_hidden()
      .role("menu")
      .track_focus(this.menuHandle)
      .tab_index(0)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          closeSelf();
        } else if (e.key === "down" || e.key === "ArrowDown") {
          cx.stop_propagation();
          moveActive(1, cx);
        } else if (e.key === "up" || e.key === "ArrowUp") {
          cx.stop_propagation();
          moveActive(-1, cx);
        } else if (e.key === "enter" || e.key === "Enter") {
          cx.stop_propagation();
          const cur = actions[this.menuActive ?? 0];
          if (cur && !cur.disabled) cur.run();
        }
      })
      .child(renderItem(actions[0], 0))
      .child(renderItem(actions[1], 1))
      .child(div().w_full().h(1).my(3).flex_none().bg(t.border))
      .child(renderItem(actions[2], 2));
  }

  close() {
    this.releaseRenameInput();
    try {
      this.addInput?.release?.();
    } catch {}
    this.addInput = null;
  }

  // ---- 四态停靠与 PiP 浮窗协调 ----

  closePipWindow() {
    setShared(PIP_FLAG_KEY, false);
    if (this.pipOverlayId) {
      const id = this.pipOverlayId;
      this.pipOverlayId = null;
      try {
        closeOverlay(id);
      } catch {}
    }
  }

  openPipWindow() {
    if (this.isCheck) return;
    const now = Date.now();
    if (this.pipOverlayId && now - this.pipOpenedAt < 1200) return;

    const z = zoomOf();
    const vp = readViewport();
    const size = readPipSize();
    let place = shared(PIP_PLACE_KEY);
    if (!place || !Number.isFinite(place.x) || !Number.isFinite(place.y)) {
      const def = pipDefaultPlace(vp, size, z);
      place = {
        x: def.x,
        y: def.y,
        gen: 0,
        vw: Number.isFinite(vp?.width) ? Math.round(vp.width) : null,
        vh: Number.isFinite(vp?.height) ? Math.round(vp.height) : null,
      };
      setShared(PIP_PLACE_KEY, place);
    }
    const gen = Number.isInteger(place.gen) && place.gen >= 0 ? place.gen : 0;
    this.pipOpenedAt = now;
    setShared(PIP_FLAG_KEY, true);
    try {
      this.pipOverlayId = openOverlay({
        mod: "studio-office",
        kind: "window",
        key: `studio-pip-${gen}`,
        frame: "none",
        at: { x: Math.round(place.x), y: Math.round(place.y) },
        props: { role: "pip", at: { x: Math.round(place.x), y: Math.round(place.y) } },
      });
    } catch {}
  }

  applyDockLayout(mode) {
    if (this.isCheck) return;
    if (mode === "right") {
      this.closePipWindow();
      run("layout.hide", { id: "office-bottom" });
      run("layout.show", { id: "office-right" });
    } else if (mode === "bottom") {
      this.closePipWindow();
      run("layout.hide", { id: "office-right" });
      run("layout.show", { id: "office-bottom" });
    } else if (mode === "pip") {
      run("layout.hide", { id: "office-right" });
      run("layout.hide", { id: "office-bottom" });
      this.openPipWindow();
    } else {
      this.closePipWindow();
      run("layout.hide", { id: "office-right" });
      run("layout.hide", { id: "office-bottom" });
    }
  }

  setDockMode(nextMode, cx) {
    const mode = DOCK_MODES.has(nextMode) ? nextMode : "right";
    const wasHidden = this.appliedDock === "hidden";
    this.appliedDock = mode;
    savePref(DOCK_KEY, mode);
    if (mode !== "hidden") savePref(DOCK_LAST_KEY, mode);
    this.applyDockLayout(mode);
    if (wasHidden && mode !== "hidden" && cx) this.pollScan(cx, true);
    cx?.notify?.();
  }

  cycleOrient(cx) {
    const cur = readOrientMode();
    const idx = ORIENT_CYCLE.indexOf(cur);
    const next = ORIENT_CYCLE[(idx + 1) % ORIENT_CYCLE.length];
    savePref(ORIENT_KEY, next);
    cx?.notify?.();
  }

  applyDayNight(mode = readDayNightMode()) {
    if (this.isCheck || checking()) return;
    const nextMode = DAYNIGHT_MODE_SET.has(mode) ? mode : "auto";
    const targetTone = resolveDayNightTone(nextMode, new Date());
    if (shared(DAYNIGHT_KEY) !== nextMode) setShared(DAYNIGHT_KEY, nextMode);
    if (shared(SCENE_TONE_KEY) !== targetTone) setShared(SCENE_TONE_KEY, targetTone);
  }

  setDayNightMode(mode, cx) {
    const saved = writeDayNightMode(mode);
    this.applyDayNight(saved);
    cx?.notify?.();
  }

  cycleDayNight(cx) {
    this.setDayNightMode(nextDayNightMode(readDayNightMode()), cx);
  }

  applySpacesRailLayout(open) {
    if (this.isCheck) return;
    run(open ? "layout.show" : "layout.hide", { id: "studio-spaces" });
  }

  setSpacesRail(open, cx) {
    const next = saveSpacesRail(open);
    this.appliedSpacesRail = next;
    this.applySpacesRailLayout(next);
    cx?.notify?.();
  }

  toggleSpacesRail(cx) {
    this.setSpacesRail(!readSpacesRail(), cx);
  }

  openSpacesPopup() {
    if (this.isCheck) return;
    openOverlay({
      mod: "studio-bar",
      kind: "popup",
      width: SPACES_POPUP_W,
      height: SPACES_POPUP_H,
      props: { role: "spaces-popup" },
    });
  }

  // ---- 全局快捷键与焦点历史 ----

  async handleCommand(raw, cx) {
    const cmd = normalizeCommand(raw);
    if (!cmd) return;
    if (cmd === "new_session") {
      this.openNewMenu();
      return;
    }
    if (cmd === "spaces_toggle") {
      this.toggleSpacesRail(cx);
      return;
    }
    if (cmd === "toggle") {
      const cur = readDockMode();
      this.setDockMode(cur === "hidden" ? readDockLast() : "hidden", cx);
      return;
    }
    if (cmd === "dock_next") {
      const cur = readDockMode();
      const next = cur === "hidden"
        ? readDockLast()
        : DOCK_CYCLE[(DOCK_CYCLE.indexOf(cur) + 1) % DOCK_CYCLE.length];
      this.setDockMode(next, cx);
      return;
    }
    if (cmd === "orient_next") {
      this.cycleOrient(cx);
      return;
    }
    if (cmd === "theme_next") {
      this.cycleDayNight(cx);
      return;
    }
    if (cmd === "theme_auto") {
      this.setDayNightMode("auto", cx);
      return;
    }
    if (cmd === "theme_light") {
      this.setDayNightMode("light", cx);
      return;
    }
    if (cmd === "theme_dark") {
      this.setDayNightMode("dark", cx);
      return;
    }
    if (cmd === "font_in" || cmd === "font_out" || cmd === "font_reset") {
      await this.changeTermFont(cmd);
      return;
    }
    if (cmd === "prev" || cmd === "back") {
      this.navigateHistory(-1);
      return;
    }
    if (cmd === "next" || cmd === "forward") {
      this.navigateHistory(1);
    }
  }

  async changeTermFont(command) {
    if (this.isCheck) return;
    const file = `${appHome()}/settings.json`;
    for (let i = 0; i < 3; i += 1) {
      try {
        const raw = await readTextFile(file);
        const person = raw ? JSON.parse(raw) : {};
        const next = nextSettings(person, command, Number(settings()?.font_size) || TERM_FONT);
        if (!next) return;
        await writeTextFile(file, `${JSON.stringify(next, null, 2)}\n`, raw);
        return;
      } catch {}
    }
  }

  trackVisit() {
    const term = focused()?.terminal ?? null;
    if (!term) return;
    if (this.navTarget) {
      if (term === this.navTarget.id || Date.now() > this.navTarget.until) {
        this.navTarget = null;
      } else {
        return;
      }
    }
    this.history = visitHistory(this.history, term);
  }

  navigateHistory(delta) {
    const alive = new Set(terminals().filter((t) => t?.state === "live").map((t) => t.address));
    const { history, target } = stepHistory(this.history, delta, alive);
    this.history = history;
    if (!target) return;
    this.navTarget = { id: target, until: Date.now() + 1000 };
    const pane = panes().find((p) => p.terminal === target);
    run("pane.focus", pane ? { pane: pane.pane } : { terminal: target });
  }

  // ---- 唯一 scan.sh 轮询与协调心跳 ----

  tick(cx) {
    this.trackVisit();

    const dock = readDockMode();
    if (dock !== this.appliedDock) {
      const wasHidden = this.appliedDock === "hidden";
      this.appliedDock = dock;
      if (dock !== "hidden") savePref(DOCK_LAST_KEY, dock);
      this.applyDockLayout(dock);
      if (wasHidden && dock !== "hidden") this.pollScan(cx, true);
      cx.notify();
    }

    const railOpen = readSpacesRail();
    if (railOpen !== this.appliedSpacesRail) {
      this.appliedSpacesRail = railOpen;
      this.applySpacesRailLayout(railOpen);
      cx.notify();
    }

    const req = readScanReqToken(shared(SCAN_REQ_KEY));
    if (req && req !== this.lastScanReq) {
      this.lastScanReq = req;
      this.pollScan(cx, true);
    }

    const acctSig = shared(ACCOUNT_UPDATED_KEY) ?? null;
    if (acctSig && acctSig !== this.lastAccountSignal) {
      this.lastAccountSignal = acctSig;
      this.pollAccounts(cx, true);
    }
  }

  pollScan(cx, force = false) {
    if (this.isCheck || this.scanning) return;
    if (!force && appWindow()?.visible === false) return;

    this.scanning = true;
    cx.spawn(async (later) => {
      let err = null;
      let sessions = this.scanSessions;
      let meta = this.scanMeta;
      try {
        const res = await exec("sh", [scanPath()]);
        if (res.code !== 0) {
          throw new Error(errorText(res, `Scan script exited with code ${res.code}`));
        }
        const parsed = parseScan(res.stdout ?? "");
        if (!parsed.meta) {
          throw new Error("Scan output is missing metadata");
        }
        sessions = parsed.sessions;
        meta = parsed.meta;
        if (meta.error) err = String(meta.error).replace(/\.$/, "");
      } catch (e) {
        err = String(e?.message ?? e ?? "Scan failed").replace(/\.$/, "");
      }

      this.scanning = false;
      this.scanSessions = sessions;
      this.scanMeta = meta;
      this.scanErr = err;

      const curNotice = shared(NOTICE_KEY);
      if (err) {
        setShared(NOTICE_KEY, { text: err, tone: "err", action: "Retry", source: "studio-bar" });
      } else if (curNotice && typeof curNotice === "object" && curNotice.source === "studio-bar") {
        setShared(NOTICE_KEY, null);
      }

      const payload = { sessions, items: sessions, meta, err };
      const serialized = JSON.stringify(payload);
      if (force || serialized !== this.publishedScan) {
        this.publishedScan = serialized;
        setShared(SCAN_SHARED_KEY, { ...payload, at: Date.now() });
      }
      later.notify();
    });
  }

  requestRescan(cx) {
    setShared(SCAN_REQ_KEY, { token: `${Date.now()}-${Math.random()}` });
    setShared(NOTICE_ACT_KEY, { token: `${Date.now()}-${Math.random()}`, act: "retry" });
    this.pollScan(cx, true);
  }

  // ---- 账号额度异步查询与切换 ----

  pollAccounts(cx, force = false) {
    if (this.isCheck || this.readingAccounts) return;
    if (!force && this.role === "bar" && appWindow()?.visible === false) return;

    this.readingAccounts = true;
    cx.spawn(async (later) => {
      let parsed = null;
      let err = null;
      try {
        const res = await exec("sh", [ccaPath(), "--porcelain"]);
        if (res.code === 127) {
          err = "Account helper cca not found";
        } else if (res.code !== 0) {
          err = errorText(res, "Failed to load account quotas");
        } else {
          parsed = parsePorcelain(res.stdout ?? "");
        }
      } catch {
        err = "Unable to read account info";
      }

      this.readingAccounts = false;
      if (parsed && (parsed.accounts.length > 0 || parsed.models.length > 0 || parsed.codex.accounts.length > 0)) {
        this.accountState = {
          ...parsed,
          error: null,
          loaded: true,
        };
      } else if (err) {
        this.accountState = {
          ...this.accountState,
          error: err,
          loaded: true,
        };
      }
      later.notify();
    });
  }

  selectClaudeAccount(name, cx) {
    if (!ACCOUNT_NAME_RE.test(name ?? "") || this.switching) return;
    this.switching = `claude:${name}`;
    this.actionMsg = null;
    cx.notify();
    cx.spawn(async (later) => {
      let res = null;
      try {
        res = await exec("sh", [ccaPath(), "use", name]);
      } catch {}
      this.switching = null;
      if (!res || res.code !== 0) {
        this.actionMsg = { text: errorText(res, "Failed to switch account"), err: true };
      } else {
        this.accountState.globalDefault = name;
        this.accountState.current = name;
        this.actionMsg = { text: `New sessions now default to "${name === "default" ? "Default" : name}"`, err: false };
        setShared(ACCOUNT_UPDATED_KEY, Date.now());
        this.pollAccounts(later, true);
      }
      later.notify();
    });
  }

  selectCodexAccount(name, cx) {
    if (!ACCOUNT_NAME_RE.test(name ?? "") || this.switching) return;
    this.switching = `codex:${name}`;
    this.actionMsg = null;
    cx.notify();
    cx.spawn(async (later) => {
      let res = null;
      try {
        res = await exec("sh", [ccaPath(), "codex", "use", name]);
      } catch {}
      this.switching = null;
      if (!res || res.code !== 0) {
        this.actionMsg = { text: errorText(res, "Failed to switch Codex account"), err: true };
      } else {
        this.accountState.codex.active = name;
        this.actionMsg = { text: `Codex default set to "${name === "default" ? "Default" : name}"`, err: false };
        setShared(ACCOUNT_UPDATED_KEY, Date.now());
        this.pollAccounts(later, true);
      }
      later.notify();
    });
  }

  startModelInPane(model) {
    if (!model?.command) return;
    const overlayId = props()?.overlay;
    const cmd = `unset CLAUDE_CONFIG_DIR; CCA_ACCOUNT=${model.name} exec "\${SHELL:-/bin/zsh}" -ic ${shellQuote(model.command)}`;
    run("pane.split", { direction: "right", argv: ["sh", "-lc", cmd] });
    if (overlayId) closeOverlay(overlayId);
  }

  toggleAddAccount(cx) {
    if (this.addingOpen) {
      this.addingOpen = false;
      this.actionMsg = null;
      cx.notify();
      return;
    }
    if (!this.addInput) {
      this.addInput = InputState.new({ placeholder: "Account name (letters, digits, -, _)" });
      this.addInput.on("submit", (_e, later) => this.submitAddAccount(later));
    }
    this.addingOpen = true;
    this.actionMsg = null;
    this.addInput.focus();
    cx.timer.after(120, () => {
      if (this.addingOpen) this.addInput?.focus?.();
    });
    cx.notify();
  }

  submitAddAccount(cx) {
    if (this.addingBusy || !this.addInput) return;
    const name = String(this.addInput.value() ?? "").trim();
    if (!ACCOUNT_NAME_RE.test(name)) {
      this.actionMsg = { text: "Only letters, digits, - or _ are allowed", err: true };
      cx.notify();
      return;
    }
    if (name === "default" || RESERVED_NAMES.has(name) || name.startsWith("-")) {
      this.actionMsg = { text: `"${name}" is reserved; please choose another`, err: true };
      cx.notify();
      return;
    }
    this.addingBusy = true;
    this.actionMsg = null;
    cx.notify();
    cx.spawn(async (later) => {
      let res = null;
      try {
        res = await exec("sh", [ccaPath(), "--porcelain-add", name]);
      } catch {}
      this.addingBusy = false;
      if (!res || res.code !== 0) {
        this.actionMsg = { text: errorText(res, "Failed to create account directory"), err: true };
        later.notify();
        return;
      }
      const overlayId = props()?.overlay;
      const env = `CLAUDE_CONFIG_DIR="$HOME/.claude-accounts/${name}" CCA_ACCOUNT=${name}`;
      run("pane.split", { direction: "right", argv: ["sh", "-lc", `${env} exec claude`] });
      setShared(ACCOUNT_UPDATED_KEY, Date.now());
      if (overlayId) closeOverlay(overlayId);
    });
  }

  openAccountPopup() {
    if (this.isCheck) return;
    const s = this.accountState;
    openOverlay({
      mod: "studio-bar",
      kind: "popup",
      width: POPUP_W,
      height: POPUP_H,
      props: {
        role: "popup",
        current: s.current,
        globalDefault: s.globalDefault,
        accounts: s.accounts,
        models: s.models,
        codex: s.codex,
        error: s.error,
      },
    });
  }

  openNewMenu() {
    if (this.isCheck) {
      run("space.new");
      return;
    }
    try {
      openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
    } catch {
      run("space.new");
    }
  }

  openNewSessionInSpace(spaceId) {
    if (spaceId) run("space.select", { id: spaceId });
    this.openNewMenu();
  }

  // ---- 状态统计与会话跳转（配合办公室全员常显，不再写入 studio-cn.filter） ----

  focusStatusGroup(groupId, cx) {
    if (readDockMode() === "hidden") {
      this.setDockMode(readDockLast(), cx);
    }
    const rawPlaces = shared(PLACES_KEY);
    const groups = buildSpaceSessionTree(
      spaces(),
      agents(),
      terminals(),
      panes(),
      this.scanSessions,
      rawPlaces && typeof rawPlaces === "object" ? rawPlaces : {},
      { focusedTerminal: focused()?.terminal ?? null },
    );
    const matchesState = (state) => {
      if (groupId === "working") return state === "working";
      if (groupId === "done") return state === "done";
      return state === "needs" || state === "approve";
    };
    const targets = groups
      .flatMap((g) => g.sessions)
      .filter((s) => matchesState(s.state) && s.jumpTarget);
    if (!targets.length) {
      cx.notify();
      return;
    }
    const prev = this.statusJumpCursor;
    const nextIndex = prev && prev.groupId === groupId ? (prev.index + 1) % targets.length : 0;
    this.statusJumpCursor = { groupId, index: nextIndex };
    jumpToSession(targets[nextIndex].jumpTarget);
    cx.notify();
  }

  // ---- 顶栏渲染 ----

  renderTabPills(t, activeSpace, paneList) {
    const tabs = activeSpace?.tabs ?? [];
    if (tabs.length <= 1) return null;

    const pills = tabs.map((tab) => {
      const active = Boolean(tab.active);
      const name = tabDisplayName(tab, paneList, activeSpace);
      const dotColor = tab.status === "blocked"
        ? t.blocked
        : tab.status === "working"
          ? t.working
          : tab.status === "done"
            ? t.done
            : null;
      return h_flex()
        .id(`sb-tab-${tab.id}`)
        .h(22)
        .px(8)
        .flex_none()
        .items_center()
        .gap(5)
        .rounded(6)
        .cursor_pointer()
        .role("tab")
        .aria_selected(active)
        .tooltip(tab.zoomed ? `${name} (zoomed)` : name)
        .when(active, (el) => el.bg(t.surface).border(1).border_color(t.border).shadow_xs())
        .when(!active, (el) => el.border(1).border_color(CLEAR).hover((h) => h.bg(t.hover)))
        .on_mouse_down("left", stopDrag)
        .on_click(() => run("tab.select", { id: tab.id }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          if (!this.isCheck) {
            openOverlay({
              mod: "menu",
              kind: "popup",
              width: 200,
              props: { tab: "tab", target: { id: tab.id, space: activeSpace.id } },
            });
          }
        })
        .when(Boolean(dotColor), (el) => el.child(div().size(5).flex_none().rounded_full().bg(dotColor)))
        .child(
          div()
            .max_w(88)
            .truncate()
            .text_size(11)
            .font_weight(active ? 600 : 500)
            .text_color(active ? t.text : t.muted)
            .child(name),
        );
    });

    return h_flex()
      .flex_none()
      .items_center()
      .gap(6)
      .child(div().w(1).h(14).flex_none().bg(t.border))
      .child(h_flex().items_center().gap(2).children(pills));
  }

  renderStatusCluster(t, summary) {
    const notice = shared(NOTICE_KEY);
    const noticeText = notice && typeof notice === "object" ? String(notice.text ?? "").trim() : "";

    const noticePill = noticeText
      ? h_flex()
        .id("sb-notice")
        .h(24)
        .max_w(260)
        .min_w(0)
        .pl(9)
        .pr(4)
        .gap(6)
        .items_center()
        .rounded_full()
        .bg(t.dark ? "#3B1D27" : "#FEF2F2")
        .border(1)
        .border_color(t.dark ? "#5C2738" : "#FECACA")
        .on_mouse_down("left", stopDrag)
        .child(div().size(6).flex_none().rounded_full().bg(t.blocked))
        .child(div().min_w(0).truncate().text_size(11).font_weight(500).text_color(t.blocked).child(noticeText))
        .child(
          h_flex()
            .id("sb-notice-retry")
            .h(18)
            .px(7)
            .flex_none()
            .items_center()
            .rounded_full()
            .cursor_pointer()
            .bg(t.surface)
            .border(1)
            .border_color(t.border)
            .hover((h) => h.bg(t.hoverSoft))
            .on_mouse_down("left", stopDrag)
            .on_click((_e, cx) => this.requestRescan(cx))
            .child(div().whitespace_nowrap().text_size(10).font_weight(600).text_color(t.text).child("Retry")),
        )
      : null;

    if (summary.total === 0) {
      return h_flex()
        .flex_1()
        .min_w(16)
        .h_full()
        .items_center()
        .justify_center()
        .gap(6)
        .when(Boolean(noticePill), (el) => el.child(noticePill))
        .when(!noticePill, (el) => el.child(
          h_flex()
            .id("sb-idle-badge")
            .h(22)
            .px(10)
            .gap(6)
            .flex_none()
            .items_center()
            .rounded_full()
            .cursor_pointer()
            .bg(t.surface)
            .border(1)
            .border_color(t.border)
            .opacity(0.88)
            .hover((h) => h.opacity(1).bg(t.hoverSoft))
            .tooltip("Click to show Studio 3D")
            .on_mouse_down("left", stopDrag)
            .on_click((_e, cx) => {
              if (readDockMode() === "hidden") this.setDockMode(readDockLast(), cx);
            })
            .child(div().size(6).flex_none().rounded_full().bg(t.idle))
            .child(div().whitespace_nowrap().text_size(11).font_weight(500).text_color(t.muted).child("Studio 3D · Ready")),
        ));
    }

    const statusPill = (id, groupId, label, count, dotColor, pulse) => h_flex()
      .id(id)
      .h(24)
      .px(9)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded_full()
      .cursor_pointer()
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .hover((h) => h.bg(t.hoverSoft))
      .tooltip(count > 0 ? `${count} ${label} session${count === 1 ? "" : "s"} (click to cycle)` : `No ${label.toLowerCase()} sessions (click to show office)`)
      .on_mouse_down("left", stopDrag)
      .on_click((_e, cx) => this.focusStatusGroup(groupId, cx))
      .child(
        div()
          .size(6)
          .flex_none()
          .rounded_full()
          .bg(dotColor)
          .when(pulse, (el) => el.opacity(this.pulseOn ? 1 : 0.4)),
      )
      .child(div().whitespace_nowrap().text_size(11).font_weight(500).text_color(t.muted).child(label))
      .child(div().whitespace_nowrap().text_size(11).font_family(MONO).font_weight(600).text_color(count > 0 ? t.text : t.dim).child(String(count)));

    return h_flex()
      .flex_1()
      .min_w(16)
      .h_full()
      .items_center()
      .justify_center()
      .gap(6)
      .when(Boolean(noticePill), (el) => el.child(noticePill))
      .when(!noticePill, (el) => el
        .child(statusPill("sb-stat-working", "working", "Working", summary.working, t.working, summary.working > 0))
        .child(statusPill("sb-stat-needs", "attention", "Needs you", summary.needs, t.blocked, summary.needs > 0))
        .child(statusPill("sb-stat-done", "done", "Done", summary.done, t.done, false)));
  }

  renderRightControls(t) {
    const dockMode = readDockMode();
    const orientMode = readOrientMode();

    // 四态停靠切换胶囊组
    const dockSwitch = h_flex()
      .id("sb-dock-group")
      .h(26)
      .px(2)
      .gap(1)
      .flex_none()
      .items_center()
      .rounded(8)
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .children(DOCK_OPTIONS.map((opt) => {
        const active = dockMode === opt.id;
        return h_flex()
          .id(`sb-dock-${opt.id}`)
          .h(20)
          .px(7)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(6)
          .cursor_pointer()
          .role("button")
          .aria_selected(active)
          .tooltip(opt.tip)
          .when(active, (el) => el.bg(t.selected).border(1).border_color(t.accent))
          .when(!active, (el) => el.border(1).border_color(CLEAR).hover((h) => h.bg(t.hoverSoft)))
          .on_mouse_down("left", stopDrag)
          .on_click((_e, cx) => this.setDockMode(opt.id, cx))
          .child(
            div()
              .whitespace_nowrap()
              .text_size(11)
              .font_weight(active ? 600 : 500)
              .text_color(active ? t.accent : t.muted)
              .child(opt.label),
          );
      }));

    // 方向切换单胶囊
    const orientWord = ORIENT_LABELS[orientMode] ?? ORIENT_LABELS.auto;
    const orientBtn = h_flex()
      .id("sb-orient-btn")
      .h(26)
      .px(8)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .hover((h) => h.bg(t.hoverSoft))
      .role("button")
      .tooltip(`Cycle office layout orientation (Ctrl+Option+O) · Now: ${orientWord}`)
      .on_mouse_down("left", stopDrag)
      .on_click((_e, cx) => this.cycleOrient(cx))
      .child(orientIcon(orientMode, t.accent))
      .child(div().whitespace_nowrap().text_size(11).font_weight(600).text_color(t.text).child(orientWord));

    // 3D 办公室场景白天 / 黑夜 / 自动切换胶囊（不影响终端与全局主题）
    const dayNightMode = readDayNightMode();
    const rawSceneTone = shared(SCENE_TONE_KEY);
    const activeTone = rawSceneTone === "dark" || rawSceneTone === "light"
      ? rawSceneTone
      : resolveDayNightTone(dayNightMode);
    const dayNightWord = DAYNIGHT_LABELS[dayNightMode] ?? DAYNIGHT_LABELS.auto;
    const toneWord = activeTone === "dark" ? "Night" : "Day";
    const themeBtn = h_flex()
      .id("sb-theme-btn")
      .h(26)
      .px(8)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .hover((h) => h.bg(t.hoverSoft))
      .role("button")
      .accessibility_label(`3D office scene lighting: ${dayNightWord}`)
      .tooltip(`3D Office Scene: ${dayNightWord} (06:00–19:00 Day / 19:00–06:00 Night) · Now: ${toneWord} (scene only, keeps terminal theme) · Click to switch`)
      .on_mouse_down("left", stopDrag)
      .on_click((_e, cx) => this.cycleDayNight(cx))
      .child(dayNightIcon(dayNightMode, activeTone, t.muted, t.surface, t.accent))
      .child(div().whitespace_nowrap().text_size(11).font_weight(600).text_color(t.text).child(dayNightWord));

    // 极简账号额度胶囊
    const pillInfo = this.activeAccountSummary();
    const dotCol = quotaColor(pillInfo.pct, t);
    const acctBtn = h_flex()
      .id("sb-account-btn")
      .h(26)
      .pl(4)
      .pr(9)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded_full()
      .cursor_pointer()
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .hover((h) => h.bg(t.hoverSoft))
      .role("button")
      .tooltip(pillInfo.tip)
      .on_mouse_down("left", stopDrag)
      .on_click(() => this.openAccountPopup())
      .child(
        div()
          .relative()
          .size(18)
          .flex_none()
          .child(accountAvatar(pillInfo.label, t.selected, t.accent, 18))
          .child(
            div()
              .absolute()
              .right(-1)
              .bottom(-1)
              .size(6)
              .rounded_full()
              .border(1)
              .border_color(t.surface)
              .bg(dotCol),
          ),
      )
      .child(
        div()
          .whitespace_nowrap()
          .text_size(11)
          .when(pillInfo.mono, (el) => el.font_family(MONO))
          .font_weight(600)
          .text_color(pillInfo.pct != null && pillInfo.pct <= 10 ? t.blocked : t.text)
          .child(pillInfo.text),
      );

    // 极简设置按钮
    const settingsBtn = h_flex()
      .id("sb-settings-btn")
      .size(26)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(7)
      .cursor_pointer()
      .role("button")
      .accessibility_label("Open settings")
      .tooltip("Open Herdr settings")
      .hover((h) => h.bg(t.hover))
      .on_mouse_down("left", stopDrag)
      .on_click(() => run("app.settings"))
      .child(settingsIcon(t.muted));

    return h_flex()
      .flex_none()
      .items_center()
      .gap(6)
      .child(dockSwitch)
      .child(orientBtn)
      .child(themeBtn)
      .child(acctBtn)
      .child(settingsBtn);
  }

  activeAccountSummary() {
    const s = this.accountState;
    const list = s.accounts ?? [];
    const targetName = s.globalDefault || s.current || "default";
    const acct = list.find((a) => a.name === targetName) ?? list[0] ?? null;
    if (!acct) {
      return {
        label: "A",
        text: "Account",
        pct: null,
        mono: false,
        tip: s.error ? `Account status: ${s.error}` : "View and switch account quotas",
      };
    }
    const label = accountLabel(acct);
    const five = windowRemainingPct(acct.usage?.five);
    const seven = windowRemainingPct(acct.usage?.seven);
    const ultra = isUltra(acct);
    if (!ultra && five != null) {
      return {
        label,
        text: `5h ${five}%`,
        pct: five,
        mono: true,
        tip: `${label} · 5h left ${five}%${seven != null ? ` · 7d left ${seven}%` : ""} (click to switch account)`,
      };
    }
    if (seven != null) {
      return {
        label,
        text: `7d ${seven}%`,
        pct: seven,
        mono: true,
        tip: `${label} · 7d left ${seven}% (click to switch account)`,
      };
    }
    return {
      label,
      text: label.length > 7 ? `${label.slice(0, 6)}…` : label,
      pct: null,
      mono: false,
      tip: `${label} · No quota data yet (click to switch account)`,
    };
  }

  renderBar() {
    const t = tokens();
    const spaceList = spaces();
    const activeSpace = spaceList.find((s) => s.active) ?? spaceList[0] ?? null;
    const paneList = panes();
    const summary = summarizeStatus(this.scanSessions, agents(), terminals());
    const anyAlert = summary.needs > 0 || spaceList.some((s) => s.status === "blocked");
    this.hasPulseTarget = anyAlert || summary.working > 0;
    const railOpen = readSpacesRail();

    const isMac = (appWindow()?.platform ?? "macos") === "macos";
    const leftPad = isMac ? 76 : 12;

    // 极简空间侧栏开关按钮（位于红黄绿交通灯右侧第一颗）
    const railBtn = h_flex()
      .id("sb-spaces-rail-btn")
      .size(24)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(7)
      .cursor_pointer()
      .role("button")
      .aria_selected(railOpen)
      .accessibility_label(railOpen ? "Collapse spaces sidebar" : "Expand spaces sidebar")
      .tooltip(railOpen ? "Collapse spaces sidebar (Ctrl+Option+S)" : "Expand spaces sidebar (Ctrl+Option+S)")
      .when(railOpen, (el) => el.bg(t.selected).border(1).border_color(t.accent))
      .when(!railOpen, (el) => el.border(1).border_color(CLEAR).hover((h) => h.bg(t.hover)))
      .on_mouse_down("left", stopDrag)
      .on_click((_e, cx) => this.toggleSpacesRail(cx))
      .child(sidebarIcon(railOpen ? t.accent : t.muted));

    // 顶栏常驻快速开始新会话按钮（紧挨空间侧栏开关右侧）
    const newSessionBtn = h_flex()
      .id("sb-new-session-btn")
      .h(24)
      .px(8)
      .gap(4)
      .flex_none()
      .items_center()
      .rounded(7)
      .cursor_pointer()
      .bg(t.selectedBg)
      .border(1)
      .border_color(t.selectedBorder)
      .hover((h) => h.bg(t.selected))
      .role("button")
      .accessibility_label("New session")
      .tooltip("New session (Cmd+Shift+N / Ctrl+Option+N) · Right-click for quick tab")
      .on_mouse_down("left", stopDrag)
      .on_click(() => this.openNewMenu())
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        run("tab.new");
      })
      .child(plusIcon(t.selectedText))
      .child(
        div()
          .whitespace_nowrap()
          .text_size(11)
          .font_weight(600)
          .text_color(t.selectedText)
          .child("New"),
      );

    // 精简顶栏：移除重复的空间胶囊条与原 sb-spaces-all-btn 入口按钮（空间与会话统一由左侧分组树管理）；
    // 仅保留侧栏开关、快速新建按钮、多标签时的极简标签胶囊、居中状态摘要（拖拽留白）与右侧控制集群。
    const hasMultiTabs = Boolean(activeSpace && activeSpace.tabs?.length > 1);

    return h_flex()
      .id("studio-bar-root")
      .size_full()
      .min_w(0)
      .pl(leftPad)
      .pr(12)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .child(railBtn)
      .child(newSessionBtn)
      .when(hasMultiTabs, (el) => el.child(
        h_flex()
          .id("sb-tabs-wrap")
          .min_w(0)
          .h_full()
          .items_center()
          .overflow_x_scrollbar()
          .child(this.renderTabPills(t, activeSpace, paneList)),
      ))
      .child(this.renderStatusCluster(t, summary))
      .child(this.renderRightControls(t));
  }

  // ---- 共用 Space → 会话两级分组树渲染 ----

  renderSpaceSessionGroups(t, groups, mode, closeSelf = null) {
    const prefix = mode === "popup" ? "sb-sp-pop" : "sb-rail";
    const collapsed = this.collapsedSpaces ?? (this.collapsedSpaces = new Set());
    const allPanes = panes();
    const stateDotColor = (state) => {
      if (state === "needs") return t.blocked;
      if (state === "approve") return t.warn;
      if (state === "working") return t.working;
      if (state === "done") return t.done;
      if (state === "idle") return t.idle;
      return t.dim;
    };
    const setHover = (key, hovered, cx) => {
      if (hovered) {
        if (this.hoverKey === key) return;
        this.hoverKey = key;
        cx.notify();
      } else if (this.hoverKey === key) {
        this.hoverKey = null;
        cx.notify();
      }
    };
    const inlineEditor = (id, entry, h = 24) => h_flex()
      .id(id)
      .flex_1()
      .min_w(0)
      .h(h)
      .gap(4)
      .items_center()
      .on_mouse_down("left", stopDrag)
      .on_key_down((e, later) => {
        if (e.key === "escape") {
          later.stop_propagation();
          this.cancelRename(later);
        }
      })
      .child(
        Input.new(entry.input)
          .h(h - 2)
          .flex_1()
          .min_w(0)
          .px(6)
          .rounded(5)
          .border(1)
          .border_color(t.accent)
          .bg(t.raised)
          .text_size(11)
          .text_color(t.text),
      )
      .child(
        h_flex()
          .id(`${id}-ok`)
          .size(18)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(4)
          .cursor_pointer()
          .bg(t.accent)
          .tooltip("Save (Enter) · empty to reset")
          .on_mouse_down("left", (_e, later) => {
            later.stop_propagation();
            this.commitRename(later);
          })
          .child(div().text_size(10).font_weight(700).text_color(t.accentText).child("✓")),
      )
      .child(
        h_flex()
          .id(`${id}-cancel`)
          .size(18)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(4)
          .cursor_pointer()
          .bg(t.raised)
          .border(1)
          .border_color(t.border)
          .tooltip("Cancel (Esc)")
          .on_mouse_down("left", (_e, later) => {
            later.stop_propagation();
            this.cancelRename(later);
          })
          .child(div().text_size(11).text_color(t.muted).child("×")),
      );
    const renamePenBtn = (id, tip, onStart) => h_flex()
      .id(id)
      .size(18)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(4)
      .cursor_pointer()
      .role("button")
      .accessibility_label(tip)
      .tooltip(tip)
      .hover((h) => h.bg(t.hover))
      .on_mouse_down("left", stopDrag)
      .on_click((_e, later) => {
        later.stop_propagation();
        onStart(later);
      })
      .child(div().text_size(10).text_color(t.muted).child("✎"));

    return groups.map((group) => {
      const isCollapsed = collapsed.has(group.id);
      const hasAlert = group.alertCount > 0;
      const hasWorking = !hasAlert && group.workingCount > 0;
      const groupDot = hasAlert
        ? (t.dark ? t.warn : t.blocked)
        : group.workingCount > 0
          ? t.working
          : group.doneCount > 0
            ? t.done
            : t.idle;
      const groupHoverId = `space:${group.id}`;
      const editingGroup = this.renaming?.kind === "space" && this.renaming.id === group.id;
      const showGroupPen = !group.other && !editingGroup && (group.active || this.hoverKey === groupHoverId);
      const groupTip = group.custom && group.rawName && group.rawName !== group.name
        ? `${group.name} (originally: ${group.rawName})`
        : group.name;

      const header = h_flex()
        .id(`${prefix}-grp-${group.id}`)
        .relative()
        .w_full()
        .h(26)
        .pl(6)
        .pr(7)
        .gap(4)
        .flex_none()
        .items_center()
        .rounded(7)
        .cursor_pointer()
        .role("row")
        .aria_selected(group.active)
        .tooltip(groupTip)
        .bg(group.active || editingGroup ? t.selected : CLEAR)
        .when(!group.active && !editingGroup, (el) => el.hover((h) => h.bg(t.hoverSoft)))
        .on_hover((hovered, cx) => setHover(groupHoverId, hovered, cx))
        .when(!group.other && !editingGroup, (el) => el.on_click(() => {
          run("space.select", { id: group.id });
          if (closeSelf) closeSelf();
        }))
        .when(!group.other, (el) => el.on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          if (!this.isCheck) {
            openOverlay({
              mod: "menu",
              kind: "popup",
              width: 200,
              height: 260,
              props: { tab: "space", target: { id: group.id } },
            });
          }
        }))
        .when(group.active, (el) => el.child(
          div().absolute().left(0).top(5).bottom(5).w(2.5).rounded(2).bg(t.accent),
        ))
        .child(
          h_flex()
            .id(`${prefix}-fold-${group.id}`)
            .size(16)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(4)
            .hover((h) => h.bg(t.hover))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              if (collapsed.has(group.id)) collapsed.delete(group.id);
              else collapsed.add(group.id);
              cx.notify();
            })
            .child(div().text_size(9).text_color(t.muted).child(isCollapsed ? "▸" : "▾")),
        )
        .when(editingGroup, (el) => el.child(inlineEditor(`${prefix}-edit-sp-${group.id}`, this.renaming, 22)))
        .when(!editingGroup, (el) => el
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11)
              .font_weight(group.active ? 700 : 600)
              .text_color(group.active ? t.accent : t.text)
              .child(group.name),
          )
          .when(showGroupPen, (el2) => el2
            .child(
              h_flex()
                .id(`${prefix}-add-sp-${group.id}`)
                .size(16)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded(4)
                .cursor_pointer()
                .role("button")
                .accessibility_label(`New session in ${group.name}`)
                .tooltip(`New session in ${group.name} (right-click for quick tab)`)
                .hover((h) => h.bg(t.hover))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  this.openNewSessionInSpace(group.id);
                  if (closeSelf) closeSelf();
                })
                .on_mouse_down("right", (_e, cx) => {
                  cx.stop_propagation();
                  run("tab.new", { space: group.id });
                  if (closeSelf) closeSelf();
                })
                .child(plusIcon(t.muted)),
            )
            .child(
              renamePenBtn(`${prefix}-ren-sp-${group.id}`, "Rename space", (later) => {
                this.startRename({
                  kind: "space",
                  id: group.id,
                  currentName: group.name,
                  rawName: group.rawName,
                  placeholder: "Space name (empty to reset)",
                }, later);
              }),
            ))
          .when(hasAlert, (el2) => el2.child(
            div()
              .id(`${prefix}-grp-dot-${group.id}`)
              .size(6)
              .flex_none()
              .rounded_full()
              .bg(groupDot)
              .loop("opacity", { from: 1, to: 0.28, period: 950, easing: "ease-in-out" }),
          ))
          .when(hasWorking, (el2) => el2.child(
            div()
              .id(`${prefix}-grp-wdot-${group.id}`)
              .size(6)
              .flex_none()
              .rounded_full()
              .bg(t.working)
              .loop("opacity", { from: 1, to: 0.28, period: 1150, easing: "ease-in-out" }),
          ))
          .child(
            div()
              .flex_none()
              .px(4)
              .rounded(4)
              .bg(group.active ? t.surface : t.raised)
              .text_size(9)
              .font_family(MONO)
              .font_weight(600)
              .text_color(hasAlert ? groupDot : hasWorking ? t.working : t.muted)
              .child(String(group.sessions.length)),
          ));

      const cardH = mode === "popup" ? 48 : 52;
      const avatarSize = mode === "popup" ? 30 : 34;
      const sessionRows = group.sessions.map((s) => {
        const dotColor = stateDotColor(s.state);
        const isAlert = s.state === "needs" || s.state === "approve";
        const isWorking = s.state === "working";
        const isDone = s.state === "done";
        const modelText = s.modelLabel || s.badge || "Shell";
        const sessHoverId = `session:${group.id}:${s.key}`;
        const editingSession = this.renaming?.kind === "session" && this.renaming.id === `${group.id}:${s.key}`;
        const isHighlighted = Boolean(s.active || editingSession);
        const showSessPen = !editingSession && (s.active || this.hoverKey === sessHoverId);
        const titleWithRaw = s.custom && s.rawTitle && s.rawTitle !== s.title
          ? `${s.title} (originally: ${s.rawTitle})`
          : s.title;
        const tip = [group.name, titleWithRaw, modelText, s.stateWord, s.elapsed].filter(Boolean).join(" · ");

        const statePill = isWorking
          ? h_flex()
            .id(`${prefix}-s-work-${group.id}-${s.key}`)
            .flex_none()
            .h(17)
            .px(5.5)
            .gap(3.5)
            .items_center()
            .rounded_full()
            .bg(isHighlighted ? t.surface : `${t.working}1C`)
            .border(1)
            .border_color(isHighlighted ? t.selectedBorder : `${t.working}48`)
            .child(
              div()
                .id(`${prefix}-s-wdot-${group.id}-${s.key}`)
                .size(4.5)
                .flex_none()
                .rounded_full()
                .bg(t.working)
                .loop("opacity", { from: 1, to: 0.25, period: 1000, easing: "ease-in-out" }),
            )
            .child(
              div()
                .whitespace_nowrap()
                .text_size(9)
                .font_weight(600)
                .text_color(t.working)
                .child("Working"),
            )
          : isAlert
            ? h_flex()
              .flex_none()
              .h(17)
              .px(5.5)
              .gap(3.5)
              .items_center()
              .rounded_full()
              .bg(`${dotColor}1C`)
              .border(1)
              .border_color(`${dotColor}48`)
              .child(
                div()
                  .id(`${prefix}-s-adot-${group.id}-${s.key}`)
                  .size(4.5)
                  .flex_none()
                  .rounded_full()
                  .bg(dotColor)
                  .loop("opacity", { from: 1, to: 0.25, period: 950, easing: "ease-in-out" }),
              )
              .child(
                div()
                  .whitespace_nowrap()
                  .text_size(9)
                  .font_weight(600)
                  .text_color(dotColor)
                  .child(s.stateWord),
              )
            : isDone
              ? h_flex()
                .flex_none()
                .h(17)
                .px(5.5)
                .gap(3.5)
                .items_center()
                .rounded_full()
                .bg(`${t.done}1A`)
                .border(1)
                .border_color(`${t.done}44`)
                .child(div().size(4.5).flex_none().rounded_full().bg(t.done))
                .child(
                  div()
                    .whitespace_nowrap()
                    .text_size(9)
                    .font_weight(600)
                    .text_color(t.done)
                    .child("Done"),
                )
              : h_flex()
                .flex_none()
                .h(17)
                .px(5.5)
                .gap(3.5)
                .items_center()
                .rounded_full()
                .bg(t.surface)
                .border(1)
                .border_color(t.border)
                .child(div().size(4).flex_none().rounded_full().bg(t.dim))
                .child(
                  div()
                    .whitespace_nowrap()
                    .text_size(9)
                    .font_weight(500)
                    .text_color(t.muted)
                    .child(s.stateWord),
                );

        return h_flex()
          .id(`${prefix}-s-${group.id}-${s.key}`)
          .relative()
          .w_full()
          .h(cardH)
          .pl(12)
          .pr(8)
          .py(6)
          .gap(9)
          .flex_none()
          .items_center()
          .rounded(9)
          .border(1)
          .cursor_pointer()
          .role("row")
          .aria_selected(s.active)
          .tooltip(tip)
          .bg(isHighlighted ? t.selectedBg : (mode === "popup" ? t.surface : t.raised))
          .border_color(isHighlighted ? t.selectedBorder : t.border)
          .when(!isHighlighted, (el) => el.hover((h) => h.bg(t.hoverSoft)))
          .on_hover((hovered, cx) => setHover(sessHoverId, hovered, cx))
          .when(!editingSession, (el) => el
            .on_click(() => jumpToSession(s.jumpTarget, closeSelf))
            .on_mouse_down("right", (_e, cx) => {
              cx.stop_propagation();
              if (!this.isCheck) this.openSessionMenu(group, s, allPanes, mode);
            }))
          .when(isHighlighted, (el) => el.child(
            div()
              .id(`${prefix}-s-bar-${group.id}-${s.key}`)
              .absolute()
              .left(3.5)
              .top(9)
              .bottom(9)
              .w(3.5)
              .rounded_full()
              .bg(t.accent),
          ))
          .child(
            div()
              .relative()
              .size(avatarSize)
              .flex_none()
              .child(
                div()
                  .size(avatarSize)
                  .rounded(8)
                  .overflow_hidden()
                  .bg(t.surface)
                  .when(isHighlighted, (el) => el.border(1.5).border_color(t.accent))
                  .child(image(s.avatar).size_full()),
              )
              .child(
                div()
                  .id(`${prefix}-s-dot-${group.id}-${s.key}`)
                  .absolute()
                  .right(-2)
                  .bottom(-2)
                  .size(8.5)
                  .rounded_full()
                  .border(2)
                  .border_color(isHighlighted ? t.selectedBg : (mode === "popup" ? t.surface : t.raised))
                  .bg(dotColor)
                  .when(isWorking || isAlert, (el) => el.loop("opacity", {
                    from: 1,
                    to: isAlert ? 0.25 : 0.3,
                    period: isAlert ? 950 : 1150,
                    easing: "ease-in-out",
                  })),
              ),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(4)
              .child(
                h_flex()
                  .w_full()
                  .min_w(0)
                  .items_center()
                  .gap(5)
                  .when(editingSession, (el) => el.child(inlineEditor(`${prefix}-edit-s-${group.id}-${s.key}`, this.renaming, 24)))
                  .when(!editingSession, (el) => el
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_size(12.5)
                        .font_weight(isHighlighted ? 700 : (isAlert || isWorking) ? 600 : 500)
                        .text_color(isAlert ? dotColor : isHighlighted ? t.selectedText : t.text)
                        .child(s.title),
                    )
                    .when(Boolean(s.pinned), (el2) => el2.child(
                      div()
                        .id(`${prefix}-s-pin-${group.id}-${s.key}`)
                        .size(14)
                        .flex_none()
                        .flex()
                        .items_center()
                        .justify_center()
                        .tooltip("Pinned")
                        .child(pinIcon(t.accent, 10)),
                    ))
                    .when(showSessPen, (el2) => el2.child(
                      renamePenBtn(`${prefix}-ren-s-${group.id}-${s.key}`, "Rename session", (later) => {
                        const targetTabId = s.jumpTarget?.tabId ?? null;
                        const tabTermCount = targetTabId
                          ? allPanes.filter((p) => p.tab === targetTabId && p.terminal).length
                          : 0;
                        const syncTabId = targetTabId && tabTermCount <= 1 ? targetTabId : null;
                        this.startRename({
                          kind: "session",
                          id: `${group.id}:${s.key}`,
                          keys: s.aliasKeys ?? [s.key],
                          tabId: syncTabId,
                          currentName: s.title,
                          rawName: s.rawTitle,
                          placeholder: "Session name (empty to reset)",
                        }, later);
                      }),
                    ))
                    .when(Boolean(s.elapsed), (el2) => el2.child(
                      div()
                        .flex_none()
                        .text_size(9.5)
                        .font_family(MONO)
                        .text_color(t.dim)
                        .child(s.elapsed),
                    ))),
              )
              .child(
                h_flex()
                  .w_full()
                  .min_w(0)
                  .items_center()
                  .gap(5)
                  .child(statePill)
                  .child(
                    h_flex()
                      .min_w(0)
                      .max_w(118)
                      .h(17)
                      .px(5)
                      .items_center()
                      .rounded(4)
                      .bg(t.surface)
                      .border(1)
                      .border_color(isHighlighted ? t.selectedBorder : t.border)
                      .child(
                        div()
                          .min_w(0)
                          .truncate()
                          .text_size(9.5)
                          .font_weight(500)
                          .text_color(isHighlighted ? t.selectedText : t.muted)
                          .child(modelText),
                      ),
                  ),
              ),
          );
      });

      return v_flex()
        .w_full()
        .flex_none()
        .gap(2)
        .child(header)
        .when(!isCollapsed && sessionRows.length > 0, (el) => el.child(
          v_flex().w_full().gap(4).children(sessionRows),
        ))
        .when(!isCollapsed && sessionRows.length === 0, (el) => el.child(
          div()
            .h(24)
            .pl(24)
            .flex()
            .items_center()
            .text_size(10)
            .text_color(t.dim)
            .child("No sessions yet"),
        ));
    });
  }

  // ---- 全量空间与会话下拉弹窗（role: "spaces-popup"，280×440） ----

  renderSpacesPopup() {
    const t = tokens();
    const spaceList = spaces();
    const rawPlaces = shared(PLACES_KEY);
    const groups = buildSpaceSessionTree(
      spaceList,
      agents(),
      terminals(),
      panes(),
      readSharedScanSessions(),
      rawPlaces && typeof rawPlaces === "object" ? rawPlaces : {},
      { focusedTerminal: focused()?.terminal ?? null },
    );
    const totalSessions = groups.reduce((sum, g) => sum + g.sessions.length, 0);
    const overlayId = props()?.overlay;

    const closeSelf = () => {
      if (overlayId) {
        try {
          closeOverlay(overlayId);
        } catch {}
      }
    };

    return v_flex()
      .id("studio-spaces-popup")
      .size_full()
      .bg(t.raised)
      .border(1)
      .border_color(t.border)
      .rounded(12)
      .overflow_hidden()
      .track_focus(this.spacesPopupHandle)
      .tab_index(0)
      .on_key_down((e, later) => {
        if (e.key === "escape") {
          if (this.renaming) {
            later.stop_propagation();
            this.cancelRename(later);
          } else {
            closeSelf();
          }
        }
      })
      .child(
        h_flex()
          .h(38)
          .flex_none()
          .px(12)
          .items_center()
          .justify_between()
          .bg(t.surface)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .items_center()
              .gap(6)
              .child(div().text_size(13).font_weight(700).text_color(t.text).child("Spaces & Sessions"))
              .child(
                div()
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg(t.raised)
                  .text_size(10)
                  .font_family(MONO)
                  .font_weight(600)
                  .text_color(t.muted)
                  .child(`${spaceList.length} / ${totalSessions}`),
              ),
          )
          .child(
            h_flex()
              .id("sb-sp-pop-add")
              .h(22)
              .px(8)
              .gap(4)
              .flex_none()
              .items_center()
              .rounded(6)
              .cursor_pointer()
              .bg(t.raised)
              .border(1)
              .border_color(t.border)
              .hover((h) => h.bg(t.hoverSoft))
              .tooltip("New space or tab (right-click for new space)")
              .on_click(() => {
                closeSelf();
                this.openNewMenu();
              })
              .on_mouse_down("right", (_e, cx) => {
                cx.stop_propagation();
                run("space.new");
                closeSelf();
              })
              .child(plusIcon(t.muted))
              .child(div().text_size(10).font_weight(600).text_color(t.text).child("New")),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .p(6)
          .gap(6)
          .overflow_y_scrollbar()
          .when(groups.length > 0, (el) => el.children(this.renderSpaceSessionGroups(t, groups, "popup", closeSelf)))
          .when(groups.length === 0, (el) => el.child(
            div()
              .py(24)
              .flex()
              .items_center()
              .justify_center()
              .text_size(11)
              .text_color(t.muted)
              .child("No spaces yet — click New to start"),
          )),
      )
      .child(
        h_flex()
          .h(28)
          .flex_none()
          .px(12)
          .items_center()
          .justify_between()
          .bg(t.surface)
          .border_t(1)
          .border_color(t.border)
          .child(div().text_size(10).text_color(t.dim).child("Click to focus · Right-click space menu"))
          .child(div().text_size(10).text_color(t.dim).child("Press Esc to close")),
      );
  }

  // ---- 极简现代竖排空间与会话侧栏（role: "spaces-rail"） ----

  renderSpacesRail() {
    const t = tokens();
    if (!readSpacesRail()) {
      return div().size_full().bg(t.chrome);
    }
    const spaceList = spaces();
    const rawPlaces = shared(PLACES_KEY);
    const groups = buildSpaceSessionTree(
      spaceList,
      agents(),
      terminals(),
      panes(),
      readSharedScanSessions(),
      rawPlaces && typeof rawPlaces === "object" ? rawPlaces : {},
      { focusedTerminal: focused()?.terminal ?? null },
    );
    const totalSessions = groups.reduce((sum, g) => sum + g.sessions.length, 0);

    return v_flex()
      .id("studio-spaces-rail")
      .size_full()
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .rounded(10)
      .overflow_hidden()
      .child(
        h_flex()
          .h(34)
          .flex_none()
          .pl(10)
          .pr(6)
          .items_center()
          .justify_between()
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .min_w(0)
              .items_center()
              .gap(5)
              .child(div().min_w(0).truncate().text_size(12).font_weight(700).text_color(t.text).child("Spaces & Sessions"))
              .child(
                div()
                  .flex_none()
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg(t.raised)
                  .text_size(10)
                  .font_family(MONO)
                  .font_weight(600)
                  .text_color(t.muted)
                  .child(`${spaceList.length} / ${totalSessions}`),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .items_center()
              .gap(2)
              .child(
                h_flex()
                  .id("sb-rail-add")
                  .h(22)
                  .px(7)
                  .gap(3.5)
                  .flex_none()
                  .items_center()
                  .rounded(6)
                  .cursor_pointer()
                  .bg(t.selectedBg)
                  .border(1)
                  .border_color(t.selectedBorder)
                  .hover((h) => h.bg(t.selected))
                  .role("button")
                  .accessibility_label("New session")
                  .tooltip("New session (Cmd+Shift+N / Ctrl+Option+N) · Right-click for new space")
                  .on_click(() => this.openNewMenu())
                  .on_mouse_down("right", (_e, cx) => {
                    cx.stop_propagation();
                    run("space.new");
                  })
                  .child(plusIcon(t.selectedText))
                  .child(
                    div()
                      .whitespace_nowrap()
                      .text_size(10)
                      .font_weight(600)
                      .text_color(t.selectedText)
                      .child("New"),
                  ),
              )
              .child(
                h_flex()
                  .id("sb-rail-close")
                  .size(22)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .rounded(6)
                  .cursor_pointer()
                  .role("button")
                  .accessibility_label("Collapse spaces sidebar")
                  .tooltip("Collapse spaces sidebar (Ctrl+Option+S)")
                  .hover((h) => h.bg(t.hoverSoft))
                  .on_click(() => {
                    saveSpacesRail(false);
                    if (!this.isCheck) run("layout.hide", { id: "studio-spaces" });
                  })
                  .child(div().text_size(12).font_weight(600).text_color(t.muted).child("«")),
              ),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .p(6)
          .gap(6)
          .overflow_y_scrollbar()
          .when(groups.length > 0, (el) => el.children(this.renderSpaceSessionGroups(t, groups, "rail")))
          .when(groups.length === 0, (el) => el.child(
            div()
              .py(20)
              .flex()
              .items_center()
              .justify_center()
              .text_size(11)
              .text_color(t.muted)
              .child("No spaces yet"),
          )),
      );
  }

  // ---- 280×340 轻量账号切换与额度弹窗 ----

  renderMeterRow(t, label, winObj) {
    const remaining = windowRemainingPct(winObj);
    const barColor = quotaColor(remaining, t);
    const pctText = remaining == null ? "–" : `${remaining}% left`;
    const reset = winObj?.reset && winObj.reset * 1000 > Date.now() ? resetLabel(winObj.reset) : "";

    return h_flex()
      .w_full()
      .h(16)
      .items_center()
      .gap(6)
      .child(div().w(30).flex_none().text_size(10).font_weight(600).text_color(t.muted).child(label))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .h(4)
          .rounded_full()
          .bg(t.track)
          .overflow_hidden()
          .when(remaining != null, (el) => el.child(
            div().h_full().w(`${remaining}%`).rounded_full().bg(barColor),
          )),
      )
      .child(div().w(52).flex_none().flex().justify_end().text_size(10).font_family(MONO).text_color(remaining != null && remaining <= 10 ? t.blocked : t.text).child(pctText))
      .when(Boolean(reset), (el) => el.child(div().w(30).flex_none().flex().justify_end().text_size(9).font_family(MONO).text_color(t.dim).child(reset)));
  }

  renderAccountCard(t, acct, kind, isActive, onClick) {
    const label = accountLabel(acct);
    const email = acct.email || "Not signed in";
    const windows = isUltra(acct)
      ? [["7d", acct.usage?.seven], ["Extra", acct.usage?.fable]]
      : [["5h", acct.usage?.five], ["7d", acct.usage?.seven]];
    const busy = this.switching === `${kind}:${acct.name}`;

    return v_flex()
      .id(`sb-pop-${kind}-${acct.name}`)
      .w_full()
      .flex_none()
      .p(8)
      .gap(5)
      .rounded(10)
      .cursor_pointer()
      .bg(isActive ? t.selected : t.surface)
      .border(1)
      .border_color(isActive ? t.accent : t.border)
      .when(!isActive, (el) => el.hover((h) => h.bg(t.hoverSoft)))
      .on_click(onClick)
      .child(
        h_flex()
          .w_full()
          .items_center()
          .gap(7)
          .child(accountAvatar(label, isActive ? t.accent : t.raised, isActive ? t.accentText : t.text, 22))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1)
              .child(
                h_flex()
                  .w_full()
                  .items_center()
                  .gap(5)
                  .child(div().min_w(0).truncate().text_size(12).font_weight(600).text_color(t.text).child(label))
                  .when(Boolean(acct.plan), (el) => el.child(
                    div().flex_none().px(4).py(1).rounded(4).bg(t.raised).border(1).border_color(t.border)
                      .text_size(9).font_weight(600).text_color(t.muted).child(String(acct.plan)),
                  )),
              )
              .child(div().truncate().text_size(10).font_family(MONO).text_color(t.muted).child(email)),
          )
          .child(
            div()
              .flex_none()
              .text_size(10)
              .font_weight(600)
              .text_color(isActive ? t.accent : t.dim)
              .child(busy ? "Switching" : isActive ? "Default" : "Switch"),
          ),
      )
      .child(v_flex().w_full().gap(2).children(windows.map(([lbl, w]) => this.renderMeterRow(t, lbl, w))));
  }

  renderPopup() {
    const t = tokens();
    const s = this.accountState;
    const claudeList = s.accounts ?? [];
    const codexList = s.codex?.accounts ?? [];
    const showCodex = codexList.length > 1 || codexList.some((c) => c.email || c.usage);
    const models = s.models ?? [];

    return v_flex()
      .id("studio-account-popup")
      .size_full()
      .bg(t.raised)
      .border(1)
      .border_color(t.border)
      .rounded(12)
      .overflow_hidden()
      .track_focus(this.popupHandle)
      .tab_index(0)
      .on_key_down((e) => {
        if (e.key === "escape" && props()?.overlay) closeOverlay(props().overlay);
      })
      .child(
        h_flex()
          .h(38)
          .flex_none()
          .px(12)
          .items_center()
          .justify_between()
          .bg(t.surface)
          .border_b(1)
          .border_color(t.border)
          .child(div().text_size(13).font_weight(700).text_color(t.text).child("Accounts & Quotas"))
          .child(
            h_flex()
              .id("sb-pop-refresh")
              .h(22)
              .px(7)
              .gap(4)
              .flex_none()
              .items_center()
              .rounded(6)
              .cursor_pointer()
              .bg(t.raised)
              .border(1)
              .border_color(t.border)
              .hover((h) => h.bg(t.hoverSoft))
              .tooltip("Refresh quota data")
              .on_click((_e, later) => this.pollAccounts(later, true))
              .child(refreshIcon(t.muted))
              .child(div().text_size(10).font_weight(600).text_color(t.muted).child(this.readingAccounts ? "Refreshing" : "Refresh")),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .p(10)
          .gap(8)
          .overflow_y_scroll()
          .when(Boolean(s.error), (el) => el.child(
            v_flex()
              .p(10)
              .gap(6)
              .rounded(9)
              .bg(t.dark ? "#3B1D27" : "#FEF2F2")
              .border(1)
              .border_color(t.dark ? "#5C2738" : "#FECACA")
              .child(div().text_size(11).font_weight(600).text_color(t.blocked).child(s.error))
              .child(div().text_size(10).text_color(t.muted).child("Run cca ls in a terminal to inspect local accounts.")),
          ))
          .when(claudeList.length > 0, (el) => el
            .child(div().text_size(10).font_weight(600).text_color(t.dim).child("Claude accounts (click to set default)"))
            .children(claudeList.map((a) => this.renderAccountCard(
              t,
              a,
              "claude",
              a.name === (s.globalDefault || "default"),
              (_e, later) => this.selectClaudeAccount(a.name, later),
            ))))
          .when(!claudeList.length && !s.error, (el) => el.child(
            div().py(14).flex().items_center().justify_center().text_size(11).text_color(t.muted)
              .child(this.readingAccounts ? "Loading account quotas…" : "No accounts available"),
          ))
          .when(showCodex, (el) => el
            .child(div().pt(2).text_size(10).font_weight(600).text_color(t.dim).child("Codex accounts"))
            .children(codexList.map((c) => this.renderAccountCard(
              t,
              c,
              "codex",
              c.name === (s.codex?.active || "default"),
              (_e, later) => this.selectCodexAccount(c.name, later),
            ))))
          .when(models.length > 0, (el) => el
            .child(div().pt(2).text_size(10).font_weight(600).text_color(t.dim).child("Custom commands (click to open pane)"))
            .children(models.map((m) => h_flex()
              .id(`sb-pop-model-${m.name}`)
              .w_full()
              .h(32)
              .px(9)
              .gap(8)
              .flex_none()
              .items_center()
              .rounded(8)
              .cursor_pointer()
              .bg(t.surface)
              .border(1)
              .border_color(t.border)
              .hover((h) => h.bg(t.hoverSoft))
              .on_click(() => this.startModelInPane(m))
              .child(accountAvatar(accountLabel(m), t.raised, t.text, 18))
              .child(div().flex_1().min_w(0).truncate().text_size(11).font_weight(600).text_color(t.text).child(accountLabel(m)))
              .child(div().flex_none().text_size(10).text_color(t.accent).child("Launch"))))),
      )
      .child(
        v_flex()
          .flex_none()
          .p(10)
          .gap(6)
          .bg(t.surface)
          .border_t(1)
          .border_color(t.border)
          .when(Boolean(this.actionMsg), (el) => el.child(
            div().truncate().text_size(10).font_weight(500)
              .text_color(this.actionMsg.err ? t.blocked : t.done)
              .child(this.actionMsg.text),
          ))
          .when(this.addingOpen && Boolean(this.addInput), (el) => el.child(
            h_flex()
              .w_full()
              .gap(6)
              .items_center()
              .child(
                Input.new(this.addInput)
                  .h(26)
                  .flex_1()
                  .min_w(0)
                  .px(8)
                  .rounded(7)
                  .border(1)
                  .border_color(t.accent)
                  .bg(t.raised)
                  .text_size(11)
                  .font_family(MONO)
                  .text_color(t.text),
              )
              .child(
                h_flex()
                  .id("sb-pop-add-ok")
                  .h(26)
                  .px(9)
                  .flex_none()
                  .items_center()
                  .rounded(7)
                  .cursor_pointer()
                  .bg(t.accent)
                  .on_click((_e, later) => this.submitAddAccount(later))
                  .child(div().text_size(11).font_weight(600).text_color(t.accentText).child(this.addingBusy ? "…" : "Create")),
              ),
          ))
          .child(
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .child(
                h_flex()
                  .id("sb-pop-add-toggle")
                  .h(24)
                  .px(8)
                  .gap(5)
                  .flex_none()
                  .items_center()
                  .rounded(6)
                  .cursor_pointer()
                  .bg(t.raised)
                  .border(1)
                  .border_color(t.border)
                  .hover((h) => h.bg(t.hoverSoft))
                  .on_click((_e, later) => this.toggleAddAccount(later))
                  .child(div().text_size(11).font_weight(600).text_color(t.text).child(this.addingOpen ? "Close" : "+ Add account")),
              )
              .child(div().text_size(10).text_color(t.dim).child("New sessions · Esc to close")),
          ),
      );
  }

  render(cx) {
    if (!this.isCheck && this.role !== "popup" && this.role !== "session-menu") {
      this.reconcileNativeRenames(spaces(), panes());
    }
    if (this.role === "session-menu") return this.renderSessionMenu();
    if (this.role === "popup") return this.renderPopup();
    if (this.role === "spaces-popup") {
      this.consumeRenameRequest("popup", cx);
      return this.renderSpacesPopup();
    }
    if (this.role === "spaces-rail") {
      this.consumeRenameRequest("rail", cx);
      return this.renderSpacesRail();
    }
    return this.renderBar();
  }
}
