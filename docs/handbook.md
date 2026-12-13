# 开发指南

[本地启动](../README.md) · [评分算法](scoring.md) · [发布](cd-github-actions.md)

## 修改功能时从哪里看

| 功能 | 页面脚本 | 接口与实现 |
| --- | --- | --- |
| 账号评级 | app/public/app.js | /api/player → app/scorer.js |
| 单船详情 | app/public/ship.js | /api/ship → app/shipdetail.js |
| 玩家对比 | app/public/pk.js | /api/pk → app/pkcompare.js |
| 港口与资产图 | app/public/valuation.js、voronoi-chart.js | /api/valuation → app/valuation.js |
| 港口对比 | app/public/vpk.js | 复用估值查询 |
| QQ 官方 | worker/qq/handler.js | format.js 生成回复，api.js 发送 |
| OneBot | app/onebot.mjs | app/bind.mjs 保存绑定，app/*card.js 生成卡片 |

前端是原生 HTML、CSS 和 JavaScript，无构建步骤。Node 入口是 [server.js](../app/server.js)，Cloudflare 入口是 [index.js](../worker/index.js)。两端各自处理路由和外部请求。改公共接口时核对两端的参数、错误响应和返回字段。共用计算逻辑放在 app 下，保留现有 CommonJS 与 ESM 文件边界。

## 数据与快照

- **基准数据**随代码发布。app/data 下的 baselines.json 和 calibration.json 用于评分，shipmeta.json、names_zh_sg.json 和 valuation.json 提供船只资料、译名和估值数据。
- **港口授权**从估值页进入，WG 返回 /api/port/callback。前端通过 /api/port/status 查看状态，/api/port/push 提交船池，/api/port/sync 从 WG 重新同步。排查缺船先核对账号、授权状态和快照时间。
- **运行数据**保存在仓库根目录 data 下或 Worker KV 中。Node 默认使用 data/snapshots.json 和 data/bindings.json，动态补齐的船只资料写入 data/shipmeta-cache.json。跨服务读取见 [OneBot 配置](onebot-deploy.md)。

## 提交前验证

1. 运行 `npm test`。测试覆盖权重、估值卡片、消息去重和两个 QQ 通道，模拟网络调用，不会发送真实消息。
2. 用 `npm start` 检查受影响页面。公共接口还要用 `npm run dev:worker` 对照 Worker 的响应。给 Wrangler 单独配置本地 WG_APP_ID。
3. 评分改动单独提交，用相同玩家和基准数据对照前后结果。涉及绑定或快照时，覆盖未授权、已授权、快照缺失和上游超时。
4. 使用 Conventional Commits。推送 main 会触发服务器部署，先读[发布检查](cd-github-actions.md)。

## QQ 指令约定

生产通道为腾讯云 OneBot + QQ 客户端。群聊与私聊统一使用独立的 `wws` 前缀和英文命令，回复保留中文。不要通过 @、标点或昵称兜底触发。

新增功能先比对 Kokomi 同功能的英文命令和参数顺序。账号类使用 `wws me …` 或 `wws asia <ID> …`，例如后续的 `info`、`ship`、`recent`。未实现的命令保持静默。扩展功能保留 `value`、`pk` 和 `vpk`。同步修改 [解析与帮助](../app/wws.mjs)、[使用说明](../README.md) 和 [正反例测试](../tools/regression.test.mjs)。
