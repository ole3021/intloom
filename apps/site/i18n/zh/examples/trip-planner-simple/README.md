# Trip Planner Simple {#trip-planner-simple}

获取两条简短的一日游活动建议，上午、下午各一条。用一句话说明目的地和你的偏好。

```json
{ "prompt": "One day in Suzhou. I like gardens and prefer less walking." }
```

如果未说明目的地，本次运行会返回一个问题并结束。请在原请求中补上目的地，保留相同的偏好，再开始一次新运行。

结果以文字返回，不会创建文件。使用前需配置模型。建议未经实时开放时间、交通情况或预订信息核验。
