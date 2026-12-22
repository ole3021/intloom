# 创建 Loom 包：loom init {#init}

`intloom loom init [DIR]` 创建最小 Code 入口。运行前请替换 `main.ts` 中的占位逻辑；占位入口可以构建，执行时会提示尚未实现。创建项目专用 Loom 时加 `--usage project`。

## 指定目录和包名 {#name}

```sh
intloom loom init ./my-greeting --name @example/my-greeting
```

`./my-greeting` 可以是新目录或已有目录。省略目录或传入 `.` 时使用当前目录。`@example/my-greeting` 是软件包名称。省略 `--name` 时沿用已有包名或使用目录名。请使用有效的 npm 包名，避开保留名称和 Node.js 内置模块名。

在已有仓库执行 `intloom loom init . --usage project` 会保留 Git 元数据、许可证、已有 README 和其他文件。如果 `package.json` 满足[包要求](/zh/docs/loom-authoring/references/package#packagejson)，在 `dependencies` 中声明了兼容的 `@intloom/loom-sdk`，且包名与显式指定的名称一致，就会原样复用。包配置冲突或已存在 `loom.yaml`、`loom.json` 或 `main.ts` 时，在写入前就会停止。

默认使用 `--usage standalone`。指定 `--usage project` 时，CLI 会把 `usage: project` 写入 `loom.yaml`。用 `intloom project init` [初始化 Intloom 项目](/zh/docs/reference/intloom-json#init)，再在其中启用 Loom。`--project DIR` 用于在 `project add` 等命令中选择该项目。加上 `--json`，成功回执包含 `sourceDir` 和 `result.name`。对于项目专用 Loom，`result.usage` 为 `project`。

为兼容已有脚本，Intloom 0.8 仍接受 `dev init`、`dev inspect` 和 `dev build`，JSON 回执中的 `command` 保留原命令名。只有 `dev init` 接受不带值的旧开关 `--project`。新脚本请用 `loom init --usage project`。混用两种写法会在写入文件前报错。

## 创建了哪些文件？ {#files}

| 文件 | 接下来可以修改什么 |
| --- | --- |
| `package.json` | 包名、版本、简介和依赖，初始为 `private: true` |
| `loom.yaml` | 工作台显示的名称、用途和入口位置 |
| `main.ts` | 用自己的业务逻辑替换占位入口 |
| `README.md` | 仅在缺少 README 时生成标题，请补充输入和预期结果 |

安装 SDK，完成入口实现，[预览结构](/zh/docs/cli/dev/inspect)后构建：

```sh
cd my-greeting
npm install
intloom loom inspect
intloom loom build
```

这里创建的是 Loom 源码工程。要在同一个 Intloom 项目中启用多个 Loom，请参阅 [intloom.json](/zh/docs/reference/intloom-json)。
