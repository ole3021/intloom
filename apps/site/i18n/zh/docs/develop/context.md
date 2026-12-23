# 用 Context 访问运行环境 {#context}

要读取用户选择的文件、取得任务开始时间或响应取消，可以使用 `fn` 的第二个参数 `context`。Intloom 在每次执行 Code 时提供它。你无需在 Loom 中自己启动 Kernel。

## 用同一个时间确定纪要日期 {#time}

一场会议的纪要可能在午夜前开始整理，第二天才保存。如果保存时再取当前日期，文件名可能与任务开始时的日期不同。Meeting Notes 在准备步骤读取 `context.startedAt`，按 `context.runtime.timeZone` 取得当地日期，并把日期传给保存步骤。

可以先用下面的入口核对这几项信息：

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn(_, context) {
    context.signal.throwIfAborted();
    return {
      startedAt: context.startedAt,
      timeZone: context.runtime.timeZone,
      version: context.loom.version,
    };
  },
});
```

`startedAt` 是本次任务最初开始的时间，续跑时不变。如果原文另有会议日期，请单独保留它，别用任务日期替代。

## 按用途选择位置 {#locations}

| 内容 | 推荐做法 |
| --- | --- |
| 用户选择的原文 | 按入口约定取到路径，再用 `context.fs.read` 读取 |
| 中间转换文件 | 放在 `context.tempDir` 下，能续跑时保留，正常完成、取消、永久失败或放弃续跑后清理 |
| 要交付的纪要 | 用 `context.fs.write` 写入工作目录，指定 `deliver: true` |
| 当前任务要保留的业务数据 | 使用 `context.storage` 的默认范围 |
| 经用户同意长期保留的偏好 | 明确选用 `{ scope: "loom" }`，避免跨任务保存原文 |

不要依赖进程当前目录猜测工作位置。使用外部命令时，通过 `context.process.run` 指定参数和工作位置；发起支持取消的网络请求时，传递 `context.signal`。

## 不同回调能拿到什么？ {#access}

Agent 的动态指令可以读取本次 `prompt` 和任务信息。步骤转换只接收数据和步骤视图。需要访问文件或请使用者决定时，安排 Code 步骤，或在适合按需调用时提供 Code 工具。

详见 [Context 字段](/zh/docs/reference/context)、[文件操作](/zh/docs/reference/fs)、[外部命令](/zh/docs/reference/process)和[数据存储](/zh/docs/reference/storage)。
