# 快速开始 {#quick-start}

第一次使用 Intloom，可以先运行 **Hello Loom**。输入一个昵称，你就能收到一段问候和本地时间，无需注册 AI 服务或选择模型。

## 安装 Intloom 和 Hello Loom {#install}

在 macOS 或 Linux 上打开「终端」，输入下面的命令并按回车键：

```sh
node --version
```

如果显示 `v26.4.0` 或更高版本，可以继续。如果找不到这个命令或版本过低，先按[安装说明](/zh/docs/guide/install#node)准备好 Node.js。

确认要安装的包名后，运行：

```sh
npm install -g intloom
intloom loom install @intloom/hello-loom
```

安装完成后，输入以下命令打开工作台：

```sh
intloom
```

如果工作台显示的是英文，可以[切换到中文](/zh/docs/cli/workspace/start#language)。

## 输入昵称，启动任务 {#start}

启动后，Hello Loom 会向 wttr.in 查询附近的天气。天气服务能看到你的公网 IP 地址，查询时不会发送昵称。即使没有查到天气，问候和时间仍会显示。

1. 在运行列表中按 `n`，打开「浏览 Loom」。
2. 输入 `Hello` 搜索，按 `↓` 进入列表，选中 **Hello Loom**，按 `Enter`。
3. 运行设置会直接打开 `nickname` 输入框。输入昵称，例如 `Ada`。昵称写在一行里，最多 50 个字符。有些表情符号会[算作多个字符](/zh/examples/hello-loom/README#what-you-provide)。
4. 按 `Tab` 移到「启动 Run」，按 `Enter` 开始。这里的 Run 指这一次任务。

## 查看第一份结果 {#result}

工作台会打开这次任务的详情。任务完成后会自动显示结果。从运行历史按 `o` 也能回到结果。确认问候中有你填写的昵称，再看看时间和时区是否与电脑一致。

这次的成果是一段文字，没有需要下载的文件。按 `Esc` 逐层回到运行列表，稍后仍然可以找到这次任务。按 `Ctrl+C` 退出工作台。

想试试整理会议纪要？接下来可以[安装 Meeting Notes](/zh/docs/guide/find-looms#install)，再[连接和选择 AI 模型](/zh/docs/guide/models)。
