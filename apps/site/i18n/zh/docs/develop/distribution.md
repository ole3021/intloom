# 打包和分发 Loom {#distribution}

交给使用者的是经过验证的构建包。它应当包含运行所需的代码、声明、说明和资源，并能在没有源码目录的环境里安装。先在本机生成压缩包，就可以检查这些条件。

## 检查实际打包内容 {#pack}

在问候示例的源码目录执行：

```sh
intloom loom build
npm pack ./dist --json
```

第二条命令会在当前位置生成 `.tgz`。从返回的数组中读取 `filename` 和 `files`。默认包名和版本对应 `example-my-greeting-0.1.0.tgz`。打包本身不会上传文件。

核对归档文件清单与 `dist/loom.json` 中的 `artifact.files`，另加 `loom.json` 本身。检查 README、Skill 参考资料和模板。源码映射包含相应的 TypeScript 源码，也要检查是否误带密钥或私有资料。

## 在独立目录安装 {#consumer}

在源码工程和工作区之外新建一个空目录。进入该目录，把下面的示例路径换成压缩包的实际绝对路径：

```sh
npm init -y
npm install /absolute/path/example-my-greeting-0.1.0.tgz
```

如果打包的是[双入口问候示例](/zh/docs/develop/entry#operations)，检查具名导出并分别运行两项操作：

```sh
node --input-type=module -e "import { greet, check } from '@example/my-greeting'; console.log(greet.kind, check.kind)"
intloom run ./node_modules/@example/my-greeting --entry greet --field nickname=Ada --json
intloom run ./node_modules/@example/my-greeting --entry check --field nickname=Ada --json
```

根据每份回执执行 `intloom wait RUN_ID --json`，预期分别得到问候语和昵称检查结果。单入口时用 `node --input-type=module -e "import loom from '@example/my-greeting'; console.log(loom.kind)"` 打印 `kind`，选择对应的命令运行：

| 打印的值 | 运行命令 |
| --- | --- |
| `code`，沿用[初始入口](/zh/docs/develop/first-loom) | `intloom run ./node_modules/@example/my-greeting --prompt Ada --json` |
| `entry`，已[改成必填昵称](/zh/docs/develop/entry) | `intloom run ./node_modules/@example/my-greeting --field nickname=Ada --json` |

读取 [result](/zh/docs/cli/commands/result)，确认得到 `Hello, Ada!`。独立安装可以帮助你发现只在开发目录里才找得到的依赖。

如果还向其他 TypeScript 项目提供类型，请从这个独立目录导入公开类型，用严格的 NodeNext 配置检查。项目专用 Loom 需要按 [intloom.json](/zh/docs/reference/intloom-json) 启用后再运行。

## 交给使用者 {#share}

一并提供包名、准确版本、适用的 Intloom 版本、安装方式和使用说明。对接收方说明所需模型、外部服务、工作目录和可能写出的文件。分享目录时要保留完整构建和依赖安装说明。

`loom init` 创建的包默认 `private: true`，构建会保留它，不能直接发布。Intloom CLI 没有发布命令。公开发布需要另外确认权限、版本和发布范围。有关消费入口和资源限制，见[构建产物](/zh/docs/reference/artifact)。
