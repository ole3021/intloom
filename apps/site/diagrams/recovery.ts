import {
  type Drawing,
  icon,
  node,
  path,
  point,
  rect,
  text,
} from "./drawing.ts";

export function recovery({ compact, t, svg }: Drawing) {
  const title = t("Settling an interrupted Run", "中断后的任务收尾与续跑");
  const description = t(
    "The result remains not-ready until the service confirms the old processes have stopped. Kernel checks for cancellation, recorded completion or unfinished work. Only an explicit resume of an eligible Workflow retries a step.",
    "如果无法确认旧进程已停止，结果仍为 not-ready。确认后，Kernel 核对取消请求、已记录的交付和未完成的工作。只有明确请求续跑且 Workflow 符合条件时，才会重试步骤。",
  );
  const interrupted = t("Interrupted Run", "任务中断");
  const stopped = t("Processes stopped?", "旧进程已停止？");
  const unknown = t("Unconfirmed", "无法确认");
  const confirmed = t("Confirmed", "确认已停止");
  const inspect = t("Check existing records", "核对已有记录");
  const outcomes = [
    [t("Cancellation", "已受理取消"), t("Takes priority", "优先按取消收尾")],
    [
      t("Recorded delivery", "已有交付记录"),
      t("Recover the result", "恢复已记录的结果"),
    ],
    [
      t("Unfinished work", "工作未完成"),
      t("May end in failure", "可能按失败收尾"),
    ],
  ] as const;
  const resume = t("Explicit resume", "明确请求续跑");
  const eligible = t("Eligible Workflow only", "仅限符合条件的 Workflow");
  const retry = t("Retry the step", "重新尝试该步骤");
  const attempt = t("Same Run, new EXE", "原 Run，新的 EXE");

  if (compact) {
    return svg(
      562,
      title,
      description,
      icon("clock", 28, 29),
      text(52, 35, interrupted, "label"),
      path("M28 49V74"),
      point(28, 89, "decision"),
      text(53, 82, stopped, "label"),
      path("M40 89V125H176"),
      text(52, 116, unknown, "sub"),
      rect(179, 105, 141, 40),
      text(249, 131, "not-ready", "mono", "middle"),
      path("M28 101V188"),
      text(50, 169, confirmed, "sub"),
      icon("records", 28, 208),
      text(52, 214, inspect, "label"),
      path("M28 229V365", "wire"),
      ...outcomes.map(([name, detail], i) => {
        const y = 259 + 53 * i;
        return [
          path(`M28 ${y}H50`),
          text(65, y - 1, name, "label"),
          text(65, y + 20, detail, "sub"),
        ].join("\n");
      }),
      path("M76 396V423", "optional"),
      icon("terminal", 76, 443),
      text(99, 438, resume, "label"),
      text(99, 461, eligible, "sub"),
      path("M76 462V496", "pass"),
      icon("retry", 76, 515, true),
      text(99, 510, retry, "focus"),
      text(99, 533, attempt, "sub"),
    );
  }
  return svg(
    412,
    title,
    description,
    icon("clock", 37, 55),
    text(63, 61, interrupted, "label"),
    path("M244 55H339"),
    point(354, 55, "decision"),
    text(354, 31, stopped, "label", "middle"),
    path("M366 55H539"),
    text(482, 78, unknown, "sub", "middle"),
    rect(542, 34, 156, 42),
    text(620, 61, "not-ready", "mono", "middle"),
    path("M354 67V116"),
    text(338, 98, confirmed, "sub", "end"),
    icon("records", 254, 139),
    text(279, 145, inspect, "label"),
    path("M354 162V177M126 177H594", "wire"),
    ...outcomes.map(([name, detail], i) => {
      const x = 22 + i * 234;
      return `${path(`M${x + 104} 177V197`)}\n${node(x, 200, 208, name, detail)}`;
    }),
    path("M594 272V314", "optional"),
    node(455, 317, 243, resume, eligible),
    path("M455 353H300", "pass"),
    node(22, 317, 275, retry, attempt, "retry", true),
  );
}
