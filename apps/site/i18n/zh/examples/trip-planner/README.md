# Trip Planner {#trip-planner}

把旅行想法或已有草案整理成逐日行程。请说明目的地、旅行时长和已经确定的安排。

```json
{ "prompt": "Two days in Suzhou. Keep the museum booking on the first morning. We prefer less walking and would like to visit a garden." }
```

你会得到一份按时间排列的行程、简短说明、准备事项和出发前需要核实的内容。如果没有给出日期，行程会用第几天来表示。如果没有确定旅行时长，规划器会先给出一天的安排。

如果未说明目的地，本次运行会返回一个问题并结束。请在原请求中补上目的地，保留相同的日期、偏好和预订信息，再开始一次新运行。

使用前需配置模型。规划器会参考包内指南，照顾少走路、少换乘等偏好。出发前请对照你的预订核对建议行程。规划器无法实时核实开放时间、路线、价格或预订情况，也不会写入文件。
