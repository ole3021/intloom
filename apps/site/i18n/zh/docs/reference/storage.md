# context.storage：键值存储 {#storage}

`context.storage` 按字符串键保存 [JSON 值](/zh/docs/reference/data)。所有方法都返回 Promise。默认范围是当前 Run。需要在同一 Loom 的多次任务间共享数据时，每次相关操作都要传入 `{ scope: "loom" }`。

## 方法 {#methods}

| 调用 | 返回值和行为 |
| --- | --- |
| `get(key, options?)` | `JsonValue \| undefined`。找不到键时返回 `undefined`，不查找其他范围 |
| `set(key, value, options?)` | `void`。插入或整体替换这个值 |
| `delete(key, options?)` | `void`。键存在时删除 |
| `list(options?)` | `{ entries, nextCursor? }`。每项包含 `key` 和 `value` |

`StorageOptions.scope` 可选 `"run"` 或 `"loom"`。键必须是有效的 UTF-8 字符串。将写入方法传给其他函数时，可以使用 SDK 的 `StorageSet` 类型。存入的 `null` 和键不存在可以区分。

```ts
import { code } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    await context.storage.set("review:round", 1);
    const page = await context.storage.list({ prefix: "review:", limit: 10 });
    return page.entries;
  },
});
```

## 分页列出键 {#list}

`list` 还接受 `prefix`（默认 `""`）、`limit`（1–1000，默认 100）和 `cursor`。键按二进制顺序排列。如果返回 `nextCursor`，保持存储位置、范围和前缀不变，将它原样作为 `cursor` 传入。游标表示读取位置，期间的写入可能影响后续页面。

## 数据保留范围 {#scope}

同一独立 Loom 的受管版本共用一个 Loom Store。导入时保留全局安装的数据标识。需要转换已有值时，声明[共享 Store 迁移](/zh/docs/loom-authoring/references/package#shared-store-migrations)。Kernel 在副本上迁移并保留原版本。历史结果和每次 Run 的独立数据保持不变。

Run 数据在任务结束后保留，续跑时仍可访问。新任务使用独立的 Run 存储。在相同的实际路径重新构建同一个本地 Loom 会保留共享存储。

项目专用 Loom 按真实项目根目录和包名区分共享 Store，升级或切换安装来源时保持一致。更换根路径或使用全新 Kernel 数据目录时，以所选版本的迁移声明为初始基线。请把需要长期保留的业务数据写入项目文件，便于克隆或移动后重建内部状态。已有数据仍需显式迁移。

两种存储都不适合存放临时文件或密钥。临时文件放在 [tempDir](/zh/docs/reference/context#info)，交付文件使用 [fs.write 的 deliver 选项](/zh/docs/reference/fs#save)。CLI 尚无清空单个 Loom 全部数据的命令。
