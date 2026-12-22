# 运行本地构建：run ./dist {#local}

在独立 Loom 的源码目录执行 `intloom run ./dist`，可以用本机服务运行刚构建的软件包。它读取 `dist/` 中已有的内容，每次改完源码都需要重新构建。

## 运行问候示例 {#greeting}

先在 `main.ts` 中实现[问候示例](/zh/docs/develop/first-loom#init)。构建后，在 `my-greeting` 目录内运行：

```sh
intloom loom info ./dist --inputs
intloom run ./dist --prompt Ada --json
```

第一行查看入口输入，第二行启动任务。把回执中的 `runId` 填入下面的命令：

```sh
intloom wait RUN_ID --timeout 30 --json
```

结果就绪后，`result.outcome.value` 应为 `"Hello, Ada!"`。如果还是 `not-ready`，查看 `result.reason`，用 `intloom state RUN_ID` 查看进度。新建的 Loom 读取 `prompt`，官网的 Hello Loom 使用 `nickname`，两者的输入不同。

## 查看运行环境 {#environment}

`intloom ./dist` 可以先在工作台中查看本地版本。需要模型的 Loom 可以在启动前配置。工作目录用来放业务材料和成果，构建目录存放程序；可以用 `--work-dir DIR` 为这一次指定已有工作目录。

原位置重新构建可能沿用这个 Loom 之前保存的数据。要验证全新的使用环境，可以为测试选用单独的 `--data-dir DIR`，后续所有查询也用这个目录。

## 测试项目专用 Loom {#project}

用 `intloom loom init . --usage project --name @example/notes` 创建源码工程。安装依赖，把 `main.ts` 中的占位代码替换为[问候示例](/zh/docs/develop/first-loom#init)，然后构建。用单独的 Intloom 项目验证：

```sh
intloom loom info ./dist --json
mkdir ../playground
intloom project init ../playground
intloom project add ./dist --project ../playground
intloom project status --project ../playground
intloom run --package @example/notes --project ../playground --prompt Ada --json
intloom wait RUN_ID --json
```

第一条命令可以在启用之前预览构建。初始包只有一个入口。验证[多入口 Loom](/zh/docs/develop/entry#operations) 时，在提交命令加上 `--entry ID` 并改用该入口的输入。涉及已有路径时先核对再确认。

在原位置重新构建成功后，启动新任务，对照构建回执检查 `result.outcome.buildId`。构建失败可能保留原有的 `dist/`，即使目录还在也要先处理错误。更多验证方法见[测试 Loom](/zh/docs/develop/testing)。

`intloom run --source DIR --wait` 先构建源码，再等待完成或需要处理的情况。构建失败即停止提交，即使已有 `dist/`。`usage: project` 需要加 `--project ROOT`，并事先用 `project add` 绑定同一份 `dist/`。运行不会初始化项目或更改绑定。`--wait` 与 `wait RUN_ID` 使用相同的原因和退出码。`intloom runs --project ROOT` 按真实项目目录筛选。
