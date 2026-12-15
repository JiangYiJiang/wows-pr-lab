# WoWS PR Lab

[打开网站](https://pr.wows-tool.top) · [开发指南](docs/handbook.md) · [评分算法与算例](docs/scoring.md) · [发布与回滚](docs/cd-github-actions.md)

输入《战舰世界》玩家昵称，查看账号评级、单船表现或港口估值。普通查询使用公开数据。想让估值包含港口里还没出战的船，可在估值页用 WG 账号授权读取港口。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 看五维评分和单船详情 | [查询昵称](https://pr.wows-tool.top/)，再点船名 |
| 比较两名玩家的共同船表现 | [玩家 PK](https://pr.wows-tool.top/pk) |
| 查看资产构成或比较两个港口 | [港口估值](https://pr.wows-tool.top/valuation) · [估值 PK](https://pr.wows-tool.top/vpk) |
| 在 QQ 查询 | [OneBot 与账号绑定](docs/onebot-deploy.md) |

## 本地启动

使用 Node.js 22.12+ 或 24。准备好 Wargaming 应用 ID，在仓库根目录运行 PowerShell。

```powershell
npm ci
$env:HOST = "127.0.0.1"
$env:WG_APP_ID = Read-Host "WG 应用 ID"
npm start
```

打开 [本地首页](http://127.0.0.1:5173/)。[评分元数据](http://127.0.0.1:5173/api/meta) 可用于检查服务是否启动。再查询一个已知昵称，确认 WG 数据可用。

## QQ 快速使用

生产环境为腾讯云 OneBot + QQ 客户端。群聊、私聊都需要独立的 `wws` 前缀，英文指令不区分大小写。单独 @机器人、中文指令、`/wws` 和 `wwsbot` 均不触发。

| 指令 | 用途 |
| --- | --- |
| `wws help` 或 `wws` | 查看指令卡片，发图失败时返回文字 |
| `wws help info` | 查看完整使用指南、近期战绩示例和常见问题 |
| `wws bind asia Alpha` | 绑定亚服账号 |
| `wws me bind` | 查看绑定昵称、账号 ID、区服和近期记录状态 |
| `wws unbind` | 解除绑定 |
| `wws me` 或 `wws asia Alpha` | 查自己或指定玩家的战绩 |
| `wws me ship 大和` 或 `wws asia Alpha ship Slava` | 查单船累计随机战绩，支持中文名、英文名、舰船代码或数字 ID |
| `wws recent on` / `wws recent off` | 开启或关闭当前绑定账号的近期记录 |
| `wws me recent 7` / `wws asia Alpha recent 7` | 查询近期随机战，支持 1～360 天，默认 1 天，也可简写 `wws recent` 查自己 |
| `wws me rank recent 30` | 查看近 30 天的单人排位战绩 |
| `wws me recent 20261201-20261207` | 按北京时间查询指定日期，含首尾两天 |
| `wws value me` | 估值 |
| `wws pk me @群友` | 战绩 PK |
| `wws vpk Alpha Beta` | 估值 PK |

估值和对比的玩家参数可用游戏 ID、`me` 或 QQ 的真实 @群友。后两种需要对应玩家已绑定。旧写法 `wws 昵称` 改用 `wws asia 游戏ID`。

开启后，任何人均可按游戏 ID 查询该账号的公开战绩差值。按北京时间凌晨 4 点换日，默认保留 360 个游戏日。省略天数或填 1，从最近一次凌晨 4 点算到现在。填 N 再往前推 N−1 天。指定日期也按凌晨 4 点划分，包含首尾游戏日。每天 4 点启动采集，首次开启较晚或采集延迟时，以卡片上的实际快照时间为准。关闭或解绑后，若没有其他绑定开启记录，该账号停止更新和查询，普通账号再次开启从头记录。

新增机器人卡片时请参考[卡片设计规范](docs/card-ui.md)。

项目仅供个人研究，非商用。数据来自 Wargaming API 和 wowsdb 公开基准。
