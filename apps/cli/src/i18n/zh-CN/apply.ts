import type { apply as english } from "../en/apply.ts";

export const apply: typeof english = {
  title: (model) => `将 ${model} 用于哪些任务？`,
  scope: "保存范围",
  targets: { global: "全局", loom: "仅此 Loom", project: "当前项目" },
  switch: "按 Enter 切换至全局",
  shared: "其他未单独配置的 Loom 和项目也会使用。",
  project: "影响此项目内所有 Loom。其他成员需要在本机配置同 ID 的连接。",
  blocked: "已有局部覆盖，请切回原范围或恢复继承",
  current: "已在使用",
  keep: "保留",
  unchanged: "请选择要修改的用途或返回",
  changed: "设置已变化，请核对当前配置并重新选择。",
  confirm: "确认应用",
  short: (count) => `s 应用 ${count} 项`,
  action: (count, more, confirm) =>
    `s 应用到 ${count} 项${confirm ? " · 需确认" : more ? "并继续" : "并返回"}`,
  saved: (list, target) => `已应用到${list} · ${target}`,
  separator: "、",
};
