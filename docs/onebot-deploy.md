# OneBot 机器人

## 群日报与周报

在服务端环境变量 `WWS_DAILY_GROUPS` 中用逗号分隔群号，留空关闭。修改后重启服务。没有聊天开关。机器人需要读取群成员列表和发送群消息的权限。

首次运行建立基准，之后北京时间 04:00 开始结算上一游戏日。群内已绑定的亚服账号自动参与，同一游戏账号只计一次。群报独立保留最近 8 个游戏日的起始快照，不改变个人 recent 设置。新绑定成员需积累两次快照。随机战和单人排位合计，同局多名成员分别计算。

每周一日报发送成功后，向同一白名单群发送周报，统计上周一 04:00 至本周一 04:00。周中加入的账号从首次快照起算。周 PR 按整周战绩差值复算。折线图逐日展示有评分玩家的平均 PR 和总胜场除以总场次的胜率，无数据时留空。

缺少结束快照时每 15 分钟重试，半小时后先发已有数据。早上 8 点起跳过过期推送。发送结果不明确时保留 pending 标记，避免重复发送。

适合需要绑定账号、群内比较和图片卡片的场景。先[部署 Node 服务](cd-github-actions.md)，再准备已登录的 OneBot 11 实现端，例如 NapCat。Cloudflare Worker 不接收 OneBot 事件。

## 配置两个方向

| 方向 | 配置位置 | 示例 |
| --- | --- | --- |
| OneBot 向 Node 上报消息 | 实现端的 HTTP 事件上报地址 | http://127.0.0.1:5173/api/onebot/event |
| Node 调用 OneBot 发送回复 | Node 的 ONEBOT_API_BASE | http://127.0.0.1:3000 |

示例适用于两个进程在同一主机网络中运行。容器里的 127.0.0.1 指向容器自身。跨容器时改成双方可达的内部地址，确认 HOST 和 PORT 与监听配置一致。

1. 在 /etc/wows-pr.env 配置 WG_APP_ID、ONEBOT_API_BASE、ONEBOT_SITE_ORIGIN。最后一项填网站公网地址，用于回复链接。
2. 设置 ONEBOT_TOKEN，并在实现端配置一致的访问令牌和事件上报鉴权。仅在内部网络开放这两个接口。
3. 执行 `sudo systemctl restart wows-pr`，再用 `sudo journalctl -u wows-pr -f` 观察消息处理。
4. 在测试群依次发送 `wws help`、`wws bind asia Alpha`、`wws me bind`、`wws me`。用 `wws vpk Alpha Beta` 验证图片回复。测试结束可用 `wws unbind` 解绑。

## 绑定与快照

| 数据 | 默认文件 | 自定义路径 |
| --- | --- | --- |
| QQ 账号绑定 | data/bindings.json | BIND_FILE |
| 本地港口快照 | data/snapshots.json | SNAP_FILE |

路径相对项目根目录。确保服务用户能写入，迁移前备份这两个文件。QQ 绑定只关联玩家身份，读取完整港口还需要玩家在网站完成 WG 授权。

网站在 Cloudflare、机器人在 Node 时，Worker 需要 PORT_SNAP KV。两端设置相同的 SNAP_KEY。Node 的 SNAP_BASE 默认是 https://pr.wows-tool.top ，用于请求 Worker 的 /api/snap。没有配置 SNAP_KEY 时，Node 会跳过远端读取。

## 排查

- **没有收到事件**。检查实现端登录状态、事件上报地址和 Node 日志。
- **收到事件但没有回复**。检查 ONEBOT_API_BASE、令牌和实现端发送日志。文字正常但图片失败时，在服务目录运行 `node -e "require('sharp')"` 检查图像依赖。
- **网站和群内估值不一致**。先核对绑定的玩家与区服，再检查授权、快照时间和两端配置。

消息队列与回复逻辑见 [onebot.mjs](../app/onebot.mjs)，绑定存储见 [bind.mjs](../app/bind.mjs)。
