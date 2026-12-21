# 检查源码：check {#check}

`intloom dev check` 检查声明、类型、依赖、组件定义和资源，保留已有的 `dist/`。修改入口或增加步骤时，可以先用它定位问题。

## 在哪里执行？ {#directory}

在包含 `loom.yaml` 和 `package.json` 的源码目录中执行：

```sh
intloom dev check
```

也可以从上一级目录指定路径。要让脚本读取诊断，加上 `--json`：

```sh
intloom dev check ./my-greeting --json
```

检查会加载编译后的模块，模块顶层代码会在两个独立进程中执行。请只检查可信代码，把网络访问和文件操作放在业务函数内。

## 怎样读诊断？ {#diagnostics}

成功时 `result.passed` 为 `true`。检查失败时，从 `result.issues` 的第一项开始看：

1. `file` 相对 `projectDir`，`line` 和 `column` 从 1 开始。配置字段的位置可以看 `path`。
2. 结合 `code`、`message` 和可选的 `suggestion` 修复问题。例如，改了 `main.ts` 的文件名，也要改 `loom.yaml` 中的 `entry`。
3. 重新检查，确认后续问题是否仍然存在。命令本身无法执行时，查看顶层的 `error`。

检查不会主动调用你的业务函数。要验证 `Ada` 得到的问候，继续[构建](/zh/docs/cli/dev/build)并[运行本地版本](/zh/docs/cli/dev/run)。检查范围详见[构建参考](/zh/docs/reference/build)。
