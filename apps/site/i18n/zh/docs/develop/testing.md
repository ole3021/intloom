# 测试 Loom {#testing}

先把「结果正确」写成可以核对的事实，再选择测试方法。对于会议纪要，既要确认日期和承诺没有被误读，也要确认复核没通过时确实没有交付文件。

## 从不依赖模型的检查开始 {#rules}

给输入、格式化和命名规则准备固定样本。仓库里的 Meeting Notes 测试会检查原文只能来自一个位置、复核结论不能自相矛盾、Markdown 特殊字符正确转义，以及文件名中的保留字符得到处理。

如果你刚下载了 Intloom 源码，请先核对[仓库要求的 Node.js 和 Bun 版本](/zh/docs/maintainers/development)。在仓库根目录安装依赖，构建 SDK，再运行示例测试：

```sh
bun install --frozen-lockfile
bun run --cwd packages/loom-sdk build
bun run --cwd examples/meeting-notes test
```

这四项测试都应该通过。以上命令只适用于 Intloom 源码仓库。

开发自己的 Loom 时，可以先把计算、排版等纯函数单独测试。对带转换的 Schema，既检查哪些原始输入能通过，也检查转换后的值。

有多项操作时，用 `--entry ID` 分别启动，逐一核对 JSON 中的 `result.outcome`。如果声明了 `defaultEntry`，再省略 `--entry` 运行一次，核对 `result.outcome.entryId`。指定未知 ID 时应报错且不创建 Run。测试项目专用 Loom 时，在同一个 Intloom 项目中，用另一项操作检查上一项的输出。重复写入，再试一次无效值，核对实际文件或存储值。确认另一个项目使用独立的数据。这个[项目专用 Loom 示例](/zh/skills/loom-develop/references/verification#test-a-project-only-loom)无需模型即可运行。

## 用固定回复走完分支 {#branches}

沿用[周一例会的原文](/zh/docs/guide/run#input)和[设计时定下的验收标准](/zh/docs/develop/design#acceptance)。让测试用的模型服务先返回一份写着「会上已决定周五交稿」的初稿，再让复核回复指出原文没有确认日期，修订稿改为「周五交稿待确认」。检查 `revise` 是否收到了这条意见，以及保存的文件里是否已经改正。

换用不同的回复和原文，逐一核对执行记录和成果：

| 条件 | 应该观察到什么 |
| --- | --- |
| 读取到空文件 | 只执行 `prepare`，没有模型请求或正式文件 |
| 初稿通过 | `review` 后进入 `save`，没有 `revise` |
| 初稿未通过，修改后通过 | 执行 `revise`、`recheck`，文件内容来自修订稿 |
| 两次都未通过 | 正常结束，返回问题清单，没有正式文件 |
| 复核回复经一次格式纠正后仍不符合 Schema | 任务失败，历史中可看到同一次智能体执行中的两次请求 |

## 检查模型是否读懂了原文 {#quality}

用固定回复可以自动检查执行了哪些步骤、保存了哪一稿。要评价模型的判断，请选用获准使用的真实模型，用同一份原文运行几次，再逐份对照原文人工核对：

- **已经答应的事**：陈负责联系客户，周三前回复大家。写成「陈周三前交稿」就改变了承诺的内容。
- **还在商量的事**：林建议周五交第一稿，日期还要确认。只检查纪要里有没有「周五」，无法判断它是否保留了这层意思。

分别记录遗漏了哪些约定、把哪些建议写成了承诺，再比较这两类错误出现的次数。通过复核的纪要也要检查。

## 用最新构建验证实际运行 {#run}

先在 Loom 源码目录准备好 `input.json`。问候示例的[初始版本](/zh/docs/develop/first-loom)使用 `{"prompt":"Ada"}`。如果已经[改成必填昵称](/zh/docs/develop/entry)，就用 `{"nickname":"Ada"}`。

```sh
intloom loom build
intloom loom info ./dist --inputs
intloom run ./dist --input-file input.json --json
```

每一步成功后再继续。用回执里的 `runId` 替换 `RUN_ID`，在任务结束后查看执行记录和结果：

```sh
intloom history RUN_ID --json
intloom result RUN_ID --json
```

两个版本都应该返回 `Hello, Ada!`。再用一个无效输入验证错误信息，例如把必填昵称写成空字符串。需要文件的任务还要读取实际内容，不能只数文件个数。

准备分发时，对照[开发最佳实践](/zh/docs/develop/practices)检查设计，再做[独立安装验证](/zh/docs/develop/distribution#consumer)。记录版本、输入、预期和实际结果，标明哪些服务用了模拟数据。
