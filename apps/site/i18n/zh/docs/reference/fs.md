# context.fs：文件与目录操作 {#fs}

`context.fs` 提供异步的 UTF-8 文件和目录操作。每个方法接收一个对象。相对路径 `path` 和 `directory` 按 `context.workDir` 解析，绝对路径指向本机执行环境。

## 方法 {#methods}

最后一列是 `await` 后得到的值。路径、内容、说明和前缀是字符串，开关选项是布尔值。

| 方法 | 参数 | 返回值 |
| --- | --- | --- |
| `read` | `{ path }` | 文件内容，类型为 `string` |
| `write` | `{ path, content }` | `void`。新建或替换文件，不产生交付回执 |
| `save` | `{ path, content, description?, overwrite? }` | `void`。默认保留已有文件，符合条件的写入会登记为交付 |
| `mkdir` | `{ path }` | `void`。递归创建缺少的目录 |
| `stat` | `{ path, followSymlinks? }` | `FileInfo`，路径不存在时为 `null`。默认查看符号链接本身 |
| `list` | `{ path }` | 当前目录的直接子项，类型为 `readonly DirectoryEntry[]` |
| `mkdtemp` | `{ directory, prefix? }` | 新临时目录的绝对路径，默认前缀为 `loom-` |
| `remove` | `{ path, recursive? }` | `void`。允许路径不存在。默认 `recursive: false` |

`FileInfo` 包含 `type` 和以字节为单位的数字 `size`。`DirectoryEntry` 包含 `name` 和 `type`。类型可以是 `file`、`directory`、`symlink` 或 `other`。自定义临时目录前缀至少一个字符，只能包含英文字母、数字、`_` 和 `-`。

## 保存交付文件 {#save}

```ts
await context.fs.mkdir({ path: "minutes" });
await context.fs.save({
  path: "minutes/review.md",
  content: "# Review\n",
  description: "Reviewed minutes",
});
```

先创建父目录。重名时，除非指定 `overwrite: true`，否则 `save` 会抛出带有 `details.code === "EEXIST"` 的执行错误。成功保存到 `workDir` 下的非临时位置会产生[文件回执](/zh/docs/reference/files)。中间内容可以用 `write` 写进 `tempDir`。

## 错误与访问范围 {#errors}

未知参数和缺少必填字段会产生校验错误。顶层可选字段可以是 `undefined`。无效的 UTF-8 和文件系统操作失败会产生执行错误。操作系统提供的错误码可以在 `details.code` 中读取。

本地 Loom 拥有当前用户的文件访问权限，包括 `workDir` 之外的位置。工具使用结束时，Kernel 会清理 `mkdtemp` 创建的目录。需要检查来自用户的路径，并将删除等操作限定在明确的目标内。
