import { type Drawing, icon, node, path, rect, text } from "./drawing.ts";

export function models({ compact, t, svg }: Drawing) {
  const title = t(
    "Model rounds in one Agent Execution",
    "一次 Agent 执行中的多轮模型调用",
  );
  const description = t(
    "The Agent position and user settings determine the model and effort. Tool results go back to the model within the same Agent Execution. The Agent returns the final text unless a result schema requires JSON parsing and validation.",
    "根据 Agent 位置和用户设置选择模型与推理强度。工具结果在同一次 Agent 执行中发回模型。Agent 默认返回最终回复的文字；声明了结果 Schema 时，执行进程会解析并校验 JSON。",
  );
  const settings = t("Agent position + settings", "Agent 位置与用户设置");
  const plan = t("Model and reasoning effort", "确定模型和推理强度");
  const instructions = t("Instructions + Skills", "指令与 Skill 正文");
  const prompt = t("Prompt and result format", "准备提示与结果格式");
  const provider = t("Model provider", "模型服务");
  const tools = t("Prompt + available tools", "提示与可用工具定义");
  const call = t("Tool request", "工具请求");
  const validate = t("Check inputs, run Code", "校验参数，执行 Code");
  const result = t("Tool result", "工具结果");
  const reply = t("Final answer", "最终回复");
  const plain = t("Return text by default", "默认返回文字");
  const structured = t("Schema: validate JSON", "有 Schema 时校验 JSON");
  const usage = t("Conclusion + reported usage", "执行结论与已知用量");
  const execution = t("One Agent Execution", "同一次 Agent 执行");
  if (compact) {
    return svg(
      552,
      title,
      description,
      icon("model", 29, 37),
      text(52, 32, settings, "label"),
      text(52, 55, plan, "sub"),
      icon("file", 29, 97),
      text(52, 92, instructions, "label"),
      text(52, 115, prompt, "sub"),
      path("M168 128V151"),
      node(51, 154, 234, provider, tools, "model", true),
      path("M51 190H22V318H48"),
      node(51, 282, 234, call, validate, "source"),
      path("M168 282V229", "pass"),
      text(181, 260, result, "sub"),
      path("M285 190H314V419H288"),
      rect(51, 373, 234, 93),
      text(65, 401, reply, "label"),
      text(65, 427, plain, "sub"),
      text(65, 448, structured, "sub"),
      path("M168 466V483"),
      text(168, 505, execution, "key", "middle"),
      text(168, 531, usage, "body", "middle"),
    );
  }
  return svg(
    426,
    title,
    description,
    node(22, 22, 324, settings, plan, "model"),
    node(374, 22, 324, instructions, prompt, "file"),
    path("M184 94V115H536V94", "wire"),
    path("M360 115V135"),
    node(212, 138, 296, provider, tools, "model", true),
    path("M212 174H94Q72 174 72 196V267"),
    text(126, 160, call, "sub", "middle"),
    node(22, 270, 300, t("Code tool", "Code 工具"), validate, "source"),
    path("M268 270V213", "pass"),
    text(250, 245, result, "sub", "end"),
    path("M508 174H626Q648 174 648 196V267"),
    text(591, 160, reply, "sub", "middle"),
    node(398, 270, 300, plain, structured, "check"),
    path("M548 342V368"),
    icon("records", 41, 390),
    text(68, 396, execution, "key"),
    text(548, 396, usage, "body", "middle"),
  );
}
