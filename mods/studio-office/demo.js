// 预览截图与演示模式使用的虚构中文会话数据（props().demo）：不包含任何真实姓名、目录或工单。
const MIN = 60 * 1000;
const ROWS = [
  ["s-lin",   "cloud-billing",    "云账单",   "kimi",   "needs",   "重构支付对账脚本", "确认将迁移脚本应用到预发环境？", 14, "是否现在将对账表索引迁移应用到预发环境？"],
  ["s-chen",  "starmap-gateway",  "星图网关", "codex",  "approve", "发布 v2.4 热修复", "允许发布 v2.4.1 补丁版本？", 3, "热修复构建已完成，是否现在发布 v2.4.1？"],
  ["s-su",    "cloud-billing",    "云账单",   "claude", "working", "拆分鉴权中间件",   "", 22, "已将令牌校验抽离为统一中间件。"],
  ["s-zhou",  "cloud-billing",    "云账单",   "kimi",   "working", "补全单元测试",     "", 9,  "会话存储模块还剩 2 个边界用例待稳定。"],
  ["s-tang",  "starmap-gateway",  "星图网关", "claude", "working", "整理发布说明",     "", 8,  "已按网关、鉴权、监控三个模块归类变更。"],
  ["s-wu",    "lingxi-assistant", "灵犀助手", "kimi",   "working", "优化首屏冷启动",   "", 41, "首屏冷启动耗时已降至 1.2 秒。"],
  ["s-xu",    "aurora-render",    "极光渲染", "codex",  "working", "优化瓦片缓存策略", "", 5,  "已按缩放层级实现 LRU 瓦片缓存。"],
  ["s-lu",    "lingxi-assistant", "灵犀助手", "claude", "done",    "升级核心依赖包",   "全部检查已通过", 2, "依赖升级完成，CI 全部检查通过。"],
  ["s-shen",  "cloud-billing",    "云账单",   "claude", "done",    "起草对账接口文档", "接口文档草稿已就绪", 19, "对账接口文档草稿已完成，等待评审。"],
  ["s-zhao",  "starmap-gateway",  "星图网关", "claude", "idle",    "清理过期变更日志", "", 33, "本周变更日志已全部整理归档。"],
];

export function demoItems(now = Date.now()) {
  return ROWS.map(([id, slug, space, agent, state, title, message, mins, last]) => {
    const group = state === "needs" || state === "approve" ? "attention" : state === "done" || state === "idle" ? "done" : "working";
    return {
      sessionId: id, ackKey: id, group, bucket: group === "attention" ? "wait" : group === "done" ? "done" : "working",
      raw: { agent, waitingFor: state === "approve" ? "permission prompt" : state === "needs" ? "reply" : null, cwd: `/demo/${slug}`, name: title },
      viewed: state === "idle", title, topic: title, message, answer: group === "attention" ? message : null, lastSentence: last,
      terminal: null, spot: { repo: space, label: space }, since: now - mins * MIN, sortDate: now - mins * MIN,
      steps: [], pages: [], extraPRs: [], counts: null, where: {}, background: { total: 0 },
    };
  });
}

/** 预览模式打开时要聚焦的演示会话 ID，不存在则返回 null。 */
export function demoFocus(id) {
  return typeof id === "string" && ROWS.some(([sessionId]) => sessionId === id) ? id : null;
}

export function demoModel(now = Date.now()) {
  const items = demoItems(now);
  const attention = items.filter((i) => i.group === "attention");
  const working = items.filter((i) => i.group === "working");
  const done = items.filter((i) => i.group === "done");
  return { attention, working, done, counts: { attention: attention.length, working: working.length, done: done.length } };
}
