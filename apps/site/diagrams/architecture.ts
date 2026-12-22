import { type Drawing, icon, node, path, rect, text } from "./drawing.ts";

export function architecture({ compact, t, svg }: Drawing) {
  const title = t("Building and running a Loom", "Loom 的构建与运行");
  const description = t(
    "Compiler builds the Loom from SDK definitions, TypeScript and resources. Kernel selects a local build or an installed npm package, manages execution, models, tools and records, and reports progress and results to the CLI.",
    "Compiler 把 SDK 定义、TypeScript 和资源构建成 Loom 包。Kernel 选用本地构建或已安装的 npm 包，管理执行进程、模型、工具和记录，并向 CLI 提供进度与结果。",
  );
  const source = t(compact ? "Loom" : "Loom source", "Loom 源码");
  const files = t("SDK · TS · files", "SDK · TS · 资源");
  const verify = t("Build & verify", "编译与核验");
  const local = t("Local", "本地构建");
  const installed = t("Installed", "已安装");
  const run = t("Run", "运行");
  const submit = t("Submit Run", "提交 Run");
  const services = [
    [
      t("Execution", "执行进程"),
      t("Code or Agent", "调用 Code 或 Agent"),
      "process",
      t("Execution", "执行进程"),
      t("process", "调用组件"),
    ],
    [
      t("Models & tools", "模型与工具"),
      t("Called on demand", "按需调用"),
      "model",
      t("Models", "模型与工具"),
      t("& tools", "按需调用"),
    ],
    [
      t("Run records", "运行记录"),
      t("State, history, result", "状态、历史与结果"),
      "records",
      t("Run", "运行记录"),
      t("records", "状态与结果"),
    ],
  ] as const;

  if (compact) {
    return svg(
      498,
      title,
      description,
      text(16, 30, "01", "key"),
      text(49, 30, t("Build", "构建"), "label"),
      text(320, 30, "intloom loom build", "mono", "end"),
      node(14, 48, 144, source, files, "source"),
      path("M158 84H179"),
      node(182, 48, 140, "Compiler", verify, "layers"),
      path("M252 120V147"),
      node(182, 150, 140, "dist/", local, "folder"),
      path("M182 186H161", "optional"),
      node(14, 150, 144, "npm", installed, "box"),
      path("M86 222V238H252V222", "wire"),
      path("M252 238V273"),
      text(16, 263, "02", "key"),
      text(49, 263, run, "label"),
      text(238, 262, t("Select build", "选择构建"), "sub", "end"),
      node(14, 276, 76, "CLI", t("Client", "客户端")),
      node(199, 276, 123, "Kernel", t("Admit Run", "受理 Run"), "chip", true),
      path("M90 306H196"),
      text(144, 296, submit, "sub", "middle"),
      path("M199 320H93"),
      text(144, 341, t("Run result", "进度与结果"), "sub", "middle"),
      path("M260 348V373H64M260 373H272", "wire"),
      ...services.map(([, , symbol, name, detail], i) => {
        const x = 64 + i * 104;
        return [
          path(`M${x} 373V392`),
          rect(x - 48, 395, 96, 88),
          icon(symbol, x, 416),
          text(x, 447, name, "body", "middle"),
          text(x, 469, detail, "sub", "middle"),
        ].join("\n");
      }),
    );
  }
  return svg(
    442,
    title,
    description,
    text(22, 32, "01", "key"),
    text(58, 32, t("Build", "构建"), "label"),
    text(135, 32, "intloom loom build", "mono"),
    node(22, 52, 178, source, files, "source"),
    path("M200 88H285"),
    node(288, 52, 146, "Compiler", verify, "layers"),
    path("M434 88H459"),
    node(462, 52, 105, "dist/", local, "folder"),
    path("M567 88H592", "optional"),
    node(595, 52, 103, "npm", installed, "box"),
    text(
      698,
      32,
      t("Optional: publish & install", "可选：发布并安装"),
      "sub",
      "end",
    ),
    path("M515 124V156H647V124", "wire"),
    path("M515 156V202"),
    text(533, 183, t("Select one build", "选择一份构建"), "sub"),
    text(22, 181, "02", "key"),
    text(58, 181, run, "label"),
    node(
      22,
      205,
      178,
      "CLI",
      t("Workspace or shell", "工作台或命令行"),
      "terminal",
    ),
    path("M200 231H392"),
    text(297, 219, submit, "sub", "middle"),
    path("M395 251H203"),
    text(297, 275, t("Progress and result", "进度与结果"), "sub", "middle"),
    node(
      395,
      205,
      240,
      "Kernel",
      t("Verify, admit, schedule", "核验安装、受理与调度"),
      "chip",
      true,
    ),
    path("M515 277V315M126 315H594", "wire"),
    ...services.map(([name, detail, symbol], i) => {
      const x = 22 + i * 234;
      return `${path(`M${x + 104} 315V344`)}\n${node(x, 347, 208, name, detail, symbol)}`;
    }),
  );
}
