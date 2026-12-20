# Hello Loom {#hello-loom}

Hello Loom 是 Intloom 的入门示例。告诉它该怎么称呼你，你会收到一句亲切的问候，看到当地时间、天气和一段简短的 Intloom 介绍。

## 你需要提供什么 {#what-you-provide}

输入一个不超过 50 个字符的昵称，例如 **Ada**。昵称须写在一行内，不能留空。首尾空格会被忽略。无需提供文件、选择文件夹或配置 AI 模型。

## 你会得到什么 {#what-you-receive}

- 一句用你的电脑所用语言写的个性化问候，随早晨、下午或晚上而变化。
- 运行 Intloom 的电脑当前的时间和时区。
- 附近的城市和天气信息（如能获取）。
- 一段介绍 Intloom 以及如何用 Loom 完成任务的简短说明。
- Intloom 和 Hello Loom 的版本信息。

结果以文字返回。Hello Loom 不会创建或修改文件。

## 语言和天气 {#language-and-weather}

问候语跟随运行 Intloom 的电脑的语言设置。支持英语、简体中文、繁体中文、日语、韩语、西班牙语、法语、德语、葡萄牙语和阿拉伯语。其他语言使用英语。中文环境下，Intloom 简介会按设置使用简体或繁体中文，其他环境下则使用英语。

Hello Loom 通过 HTTPS 向 wttr.in 查询附近的天气。该服务会看到运行 Intloom 的电脑的公网 IP 地址。请求中不包含你的昵称。如果天气服务不可用，或响应时间超过五秒，你仍会收到问候语、当地时间和简介。

## 可用性 {#availability}

已发布的 Intloom 版本暂时还不能使用这一版 Hello Loom。
