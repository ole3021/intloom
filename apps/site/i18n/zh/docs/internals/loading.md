# Loom 的构建与加载 {#loading}

一次构建会生成可执行模块和描述这些模块的清单。Kernel 只读取清单，就能展示需要的输入和模型。任务启动后，再加载实际定义，核对它们是否与选中的构建一致。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-loading-compact.svg" width="336" height="540" />
    <img src="../diagrams/internals-loading.svg" width="720" height="415" alt="Compiler 先加载编译后的模块，读取入口选中的定义，再加载组装好的包，核对定义和文件。Kernel 保留构建及依赖。预览只读清单，执行时加载保留的模块。" />
  </picture>
</figure>

## 为什么要加载两次？ {#inspection}

构建 Meeting Notes 时，Compiler 首先需要知道入口到底选中了哪些 Agent 和 Skill。只列出源码目录也会找到没有参与工作的定义。Compiler 加载编译后的模块，读取选中的 Workflow，收集它引用的 Skill 目录和模型要求。

第二次加载从已经组装好的软件包出发，按包内引用找到相应模块。Compiler 将读到的定义和文件与预期逐项核对。这样可以发现包内引用缺失，或两次加载得到不同定义等问题。[check 和 build](/zh/docs/reference/build) 都执行这两次检查，模块顶层代码在两个进程中都会运行。

## 怎样区分两份安装？ {#identity}

包名和版本标识一次发布。即使版本号没变，修改源码后重新构建也可能改变 `buildId`，因为它覆盖了清单和交付文件。即使包本身没有改变，实际解析的依赖树不同也可能改变 `installationId`。

Kernel 核验并保留选中的构建和运行依赖。后续续跑需要这份安装副本。在相同的本地实际路径重新构建时，新的构建可以继续使用该 Loom 的[业务存储](/zh/docs/reference/storage#scope)，已经提交的任务仍使用原来的代码。

## 不同版本使用哪份数据？ {#versions}

受管版本共用设置和 Loom Store。导入 npm 全局安装时保留原数据标识。指定确切版本运行时，默认版本不变。项目的依赖和数据仍独立管理。

Kernel 将 Store 已应用的迁移和目标版本的有序列表比对。仍可续跑的旧任务会阻止转换。处理完这些任务后，Kernel 在副本上转换并校验，再一起提交新 Store 和默认版本。校验失败时，原数据仍然有效。参阅[迁移要求](/zh/docs/reference/storage#scope)。

## 预览能告诉你什么？ {#preview}

Meeting Notes 的清单说明可以提供文字或一个文件，需要 `default` 和 `reasoning` 两种模型用途。工作台无需调用业务函数，就能根据这些提示准备控件。可执行的校验规则，例如复核结论与问题清单是否一致，要在执行期间检查。

`run ./dist` 使用已有的构建。准备失败后，原来的 `dist/` 可能还在。先核对[构建结果](/zh/docs/cli/dev/build#output)，再[提交任务](/zh/docs/internals/execution)。
