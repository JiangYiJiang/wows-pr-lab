# WoWS PR Lab

[打开网站](https://pr.wows-tool.top) · [开发指南](docs/handbook.md) · [评分算法与算例](docs/scoring.md) · [发布与回滚](docs/cd-github-actions.md)

输入《战舰世界》玩家昵称，查看账号评级、单船表现或港口估值。普通查询使用公开数据。想让估值包含港口里还没出战的船，可在估值页用 WG 账号授权读取港口。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 看七维评分和单船详情 | [查询昵称](https://pr.wows-tool.top/)，再点船名 |
| 比较两名玩家的共同船表现 | [玩家 PK](https://pr.wows-tool.top/pk) |
| 查看资产构成或比较两个港口 | [港口估值](https://pr.wows-tool.top/valuation) · [估值 PK](https://pr.wows-tool.top/vpk) |
| 在 QQ 查询 | [官方机器人](docs/qq-bot-deploy.md) · [OneBot 与账号绑定](docs/onebot-deploy.md) |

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

| 指令 | 官方 QQ | OneBot |
| --- | --- | --- |
| `wws help` 查看帮助 | 支持 | 支持 |
| `wws 昵称` 查询评级 | 支持 | 支持 |
| `wws pk 甲 乙` 比较战绩 | 支持 | 支持 |
| `wws value 昵称` 查询估值 | 支持 | 支持 |
| `wws vpk 甲 乙` 比较估值 | 文字与链接 | 图片或文字 |
| `wws bind asia 昵称` 绑定账号 | 暂未接入 | 支持 |

项目仅供个人研究，非商用。数据来自 Wargaming API 和 wowsdb 公开基准。
