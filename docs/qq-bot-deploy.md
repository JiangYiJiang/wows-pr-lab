# 官方 QQ 机器人

适合通过 QQ 开放平台提供战绩、玩家 PK 和估值查询。需要账号绑定或估值 PK 图片时，使用 [OneBot](onebot-deploy.md)。完整指令见[对照表](../README.md#qq-快速使用)。

## 接入

1. 选择一个可通过 HTTPS 访问的 [Node 或 Worker 服务](cd-github-actions.md)。两个入口都处理 `/api/qq/webhook`。
2. 在对应运行环境设置 WG_APP_ID、QQ_APP_ID、QQ_CLIENT_SECRET。设置 QQ_SITE_ORIGIN 为回复中网页链接使用的公网地址，例如 https://pr.wows-tool.top 。生产环境保持 QQ_SKIP_SIGN 未设置。
3. 重启 Node 或发布 Worker。在 QQ 开放平台填写回调地址，例如 `https://pr.example.com/api/qq/webhook`，完成平台校验并订阅需要的消息事件。
4. 在测试群 @机器人发送 `wws help`，再用 `wws 昵称` 核对分数和网页链接。

## 排查

| 现象 | 先检查 |
| --- | --- |
| 平台校验失败 | 回调域名、路径、应用与密钥是否匹配，代理是否保留请求体 |
| 校验成功但没有回复 | 事件订阅、群内触发方式、服务日志和 QQ 发送结果 |
| 帮助正常但查不到战绩 | 用同一昵称在网站查询，检查 WG_APP_ID 和上游响应 |
| 估值 PK 没有差值 | 一方使用战绩、另一方使用完整港口时，只列出各自估值 |

本地运行 `node tools/qq-selftest.mjs` 可离线验证消息处理。测试会模拟 QQ 接口，不能确认线上回调与发信是否可用。

代码入口为 [handler.js](../worker/qq/handler.js)，回复模板见 [format.js](../worker/qq/format.js)。
