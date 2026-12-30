import type { LoomListing } from "../config/catalog.ts";

export const catalogCopy = {
  en: {
    title: "Loom index",
    intro:
      "Choose a Loom to see what to provide, what you get and what you need.",
    search: "Search tasks, operations or packages",
    packages: "Loom",
    detail: "Loom details",
    empty: "No matching Looms",
    reset: "Clear search",
    previous: "Previous",
    next: "Next",
    close: "Close",
    example: "Repository example",
    overview: "Overview",
    setup: "Setup",
    cases: "Cases",
    count: (n: number) => `${n} ${n === 1 ? "case" : "cases"}`,
    input: "Input",
    output: "Output",
    operations: "What you can do",
    how: "How it works",
    start: "Get started",
    trial: "Try the example",
    copy: "Copy command",
    guide: "Read the guide",
    englishGuide: "Read the guide",
    requirements: "Requirements",
    usage: "Usage",
    model: "Model",
    network: "Network",
    required: "Model required",
    optional: "No model needed",
    depends: "Depends on the operation",
    technical: "Technical details",
    packageName: "Package name",
    source: "Source",
    related: "Related cases",
  },
  zh: {
    title: "Loom 目录",
    intro: "选择 Loom，查看输入、交付物和运行要求。",
    search: "搜索用途、操作或包名",
    packages: "Loom",
    detail: "Loom 详情",
    empty: "没有匹配的 Loom",
    reset: "清空搜索",
    previous: "上一个",
    next: "下一个",
    close: "关闭",
    example: "仓库示例",
    overview: "用途与操作",
    setup: "开始使用",
    cases: "相关案例",
    count: (n: number) => `${n} 篇案例`,
    input: "输入",
    output: "交付物",
    operations: "可以做什么",
    how: "如何完成",
    start: "开始使用",
    trial: "试用示例",
    copy: "复制命令",
    guide: "阅读指南",
    englishGuide: "阅读指南（英文）",
    requirements: "运行要求",
    usage: "运行方式",
    model: "模型",
    network: "联网",
    required: "需配置模型",
    optional: "无需模型",
    depends: "按操作而定",
    technical: "技术详情",
    packageName: "包名",
    source: "源码",
    related: "相关案例",
  },
} as const;

type Language = keyof typeof catalogCopy;

export function modelLabel(
  item: Pick<LoomListing, "requiresModel" | "model">,
  lang: Language,
) {
  const t = catalogCopy[lang];
  if (item.requiresModel === undefined) return t.depends;
  return item.model?.[lang] ?? (item.requiresModel ? t.required : t.optional);
}

export function catalogText(item: LoomListing, lang: Language): string {
  return [
    ...item.components,
    item.summary[lang],
    item.fit?.[lang],
    item.input[lang],
    item.output[lang],
    item.requirements[lang],
    modelLabel(item, lang),
    item.network?.[lang],
    ...(item.operations ?? []).flatMap((op) => [
      op.entryId,
      op.name[lang],
      op.description[lang],
      op.requiresModel !== undefined && modelLabel(op, lang),
      op.network?.[lang],
    ]),
    item.id,
    item.packageName,
  ]
    .filter(Boolean)
    .join(" ");
}
