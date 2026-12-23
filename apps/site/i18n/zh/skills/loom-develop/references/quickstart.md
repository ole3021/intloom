# 构建问候 Loom {#build-a-greeting-loom}

这个独立 Loom 无需模型或网络请求就能返回问候语。先检查[实现状态](/zh/skills/loom-develop/references/status)和[开发环境](https://intloom.ai/zh/docs/develop/setup)。

## 创建源码工程 {#create-the-source-project}

确认能直接调用兼容的 CLI，在可写目录中运行：

```sh
intloom loom init ./my-greeting --name @example/my-greeting
cd my-greeting
npm install
```

初始化不会安装依赖。它会保留已有文件，可以复用兼容的 `package.json`。先解决名称、依赖或文件冲突再继续。详见[包要求](/zh/skills/loom-develop/references/package#source-package)。

## 实现入口 {#implement-the-entry}

替换 `main.ts` 中的占位代码：

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return `Hello, ${prompt?.trim() || "world"}!`;
  },
});
```

保留 `loom.yaml` 中生成的 `entry: ./main.ts`。更新包配置和声明中的描述，在 `README.md` 中说明可选的姓名和缺省值。默认输入提供 `prompt`。需要必填字段时使用[自定义公开输入](/zh/skills/loom-develop/references/package#public-input)。

## 检查结果 {#check-the-result}

每条命令成功后再执行下一条：

```sh
intloom loom inspect --json
intloom loom build --json
intloom run ./dist --prompt Ada --json
```

用回执中的 `runId` 替换 `RUN_ID`：

```sh
intloom wait RUN_ID --timeout 60 --json
```

`result.outcome.status.reason` 应为 `completed`，`result.outcome.value` 应为 `Hello, Ada!`。再运行 `intloom run ./dist --input '{}' --json` 并用新编号等待结果，应得到 `Hello, world!`。分发前继续[验证构建产物](/zh/skills/loom-develop/references/verification)。
