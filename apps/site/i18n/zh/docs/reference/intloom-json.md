# intloom.json：项目配置 {#project}

`intloom.json` 位于使用 Loom 的项目根目录。它启用 `usage: project` 的 Loom，限制可用版本，并可保存项目的模型选择。开发一个独立 Loom 无需这个文件。

## 文件结构 {#fields}

下面假定 `@example/project-loom` 是一个已经安装的项目专用包。请替换成实际包名和可接受的版本范围。

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

| 字段 | 约束 |
| --- | --- |
| `schemaVersion` | 必填，字符串 `"0.6"` |
| `looms` | 必填，包名到 npm 语义版本范围的映射。可用确切版本、范围或 `*` |
| `models?` | 项目内按用途保存的模型选择，优先于全局同名用途。见[模型参考](/zh/docs/reference/models#selection) |

`*` 不会自动接受预发布版本。`latest`、文件路径和 URL 不能用作这里的版本范围。只读取明确指定的根目录，不向父目录寻找配置。`package.json` 不能替代 `intloom.json`。

## 如何选择安装版本？ {#resolve}

1. 先检查 `looms` 是否启用了这个名称。要优先使用项目安装，请同时在项目的 `package.json` 中将它列为 `dependencies`，按 npm 的规则安装。
2. Kernel 按 Node.js 的依赖查找规则选择项目依赖，包括提升到上层的安装。单独放在开发依赖或 peer 依赖中不能作为本地安装声明，同名可选依赖也不受支持。
3. 没有项目安装时，可以使用兼容的全局项目包。已损坏或版本不符的本地安装会报错。非版本形式的 npm 依赖要求真实的本地安装。
4. 实际版本必须同时满足 `looms` 和适用的 npm 依赖范围。项目选择不会自动安装软件包。

## 查询和运行 {#run}

```sh
intloom loom list --project ./my-project
intloom loom info @example/project-loom --project ./my-project
intloom run --package @example/project-loom --project ./my-project --input-file input.json
```

项目根目录就是这次任务的工作目录，不能另外指定 `--work-dir`。项目必须在 Kernel 数据目录之外。`config model ... --project DIR` 会修改项目共享选择，请先核对影响范围。参阅 [config 命令](/zh/docs/cli/commands/config#scope)。
