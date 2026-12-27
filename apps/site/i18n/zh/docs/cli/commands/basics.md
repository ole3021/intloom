# 命令的基本用法 {#commands}

在终端里把要做的事写在 `intloom` 后面。例如，`intloom runs` 查看最近的任务，`intloom run` 加上 Loom 和输入则会启动一次新任务。

## 先查帮助 {#help}

```sh
intloom --version
intloom --help
intloom help run
intloom loom info --help
```

前两行查看版本和命令清单，后两行查看具体用法。帮助和版本查询都不会启动本地服务。

用法里的方括号表示可以省略。把 `NAME`、`DIR` 或 `<RUN_ID>` 换成实际的包名、目录或任务编号，输入时省去方括号和尖括号。选项后的 `...` 表示可以重复使用这个选项。

## 从启动到查结果 {#sequence}

如果已经按[快速开始](/zh/docs/guide/quick-start)安装 Hello Loom，可以试试：

```sh
intloom loom info @intloom/hello-loom --inputs
intloom run --package @intloom/hello-loom --field nickname=Ada
```

第二条命令直接显示问候语。想再启动一次后台任务，可以在命令末尾加上 `--detach`。把下面的 `RUN_ID` 换成回执里的任务编号。

```sh
intloom state RUN_ID
intloom result RUN_ID
```

查不到结果时，先看任务是否还在执行。在终端输入 `intloom RUN_ID` 可以直接打开工作台中的任务详情。输入输出经过重定向时，这种写法会跟踪任务，直到需要回答或续跑、任务中断或结果就绪。

## 多条命令共用的选项 {#options}

- `--data-dir DIR` 指定本地服务的数据目录。默认是 `~/.intloom`。如果启动时用了这个选项，查询和回答时也要指向同一个目录。
- `--json` 让支持它的命令输出一个便于程序读取的对象。此时 CLI 不会停下来询问缺少的值。参阅[脚本与退出码](/zh/docs/cli/commands/scripts)。
- 相对路径从输入命令时所在的文件夹算起。路径中有空格时加引号，例如 `"./Team Notes"`。文件名以 `-` 开头时，在前面加 `./`，例如 `./-notes`。

`INTLOOM_CLI_LANG=zh-CN intloom runs` 可以临时切换提示语言。命令、参数名、JSON 字段和 Loom 的原始返回内容保持原样。
