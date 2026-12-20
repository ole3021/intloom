# 模型用途与推理强度 {#models}

`modelPurpose` 为 Agent 选择对应的模型配置。`modelOptions.reasoningEffort` 给这个模型提供推理强度建议。实际连接、模型和指定强度由使用者选择。

## 用途与模型选择 {#selection}

`agent()` 接受三种用途：`default` 用于一般任务，`reasoning` 用于分析和规划，`coding` 用于软件开发。省略时选择 `default`。同一个 Agent 在不同步骤中可以使用不同强度建议，用途保持不变。

使用服务连接时，每个用途对应一个模型引用，结构如下：

```json
{
  "type": "openai_api_key",
  "instance": "work",
  "model": "gpt-5.4",
  "options": { "reasoningEffort": "medium" }
}
```

`type` 指定服务模板，`instance` 指向已有连接，`model` 指定已启用的模型。引用里没有凭据。省略 `options.reasoningEffort` 表示自动选择，设为 `null` 表示交给服务决定。

独立 Loom 或项目的设置按用途覆盖全局设置。Kernel 在受理前检查所有可能需要的用途，包括条件分支中的步骤。缺少配置、授权不可用或模型未启用都可能阻止任务启动。多个用途可以选择同一个模型。

## 强度优先级 {#effort}

对每个 Agent 所在的位置，依次选择第一项适用的设置：

1. 这次任务对指定步骤的临时选择，其次是对整次任务的临时选择。
2. 当前模型引用上保存的指定强度或服务默认值。
3. Step 建议，其次是 Agent 建议。
4. 由服务决定，请求中省略强度参数。

[CLI](/zh/docs/cli/commands/run#effort) 中的 `@author` 跳过剩余的用户设置，采用作者建议。`@service` 省略参数。显式选择 `none` 会请求名为 `none` 的模型档位。作者建议只接受 `low`、`medium` 和 `high`。

| Meeting Notes 步骤 | 用途 | 作者建议 |
| --- | --- | --- |
| `analyze` | `reasoning` | `low` |
| `draft` | `default` | 未指定 |
| `review` | `reasoning` | `medium` |
| `revise` | `default` | Step 指定 `medium` |
| `recheck` | `reasoning` | Step 指定 `high` |

## 兼容性与记录 {#evidence}

作者建议的档位不受支持或支持情况未知时，系统给出提醒，省略强度参数。使用者明确选择了已知不支持的档位时，任务不能启动。若只是支持情况未知，则提醒后尝试调用。工具或 JSON 能力的兼容性提醒也可能伴随实际调用。

在[生效设置](/zh/docs/cli/commands/config#model)中查看 `effortPlan`，在历史的 `agent-receipt` 中核对实际模型和请求选项。报告的 token 数量另行记录。未报告表示未知，明确报告为零才算零。

旧字段 `thinking` 选择 `reasoning_low` 等用途，找不到相应配置时回退到 `reasoning`。它不提供强度建议。新定义建议分别使用上述两个选项。
