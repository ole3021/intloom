# package.json：软件包与依赖 {#package}

源码根目录的 npm 包配置 `package.json` 定义包标识、依赖和公开元数据。Compiler 据此生成交付包的 `package.json`。工作台显示名称和入口位置由 [loom.yaml](/zh/docs/reference/loom-yaml) 中的 Loom 声明指定。

## 最小包配置 {#fields}

```json
{
  "name": "@example/my-greeting",
  "version": "0.1.0",
  "type": "module",
  "private": true,
  "description": "Receive a greeting using the name you supply.",
  "dependencies": { "@intloom/loom-sdk": "^0.9.0" }
}
```

[loom init](/zh/docs/cli/dev/init) 为新包写入 `^0.9.0`。这个 npm 版本范围接受从 `0.9.0` 开始、低于 `0.10.0` 的 SDK 稳定版。要复用已有的包配置，请声明与 CLI 所用 SDK 匹配的确切版本或包含它的 npm 版本范围。初始化时无法用 `latest` 标签确认兼容性。

| 字段 | 类型与约束 |
| --- | --- |
| `name` | 可安装的 npm 包名，可带 scope。各段以小写字母或数字开头，后续允许小写字母、数字、点、下划线和连字符。不能使用 Node.js 内置模块名 |
| `version` | 完整、规范的语义版本字符串。它与声明格式号独立 |
| `type` | 必须为 `"module"` |
| `private?` | 布尔值；`true` 阻止 npm 发布，构建时保留 |
| `description?` | 面向使用者的一句话简介 |
| `dependencies?` | 包名到可安装版本或来源字符串的映射 |
| `devDependencies?` | 仅用于开发的工具和类型，不写入交付包 |

可提供 `license`、`author`、`repository`、`homepage`、`keywords`、`bugs` 和 `engines`。同一个对象中的重复属性会被诊断，包括嵌套对象。构建包的导出由 Compiler 生成。

## 依赖应该放在哪里？ {#dependencies}

交付的 JavaScript 或类型声明只要有一方引用某个包，就把它放在 `dependencies`。例如，公开类型引用 `CodeContext`，即使导入使用了 `import type`，使用者仍需能解析 SDK。仅在开发时使用的 `@intloom/cli` 放在 `devDependencies`。使用全局 CLI 可以省略这一项。

声明 `@types/node` 后 Compiler 会启用相应类型。只在实现中用到时可以作为开发依赖，交付声明需要它时应作为正式依赖。可从 `@intloom/loom-sdk/zod` 导入 SDK 配套的 Zod。

## 安装约束 {#limits}

不支持 `peerDependencies`、`peerDependenciesMeta` 和 `optionalDependencies`。交付依赖不能指向本地文件、目录或 `workspace:` 等仅在开发环境有意义的来源。支持可安装的版本、范围、标签、npm 别名和远程 URL。

Compiler 检查直接导入的依赖及适用的版本范围。标签、远程 URL 和传递依赖仍需通过[独立安装](/zh/docs/develop/distribution#consumer)验证。包内模块之间使用相对导入，避免按自身包名导入。
