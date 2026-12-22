# 创建 Loom 包：dev init {#init}

`intloom dev init [DIR]` 创建 Loom 源码文件。初始版本使用 Code，输入名字即可得到问候，不需要模型。默认创建独立 Loom，加 `--project` 创建需要在项目中启用的 Loom。

## 指定目录和包名 {#name}

```sh
intloom dev init ./my-greeting --name @example/my-greeting
```

`./my-greeting` 可以是新目录或已有目录。省略目录或传入 `.` 时使用当前目录。`@example/my-greeting` 是软件包名称。省略 `--name` 时沿用已有包名或使用目录名。请使用有效的 npm 包名，避开保留名称和 Node.js 内置模块名。

在已有仓库执行 `intloom dev init . --project` 会保留 Git 元数据、许可证、已有 README 和其他文件。如果 `package.json` 满足[包要求](/zh/docs/loom-authoring/references/package#packagejson)，在 `dependencies` 中声明了兼容的 `@intloom/loom-sdk`，且包名与显式指定的名称一致，就会原样复用。包配置冲突或已存在 `loom.yaml`、`loom.json` 或 `main.ts` 时，在写入前就会停止。

此处的 `--project` 不带参数，用于设置 `usage: project`。用 `intloom init` [初始化单独的工作项目](/zh/docs/reference/intloom-json#init)。加上 `--json`，成功时可以读取 `projectDir` 和 `result.name`。

## 创建了哪些文件？ {#files}

| 文件 | 接下来可以修改什么 |
| --- | --- |
| `package.json` | 包名、版本、简介和依赖，初始为 `private: true` |
| `loom.yaml` | 工作台显示的名称、用途和入口位置 |
| `main.ts` | 根据 `prompt` 生成问候的逻辑 |
| `README.md` | 写给使用者的输入方法和预期结果 |

`dev init` 不会安装依赖或启动本地服务。进入目录，安装声明的 SDK，再[检查项目](/zh/docs/cli/dev/check)：

```sh
cd my-greeting
npm install
intloom dev check
```

这里创建的是 Loom 源码包。需要让多个 Loom 在同一个工作项目内运行时，另见 [intloom.json](/zh/docs/reference/intloom-json)。
