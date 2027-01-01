export const picker = {
  all: "全部连接",
  filter: "c 连接",
  current: "✓ 当前",
  same: "同型号",
  repair: "修复原连接",
  capabilities: {
    json: "JSON",
    tools: "工具调用",
    toolsWithJson: "工具与 JSON 同用",
    reasoning: "推理",
  },
  supported: "支持",
  unsupported: "不支持",
  unknown: "未知",
  manual: "手填模型 ID · 调用权限待核对",
} satisfies typeof import("../en/picker.ts").picker;
