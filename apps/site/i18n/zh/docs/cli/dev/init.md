# 创建 Loom 包：dev init {#init}

`intloom dev init DIR` 在新目录里创建一个可以继续修改的独立 Loom。初始版本使用 Code，输入名字即可得到问候，不需要模型。

## 指定目录和包名 {#name}

```sh
intloom dev init ./my-greeting --name @example/my-greeting
```

`./my-greeting` 是要新建的目录，`@example/my-greeting` 是软件包名称。省略 `--name` 时使用目录名。请使用有效的 npm 包名，避开保留名称和 Node.js 内置模块名。`intloom init` 现在用于[初始化已有项目](/zh/docs/reference/intloom-json#init)。

目标目录必须尚不存在，即使已有目录是空的也不会覆盖。加上 `--json`，成功时可以读取 `projectDir` 和 `result.name`。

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
