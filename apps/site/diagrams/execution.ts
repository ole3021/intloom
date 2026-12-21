import {
  type Drawing,
  icon,
  node,
  path,
  point,
  rect,
  text,
} from "./drawing.ts";

export function execution({ compact, t, svg }: Drawing) {
  const title = t("Run admission and step commits", "Run 受理与步骤提交");
  const description = t(
    "Kernel checks the installation, models and directory before issuing a receipt and Run ID. Invalid input can end the Run with zero EXEs. Each Code or Agent invocation gets one EXE. The step must finish output processing and routing before it can commit.",
    "Kernel 核对安装、模型和工作目录，受理后生成回执和 Run ID。输入错误时，任务可能在第一条 EXE 产生前就结束。Workflow 每次调用步骤组件产生一条 EXE，完成输出转换和路由选择后才能提交步骤。",
  );
  const request = t("Request", "执行请求");
  const input = t("ID · Loom · JSON", "编号 · Loom · JSON");
  const check = t("Check requirements", "检查运行条件");
  const requirements = t(
    "Build · models · directory",
    "安装 · 模型 · 工作目录",
  );
  const admit = t("Run accepted", "受理 Run");
  const receipt = t("Receipt + Run ID", "回执和 Run ID");
  const parse = t(
    "Parse input and apply the adapter",
    "解析输入，执行入口适配",
  );
  const steps = [
    t("Prepare", "准备输入"),
    t("Invoke", "调用组件"),
    t("Transform & route", "转换并选择路由"),
    t("Commit", "提交步骤"),
  ];
  const next = t("Next step", "下一步");
  const finish = t(compact ? "Finalize" : "Finalize the Run", "任务收尾");
  const outcome = t(compact ? "Read result" : "Read the result", "读取结果");
  const empty = t("Input error: 0 EXEs", "输入错误：0 条 EXE");

  if (compact) {
    return svg(
      556,
      title,
      description,
      point(31, 35),
      text(54, 32, request, "label"),
      text(54, 55, input, "sub"),
      path("M31 42V85"),
      point(31, 95),
      text(54, 93, check, "label"),
      text(54, 116, requirements, "sub"),
      path("M31 102V147"),
      rect(15, 150, 306, 72, true),
      icon("check", 36, 173, true),
      text(57, 179, admit, "focus"),
      text(57, 204, receipt, "body"),
      text(305, 204, "preparing", "mono", "end"),
      path("M31 222V253"),
      point(31, 263),
      text(
        54,
        259,
        t("Parse input, adapt for entry", "解析输入，执行入口适配"),
        "label",
      ),
      text(54, 282, empty, "sub"),
      path("M31 270V491", "optional"),
      path("M38 263H43V324H68"),
      ...steps.map((step, i) => {
        const y = 324 + i * 42;
        return [
          point(78, y),
          text(98, y + 6, step, "label"),
          i < 3 ? path(`M78 ${y + 7}V${y + 32}`) : "",
        ].join("\n");
      }),
      text(185, 372, t("1 EXE", "1 条 EXE"), "key"),
      path(
        "M85 450Q92 450 92 461Q92 472 104 472H267Q287 472 287 452V344Q287 324 267 324H181",
        "optional",
      ),
      text(267, 451, next, "sub", "end"),
      path("M78 457V491"),
      rect(15, 494, 306, 46),
      text(29, 523, finish, "body"),
      path("M131 517H182"),
      text(203, 523, outcome, "body"),
    );
  }
  return svg(
    440,
    title,
    description,
    node(22, 22, 172, request, input, "terminal"),
    path("M194 58H230"),
    node(233, 22, 228, check, requirements),
    path("M461 58H497"),
    node(500, 22, 198, admit, receipt, "check", true),
    path("M599 94V144H135V178"),
    text(135, 131, parse),
    text(581, 131, "preparing", "mono", "end"),
    rect(69, 181, 629, 165),
    text(89, 210, t("Each Workflow step", "每个 Workflow 步骤"), "label"),
    text(
      678,
      210,
      t("1 EXE per invocation", "每次调用 1 条 EXE"),
      "key",
      "end",
    ),
    path("M135 144H34V394H229", "optional"),
    text(47, 381, empty, "sub"),
    ...steps.map((step, i) => {
      const x = 135 + i * 147;
      return [
        point(x, 264),
        text(x, 247, step, "body", "middle"),
        i < 3 ? path(`M${x + 7} 264H${x + 137}`) : "",
      ].join("\n");
    }),
    path("M576 271V307Q576 323 560 323H151Q135 323 135 307V274", "optional"),
    text(355, 310, next, "sub", "middle"),
    path("M583 264H643Q665 264 665 286V367"),
    rect(232, 370, 466, 48),
    text(253, 400, finish, "label"),
    path("M426 394H486"),
    text(511, 400, outcome, "label"),
  );
}
