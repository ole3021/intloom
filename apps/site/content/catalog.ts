import type { LoomListing } from "../config/catalog.ts";
import site from "../package.json" with { type: "json" };

export const catalogCopy = {
  en: {
    title: "Loom index",
    intro: "Check inputs, outputs and model requirements.",
    search: "Search Looms and packages",
    preview: `Source examples / ${site.version} preview`,
    detail: "Loom details",
    empty: "No matching Looms",
    reset: "Clear search",
    previous: "Previous",
    next: "Next",
    close: "Close",
    input: "Input",
    output: "Output",
    model: "Model",
    required: "Model required",
    optional: "No model needed",
    packageName: "Package name",
    guide: "Read the guide",
  },
  zh: {
    title: "Loom 目录",
    intro: "选择 Loom，查看输入、交付物和模型要求。",
    search: "搜索 Loom 或包名",
    preview: `源码示例 / ${site.version} 预览`,
    detail: "Loom 详情",
    empty: "没有匹配的 Loom",
    reset: "清空搜索",
    previous: "上一个",
    next: "下一个",
    close: "关闭",
    input: "输入",
    output: "交付物",
    model: "模型",
    required: "需配置模型",
    optional: "无需模型",
    packageName: "包名",
    guide: "阅读指南",
  },
} as const;

type Language = keyof typeof catalogCopy;

export function modelLabel(item: LoomListing, lang: Language) {
  const t = catalogCopy[lang];
  return item.requiresModel ? t.required : t.optional;
}

export function catalogText(item: LoomListing, lang: Language): string {
  return [
    ...item.components,
    item.summary[lang],
    item.input[lang],
    item.output[lang],
    modelLabel(item, lang),
    item.id,
    item.packageName,
  ]
    .join(" ")
    .trim();
}
