# 构建可运行的软件包：loom build {#build}

`intloom loom build` 将 Loom 的源码和资源整理成可以安装的软件包，成功后替换源码目录里的整个 `dist/`。请把需要保留的文件放在其他位置。

## 构建当前 Loom {#command}

```sh
intloom loom build --json
```

`intloom loom build` 检查声明、TypeScript、依赖、组件和资源，成功后替换 `dist/`。准备失败时保留原有构建。在上一级目录运行 `intloom loom build ./my-greeting`。检查会以本机权限导入模块，请仅构建可信源码。

## 核对输出 {#output}

成功时 `result.built` 为 `true`，`result.outputDir` 是绝对路径，`result.manifest` 是构建清单。打开 `dist/`，检查以下内容：

- `package.json` 和 `loom.json` 中的包名、版本和入口是否符合预期。
- 入口对应的 JavaScript、类型声明、源码映射以及需要的资源和 Skill 是否齐全。
- 随包提供的说明是否仍能指导用户完成任务。

构建不会发布软件包。源码工程中的 `private: true` 也会保留。交付前的安装验证见[分发 Loom](/zh/docs/develop/distribution)。

## 构建失败时 {#failure}

准备阶段失败会保留旧输出。先检查 `result.issues`，避免把上次构建的结果当成本次修改的验证。若出现 `OUTPUT_RESTORE_FAILED`，按诊断中的路径找到原目录备份。

成功结果里的 `warnings` 可能提示清理临时文件遇到问题。核对提示和输出位置后，可以[运行刚构建的版本](/zh/docs/cli/dev/run)。
