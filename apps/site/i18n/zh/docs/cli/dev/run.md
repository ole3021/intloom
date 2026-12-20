# 运行本地构建：run ./dist {#local}

在独立 Loom 的源码目录执行 `intloom run ./dist`，可以用本机服务运行刚构建的软件包。它读取 `dist/` 中已有的内容，每次改完源码都需要重新构建。

## 运行初始项目 {#greeting}

完成[构建](/zh/docs/cli/dev/build)后，在 `my-greeting` 目录执行：

```sh
intloom loom info ./dist --inputs
intloom run ./dist --prompt Ada --json
```

第一行查看入口输入，第二行启动任务。把回执中的 `runId` 填入下面的命令：

```sh
intloom result RUN_ID --value --json
```

结果就绪后，`result.outcome.value` 应为 `"Hello, Ada!"`。如果还是 `not-ready`，用 `intloom state RUN_ID` 查看进度。初始项目读取 `prompt`，官网的 Hello Loom 使用 `nickname`，两者的输入不同。

## 查看运行环境 {#environment}

`intloom ./dist` 可以先在工作台中查看本地版本。需要模型的 Loom 可以在启动前配置。工作目录用来放业务材料和成果，构建目录存放程序；可以用 `--work-dir DIR` 为这一次指定已有工作目录。

原位置重新构建可能沿用这个 Loom 之前保存的数据。要验证全新的使用环境，可以为测试选用单独的 `--data-dir DIR`，后续所有查询也用这个目录。

声明了 `usage: project` 的 Loom 需要先安装并在项目中启用，再用 `run --package NAME --project DIR`。更多验证方法见[测试 Loom](/zh/docs/develop/testing)。
