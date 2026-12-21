# Intloom 的整体架构 {#architecture}

Loom SDK 定义作者可以声明什么。Compiler 把声明和实现构建成可安装的软件包。Kernel 选择构建、执行任务并记录结果。开发者和使用者可以通过 CLI 完成这些操作。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-architecture-compact.svg" width="336" height="498" />
    <img src="../diagrams/internals-architecture.svg" width="720" height="442" alt="Compiler 把 SDK 定义、TypeScript 和资源构建成 Loom 包。Kernel 选用本地构建或已安装的 npm 包，管理执行进程、模型、工具和记录，并向 CLI 提供进度与结果。" />
  </picture>
</figure>

## 业务规则由谁决定？ {#roles}

Meeting Notes 自己定义允许的输入、区分提议与决定的方法，以及初稿满足什么条件才能保存。这些规则随 Loom 一起分发。Kernel 能识别各个组件、执行顺序和输入输出约定。至于会议上是否真的确认了一个日期，要由 Loom 判断。

Compiler 和 Kernel 通过 SDK 提供的同一套规则读取选中的导出。两者分别创建实际可执行的函数和 Schema 对象。[编译后的清单](/zh/docs/reference/artifact)描述了加载时应该找到的内容。

## 谁负责运行中的任务？ {#host}

终端工作台和命令行脚本都是本地 Kernel 服务的客户端。同一时刻，一个数据目录只允许一个宿主负责调度。关闭终端后，服务可以继续运行任务。之后使用相同数据目录的客户端，可以按 Run ID 打开原任务。

`runtime.json` 帮助客户端找到服务。SQLite 的所有权记录决定哪个宿主可以调度。服务使用经核验的 Kernel 和依赖副本，更新 CLI 时该副本保持不变。

[升级计划](/zh/docs/cli/commands/kernel#upgrade)使用独立的控制协议。候选进程先加载代码，等旧宿主释放所有权后才能打开数据库、执行系统迁移并开始调度。客户端不能自动切换到更旧的 Kernel。

应用也可以调用 `openKernel()` 直接托管 Kernel。此时由应用负责宿主的生命周期，并在使用结束时关闭它。关闭嵌入式宿主会取消活跃任务。两种方式共用相同的操作约定。Studio 尚未提供运行任务的界面。

## 进程之间如何分工？ {#processes}

Kernel 管理调度、存储、模型访问和取消。受管理的 Node.js 进程加载 Loom 并执行作者代码。通过服务连接调用模型时，另有独立进程负责与模型服务通信。进程分离便于宿主管理执行过程，本机代码仍拥有当前用户的权限。

接下来了解[从源码构建到选中安装包的过程](/zh/docs/internals/loading)。宿主接口见 [Kernel 维护指南](/zh/packages/kernel/README)。
