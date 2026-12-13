# 发布与回滚

[开发指南](handbook.md) · [QQ 官方](qq-bot-deploy.md) · [OneBot](onebot-deploy.md)

| 目标 | 发布入口 | 验收 |
| --- | --- | --- |
| Node 服务器 | 推送 main 或手动运行 GitHub Actions 的 deploy | systemd、/api/meta、实际查询 |
| Cloudflare 网站 | 在本地运行 npm run deploy | 线上页面、WG 查询、港口快照 |

**两处需要分别发布。** 当前 [工作流](../.github/workflows/deploy.yml) 只更新 Node 服务器。公共接口变更应兼容两端短暂的版本差异。

## 首次部署 Node

在 Ubuntu 22.04 或 24.04 上检查 [安装脚本](../deploy/bootstrap.sh) 的仓库地址、目标路径和域名选项。脚本会安装依赖并创建系统服务。提前在服务器环境中设置 WG_APP_ID。以下命令任选其一，域名换成实际值。

```bash
sudo WG_APP_ID="$WG_APP_ID" bash deploy/bootstrap.sh --domain pr.example.com
sudo WG_APP_ID="$WG_APP_ID" bash deploy/bootstrap.sh --onebot --site-url https://pr.wows-tool.top
```

默认目录为 /opt/wows-pr。服务从 /etc/wows-pr.env 读取配置，参见[环境变量示例](../deploy/wows-pr.env.example)。修改后执行以下检查。

```bash
sudo systemctl restart wows-pr
sudo systemctl is-active wows-pr
curl -fsS http://127.0.0.1:5173/api/meta
sudo journalctl -u wows-pr -n 50 --no-pager
```

## GitHub Actions

1. 在 production 环境配置 DEPLOY_HOST、DEPLOY_USER、DEPLOY_SSH_KEY 和 DEPLOY_KNOWN_HOSTS。DEPLOY_PORT 默认 22，DEPLOY_PATH 默认 /opt/wows-pr。部署用户需要目标目录写权限和重启、检查 wows-pr 服务的权限。
2. **先核对数据目录。** rsync 通过 `--exclude='/data/'` 保留根目录的绑定、快照和缓存，同时更新 app/data 基准。工作流还会跳过 app/public/avatar。
3. 流程先运行 npm test，通过后使用 rsync --delete 同步文件，按锁文件变化安装依赖，再重启并检查 /api/meta。先备份运行数据，避免在同步目录中保存未被排除的本地文件。
4. 部署后对照 app/data 文件版本，再查一个已知玩家。元数据返回 200 只能确认服务已启动。

## Cloudflare Workers

核对 [wrangler.toml](../wrangler.toml) 中的目标、静态目录和 PORT_SNAP KV 绑定。在目标账号设置 WG_APP_ID。需要跨端快照时配置 SNAP_KEY，两端取值一致。官方机器人另需[通道配置](qq-bot-deploy.md)。

先运行 `npm run dev:worker` 验证，再运行 `npm run deploy`。检查首页、估值页和授权后的快照时间。

## 回滚

Node 端通过新提交撤销问题改动，合入 main 后复查部署。Worker 端单独回滚至上一可用版本。不要用代码版本覆盖用户绑定或港口快照。若涉及数据格式变更，先确认旧版本能读取当前数据。
