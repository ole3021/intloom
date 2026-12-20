# context.process.run() 与 ProcessReceipt {#process}

`context.process.run(input: ProcessInput): Promise<ProcessReceipt>` 启动一条本机命令。Kernel 直接传递参数数组，不经过 shell，忽略标准输入。适用于无需交互的命令。

## ProcessInput {#input}

| 字段 | 类型与行为 |
| --- | --- |
| `command` | 非空的可执行文件名或路径 |
| `args` | 必填，`readonly string[]`。没有参数时传 `[]` |
| `cwd` | 必填，工作目录。相对路径从 `context.workDir` 解析 |
| `timeoutMs?` | 正整数，单位为毫秒。省略时不设置命令超时计时器 |
| `maxOutputBytes?` | 正整数，默认 1,048,576 字节，标准输出和标准错误共用 |
| `env?` | `Record<string, string>`，在命令环境上添加或覆盖变量 |

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const result = await context.process.run({
      command: "node",
      args: ["--version"],
      cwd: context.workDir,
      timeoutMs: 5000,
    });
    if (result.status !== "exited" || result.exitCode !== 0 || result.truncated)
      throw new Error("Could not read the Node.js version.");
    return result.stdout.trim();
  },
});
```

命令的搜索路径中必须能找到 `node`。每个参数占一个数组元素。shell 运算符、重定向符和通配符都会按原文传递。

## ProcessReceipt {#receipt}

| 字段 | 含义 |
| --- | --- |
| `status` | `exited`、`launch-failed`、`timed-out` 或 `signaled` |
| `exitCode`、`signal` | 数字退出码或 `null`；信号名或 `null` |
| `stdout`、`stderr` | 捕获的 UTF-8 文字 |
| `truncated` | 两路输出合计是否超过字节上限 |
| `command`、`args`、`cwd` | 可执行文件、参数列表和解析后的工作目录 |
| `startedAt`、`durationMs` | ISO 开始时间和耗时毫秒数 |
| `error?` | 可获得的启动错误消息 |

`exited` 包括非零退出码，要结合退出码判断。参数无效、输出包含无效 UTF-8 或任务被取消时，Promise 可能被拒绝。`truncated` 为真时，不能把收到的部分文字当成完整结果。

## 权限和生命周期 {#access}

命令拥有本地账户的权限。Kernel 会跟踪命令进程组并负责清理，不应依赖后台子进程在命令结束后继续运行。请在代码中限定可执行文件和参数。参阅[安全说明](/zh/docs/guide/security)和[响应取消](/zh/docs/develop/errors#cancel)。
