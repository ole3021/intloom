# 运行状态、历史记录与重连 {#records}

Kernel 记录已经发生的事情，同时维护任务的当前状态。历史可以回答「任务是怎样走到这里的」，快照可以回答「现在进行到哪里了」。最终的业务内容通过单独的结果查询读取。

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-records-compact.svg" width="336" height="478" />
    <img src="../diagrams/internals-records.svg" width="720" height="398" alt="同一个 SQLite 事务更新历史和当前记录。快照包含状态、修订号和游标。客户端从游标之后继续接收事件，按 Run ID 单独读取结果。" />
  </picture>
</figure>

## 从一个一致的位置开始 {#snapshot}

Kernel 将 RunState、问题、组件执行记录和相应历史一起提交，并保留准备好的输入、下一位置、已提交的结果和已接受的答案，供恢复使用。客户端读取精简视图。进程句柄和连接由宿主管理。模型连接的登录凭据保存在系统凭据库中。

假设工作台打开时，Meeting Notes 正好结束 `review`。如果客户端先读进度，过一会儿才开始监听，就可能错过进入 `save` 的变化。Kernel 在同一次读取中返回状态和对应的历史游标。客户端可以从这个游标之后开始订阅。

快照包含实际软件包、Workflow 当前位置、组件调用、问题和文件回执。状态改变时，`revision` 随之增加。有些历史事件只会推进游标，修订号保持不变。详见[快照字段](/zh/docs/reference/state#snapshot)。

## 客户端怎样保持同步？ {#events}

本地服务通过 Server-Sent Events 推送事件。客户端保存每条事件的游标，只有事件携带 `updateState` 时才应用其中的状态变化。一次文件交付可以只更新一个路径。一次问题更新可以将问题从待处理列表中移除。

连接中断后，客户端可以从上一次处理的游标继续。中间出现缺口时，需要重新读取快照。集成宿主时，可以用 `observeRun` 和 `observeRunHistory` 处理这个过程。恢复读取连接不会重新提交写入操作。

## 续跑后怎样回看之前的尝试？ {#history}

历史分页查询会在翻页期间保留同一个读取上限。用快照游标作为上限，可以让历史和当前视图对应同一个时刻。通过 `historyId` 打开当时记录的详情，通过 `executionId` 查看一次组件调用。

读取历史结果无需保留已安装的包。无法读取的任务会列入列表页的 `issues`，无法解释的历史项可能标为 `unavailable`，其余可读记录仍然可用。续跑 Workflow 仍需要经过核验且受支持的构建。

如果第一次复核因模型回复无效而失败，续跑后复核成功，两次尝试都会保留。从历史重建状态不会再次调用模型，也不会更改原纪要。历史详情可能包含敏感输入和回答。参阅[历史命令](/zh/docs/cli/commands/history)和[本地数据](/zh/docs/guide/security#where)。
