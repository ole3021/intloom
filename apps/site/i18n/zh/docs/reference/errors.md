# 运行时错误与校验问题 {#errors}

Kernel 将失败转换为 `LoomError`，对外提供可序列化的错误记录。Loom 作者可以直接抛出普通 `Error`。根据 `type` 判断错误类别，再从 `details` 定位问题。

## 错误记录 {#fields}

| 字段 | 约定 |
| --- | --- |
| `type` | 必填，取值见下表 |
| `message` | 非空的失败原因说明 |
| `info?` | 纯文本的修正建议 |
| `details?` | JSON 对象，提供 `stage`、`tool`、`issues` 等补充信息 |
| `cause?` | 可获得的原始错误摘要，包含 `name` 和可选的 `message` |

原始异常对象存在于抛出错误的进程。跨进程时请读取记录字段，不要依赖调用栈、`instanceof` 或特定语言的错误消息。

## 错误类别 {#types}

| `type` | 常见原因和检查方向 |
| --- | --- |
| `load` | 软件包、模块或定义缺失或不兼容，检查选中的构建 |
| `validation` | 请求、数据结构或步骤结果无效，检查字段和发生阶段 |
| `execution` | 业务回调抛出异常、模型调用失败或操作系统拒绝操作 |
| `authorization` | 访问被拒绝，例如 Agent 请求了未声明的工具 |
| `cancelled` | 执行已取消，核对已经产生的影响 |
| `internal` | 框架内部操作失败，保留版本、任务编号和相关历史 |

## 定位失败原因 {#issues}

Schema 不匹配时，`details.issues[]` 中可以有 `code`、`path` 和 `message`。例如 `path` 为 `["files", 0]` 时，问题在第一个文件。自定义校验函数直接抛出异常可能产生 `execution`。文件重名时的 `details.code: "EEXIST"` 是系统错误码，与错误类别分开记录。

Run 失败或取消时存在 `RunOutcome.error`。业务拒绝可以正常结束，并通过 `RunOutcome.value` 交付结论。这个值中名为 `error` 的字段不会改变 Run 状态。回答校验未通过时，原问题还可以继续更正。参阅[错误处理](/zh/docs/develop/errors)、[运行状态](/zh/docs/reference/state)和[构建诊断](/zh/docs/reference/build#diagnostics)。

历史可能保留输入、错误和之前的尝试。请勿在错误消息里写入密钥或原始材料。
