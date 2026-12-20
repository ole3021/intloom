import { type Drawing, icon, node, path, point, text } from "./drawing.ts";

export function records({ compact, t, svg }: Drawing) {
  const title = t(
    "Starting a subscription from a snapshot",
    "从快照开始订阅后续事件",
  );
  const description = t(
    "One SQLite transaction updates history and current records. A snapshot includes the state, revision and cursor. The client follows events after that cursor and reads the result separately by Run ID.",
    "同一个 SQLite 事务更新历史和当前记录。快照包含状态、修订号和游标。客户端从游标之后继续接收事件，按 Run ID 单独读取结果。",
  );
  const event = t("Commit, answer or file receipt", "步骤提交、回答或文件回执");
  const transaction = t("One SQLite transaction", "同一个 SQLite 事务");
  const snapshot = t("Snapshot", "快照");
  const state = t("State + revision + cursor", "状态、修订号和游标");
  const history = t("History", "历史");
  const facts = t("Ordered events and details", "按顺序记录的事件与详情");
  const past = t("Recorded events", "已记录的事件");
  const live = t("Follow new events", "订阅后续事件");
  const result = t("Look up the result", "单独读取任务结果");
  const mid = compact ? 168 : 360;
  const y = compact ? 356 : 268;
  const gap = compact ? 43 : 95;
  const timeline = [
    text(mid - gap * 1.8, y - 31, past, "sub", "middle"),
    text(mid + gap * 1.8, y - 31, live, "sub", "middle"),
    path(`M${mid - 3 * gap} ${y}H${mid}`, "wire"),
    path(`M${mid} ${y}h${gap * 3.5}`, "pass"),
    ...[-3, -2, -1, 1, 2, 3].map((i) => point(mid + gap * i, y)),
    `<path d="M${mid} ${y - 33}v50" stroke="#1ed63b" stroke-width="2"/>`,
    `<rect x="${mid - 6}" y="${y - 6}" width="12" height="12" class="highlight"/>`,
    text(mid, y + 42, t("Snapshot cursor", "快照游标"), "key", "middle"),
  ];
  if (compact) {
    return svg(
      478,
      title,
      description,
      icon("file", 29, 29),
      text(52, 35, event, "body"),
      path("M29 47V68"),
      icon("records", 29, 86, true),
      text(52, 92, transaction, "focus"),
      path("M29 104V244", "wire"),
      path("M29 156H52"),
      path("M29 244H52"),
      node(55, 120, 265, snapshot, state, "eye"),
      node(55, 208, 265, history, facts, "clock"),
      ...timeline,
      text(16, 451, "Run ID", "mono"),
      path("M84 445H120"),
      text(134, 451, result),
    );
  }
  return svg(
    398,
    title,
    description,
    icon("file", 36, 39),
    text(62, 45, event),
    path("M358 39H416"),
    icon("records", 444, 39, true),
    text(467, 45, transaction, "focus"),
    path("M546 63V80H176V102"),
    path("M546 80V102"),
    node(22, 105, 308, snapshot, state, "eye"),
    node(390, 105, 308, history, facts, "clock"),
    path("M176 177V198H360V226", "guide"),
    ...timeline,
    icon("terminal", 139, 358),
    text(168, 364, "Run ID", "mono"),
    path("M251 358H317"),
    text(341, 364, result, "label"),
  );
}
