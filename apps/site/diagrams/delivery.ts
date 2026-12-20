import { type Drawing, icon, path, rect, text } from "./drawing.ts";

export function delivery({ compact, t, svg }: Drawing) {
  const title = t("What the Run result contains", "Run 结果包含哪些内容");
  const description = t(
    "Kernel records the validated return value and confirmed writes separately. It cleans up, checks declared paths, then commits the result and ended status. Clients can inspect value, files and outputs independently.",
    "Kernel 分别记录通过校验的返回值和确认的写入。收尾时清理资源、检查声明路径，再提交结果和结束状态。客户端可分别查看业务值、文件回执和输出检查。",
  );
  const inputs = [
    [
      "source",
      t("Validated return", "通过校验的返回值"),
      t("Entry or terminal step", "来自入口或终止步骤"),
    ],
    [
      "file",
      t("Confirmed writes", "已确认的写入"),
      t("Recorded during execution", "执行期间登记写入回执"),
    ],
  ] as const;
  const fields = [
    ["value", t("Business value", "业务返回值")],
    ["files", t("Latest receipt per path", "每个路径的最新回执")],
    ["outputs", t("Declared path checks", "声明路径检查")],
  ] as const;
  const finalize = t("Finalize", "收尾");
  const check = t("Clean up and check paths", "清理资源，检查声明路径");
  const commit = t("Commit result and ended status", "提交结果和结束状态");
  const result = t("Run result", "任务结果");
  if (compact) {
    return svg(
      478,
      title,
      description,
      ...inputs.map(([symbol, name, detail], i) => {
        const y = 30 + i * 71;
        return [
          icon(symbol, 54, y),
          text(79, y + 5, name, "label"),
          text(79, y + 28, detail, "sub"),
          path(`M37 ${y}H20`, "wire"),
        ].join("\n");
      }),
      path("M20 30V187H44"),
      icon("layers", 65, 187),
      text(91, 193, finalize, "label"),
      text(52, 219, check, "sub"),
      path("M169 232V259", "pass"),
      rect(15, 262, 306, 198, true),
      icon("records", 39, 289, true),
      text(61, 295, result, "focus"),
      text(29, 321, commit, "sub"),
      ...fields.map(([key, description], i) => {
        const y = 360 + 35 * i;
        return `${text(29, y, key, "key")}\n${text(112, y, description)}`;
      }),
    );
  }
  return svg(
    356,
    title,
    description,
    ...inputs.map(([symbol, name, detail], i) => {
      const y = 48 + 85 * i;
      return [
        icon(symbol, 73, y),
        text(97, y + 6, name, "label"),
        text(97, y + 33, detail, "sub"),
        path(`M48 ${y}H26`, "wire"),
      ].join("\n");
    }),
    path("M26 48V249H58"),
    icon("layers", 82, 249),
    text(109, 255, finalize, "label"),
    text(70, 285, check, "sub"),
    path("M213 249H365V174H393", "pass"),
    rect(396, 24, 302, 308, true),
    icon("records", 427, 56, true),
    text(455, 62, result, "focus"),
    text(416, 90, commit, "sub"),
    ...fields.map(([key, description], i) => {
      const y = 139 + 70 * i;
      return `${text(416, y, key, "key")}\n${text(416, y + 25, description)}`;
    }),
  );
}
