import type { common as english } from "../en/common.ts";
export const common: typeof english = {
  status: "状态",
  defaultOperation: "默认",
  delivered: "已交付",
  noDelivery: "未记录交付文件",
  incompatible: (name, version) =>
    `${name}@${version} 与当前 Kernel 不兼容，package.json 缺少 loom 字段。`,
  cause: "原因",
  node: "Intloom CLI 需要 Node.js 26.4.0 或更高版本。",
  terminal: (name) =>
    `请在交互终端使用，或用 ${name} run --help 查看脚本调用方式。`,
  launch: (name) =>
    "无法打开终端工作台，请检查原生依赖和 Node FFI 支持。使用 " +
    name +
    " --help 查看命令。",
  target: "请指定一个 Run ID、构建目录、已安装包名或项目目录。",
  projectRequired:
    "项目专用 Loom 需要选择项目。请先用 intloom project add 启用此构建产物，再按包名选择 Loom 并用 --project DIR 指定项目。",
  projectEffort:
    "静态预览无法检查推理强度。请在项目中启用此构建产物，再用 intloom loom info NAME --project DIR --entry ID 配合 --effort 或 --step-effort 检查。",
  stopped: "Kernel 已停止，请在服务面板启动。",
  discoveryBusy: "查找 Kernel 服务时数据库繁忙，请稍后重试。",
  startupBusy: "启动 Kernel 服务时数据库繁忙。",
  operationBusy: "Kernel 处理请求时数据库繁忙。",
  storeBusy: "Loom 存储数据库繁忙。",
  changed: "Kernel 实例已变更，请重新查看活动任务后再操作。",
  missing: (id) => `找不到 Run · ${id}`,
  unknown: "未收到提交回执，请先检查任务列表，避免重复提交。",
  file: (state) => `无法打开已记录的文件 · ${state}`,
  restart: "原 Kernel 已停止，新实例未能启动。",
  stopUnknown: "未能确认停服结果，当前无法查询 Kernel 状态。",
  stopLost: "停服回执丢失。Kernel 已停止，请核对各项任务的结果。",
  stopReplaced: "停服回执丢失。当前正在运行另一个 Kernel 实例。",
  stopActive: "未能确认停服结果。原 Kernel 仍在运行。",
  disconnected: "连接中断，正在重新连接同一数据目录…",
  pending: "等待回答",
  paused: "Workflow 已暂停",
  migrationBlocked:
    "请先完成或取消未结束的 Run。对于可续跑的失败任务，请续跑或明确放弃续跑，再迁移共享存储。",
  migrationFailed: "共享存储迁移失败。原数据和默认版本保持不变。",
  migrationRequired:
    "需要迁移共享存储。已安装的独立 Loom 请用 loom use NAME@VERSION，本地构建产物或项目专用 Loom 请用 loom migrate TARGET。",
  migrating: "正在迁移共享存储，请等迁移完成后重试。",
  storeIncompatible:
    "此版本与当前共享存储不兼容，请选择包含全部已应用迁移的版本。",
  interrupted: "Run 已中断",
};
