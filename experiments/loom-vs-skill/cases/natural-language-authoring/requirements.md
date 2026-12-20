# 自然语言能力描述

原始需求：从输入 vendors（id、monthly、setup、secure）、seats、budget、securityRequired，生成推荐最低年度成本合规供应商的 JSON 与 Markdown 报告。列出每个供应商的成本、风险、税未计、合成数据说明和来源 ID；无合规供应商时明确拒绝推荐。

## 本次作者明确的操作语义

- `monthly` 为每席位每月价格，`setup` 为一次性部署成本；价格使用同一货币单位。
- 第一年年度成本 = `monthly × seats × 12 + setup`，四舍五入保留两位小数。
- `budget` 为第一年年度预算；总成本不超预算，且在 `securityRequired` 为 true 时 `secure` 必须为 true，才是合规候选。
- 从合规候选中选年度成本最低者。同价时按供应商 ID 排序，以便确定性复现。
- 不合规供应商仍出现在明细中，并说明超预算或安全要求未满足。安全非强制时，缺少安全条件仍列为风险。
- 供应商 ID 是输入资料的来源 ID；不声称已进行外部供应商调查。
- JSON 的 `status` 为 `recommended` 或 `rejected`；拒绝时 `recommendedId` 为 null，并给出原因。
- 始终交付 `report.json` 和 `report.md`；两者均说明数据是合成实验数据，税费未计入。交付是决策演示，不代表实际采购建议。
- 输入必须给出全部字段；seats 为正整数，价格和预算非负，供应商 ID 非空且不重复。

这些解释是作者对自然语言歧义作出的本次实验假设，不是 Compiler 推断出的事实。生产使用需要专业能力提供者确认。

## 验收

使用独立固定样例核对年度成本、排序、安全过滤、预算过滤、拒绝推荐和风险说明。分别通过 Kernel 与通用外部 executor 执行同一个编译包，比较 JSON 及两个交付文件。不把 Compiler 成功等同于业务正确。
