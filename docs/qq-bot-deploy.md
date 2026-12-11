# 从买服务器到 QQ 机器人跑起来

> 目标：把 `PR 计算器` 这一整套（网站 + `/api/player` `/api/pk` `/api/valuation` + QQ 机器人）搬到一台自己的服务器上，让群里 @ 机器人就能查分。
>
> 全流程约 **1 小时**（不含域名备案）。唯一需要等待的是 QQ 平台审核。

---

## 0. 先弄清楚仓库里已经有什么

| 组件 | 位置 | 说明 |
|---|---|---|
| 网站 + API | `app/server.js` | Node 原生 http，零依赖，默认 `:5173` |
| QQ 机器人 | `worker/qq/` | **QQ 开放平台官方机器人**的 webhook 实现（Ed25519 验签 + 群/单聊消息） |
| 入口 | `/api/qq/webhook` | `worker/index.js` 有；`app/server.js` 本次已补上，两边共用同一份 handler |

所以「部署 QQ 机器人」不需要写新功能，只需要：

1. 一台能跑 Node 的公网服务器
2. 一个能被腾讯访问到的 HTTPS 域名
3. 在 QQ 开放平台把回调地址指过来

> **顺带说一句**：如果你不想要服务器，现有 Cloudflare Worker 已经实现了同一个 webhook，`npx wrangler deploy` + 配 `QQ_APP_ID` / `QQ_CLIENT_SECRET` 两个 secret 就能用，零成本。下面走的是「服务器自托管」这条路，适合你想把网站和机器人都攥在自己手里。

---

## 1. 选购服务器

### 1.1 先选地区，这一步决定后面所有事

| 地区 | 备案 | 大陆访问 | 到 QQ 回调 | 到 WG API（新加坡） | 推荐度 |
|---|---|---|---|---|---|
| **香港** | 不需要 | 一般（20–60ms 抖动） | 快 | 快（30–50ms） | ⭐⭐⭐⭐⭐ |
| 新加坡 | 不需要 | 偏慢（80–120ms） | 快 | 最快 | ⭐⭐⭐ |
| 大陆（广州/上海） | **必须 ICP 备案** | 最快 | 快 | 需绕出去 | ⭐⭐ |

**结论：选香港。** 理由：不用备案（备案要 2–3 周，且个人域名 + 无网站备案常被卡）；到腾讯的 QQ 开放平台接口和 Wargaming 的亚服 API 都在 50ms 内。

> 大陆服务器如果没备案，80/443 会被运营商封，QQ 平台回调直接 404；别踩这个坑。

### 1.2 配置

QQ 机器人的负载 = 网站 + 每次查询时调 WG API。瓶颈是「查询一次要 20 秒的冷启动」，不是 CPU。

| 项 | 推荐 | 说明 |
|---|---|---|
| 规格 | **2 核 2G** | 1 核 2G 也能跑，2 核留余量给并发查询 |
| 硬盘 | 40G SSD | 系统 + 代码 + 日志，够用 |
| 带宽 | 3M 起步（轻量通常给 30M 峰值） | 主要是出站调用 API，流量很小 |
| 系统 | **Ubuntu 22.04 LTS** | 教程按这个写 |

### 1.3 买哪个

| 厂商 | 产品 | 大致价格 | 备注 |
|---|---|---|---|
| 腾讯云 | 轻量应用服务器 · 香港 · 2核2G | ¥60–90/月，年付约 ¥700 | 与 QQ 同厂，网络路径好 |
| 阿里云 | 轻量应用服务器 · 香港 · 2核2G | ¥70–100/月 | 控制台更顺手 |
| 华为云 / 搬瓦工 | — | 类似 | 都能用，本文不展开 |

**操作**：控制台 → 轻量应用服务器 → 新建 → 地域选「中国香港」→ 镜像选「Ubuntu 22.04」→ 套餐 2核2G → 购买。

买完记下两样东西：

- **公网 IP**（如 `43.xx.xx.xx`）
- **root 密码**（或绑定 SSH 密钥）

### 1.4 防火墙（安全组）

在控制台的防火墙里放行：

```
22/tcp    SSH
80/tcp    HTTP（Caddy 申请证书、跳转用）
443/tcp   HTTPS（QQ 回调）
```

**其它端口全部不要开。** 5173 只在服务器本机监听，不对外暴露。

---

## 2. 域名

### 2.1 用你已有的 `wows-tool.top`

它在 Cloudflare 托管 DNS，加一条记录即可：

| 类型 | 名称 | 内容 | 代理状态 |
|---|---|---|---|
| A | `bot` | 服务器公网 IP | **仅 DNS（灰色云朵）** |

最终得到 `bot.wows-tool.top`。

> **为什么要灰云？** 橙色云朵时，流量先到 Cloudflare 再到你的服务器，Caddy 就没法用 HTTP-01 申请证书（验证请求来自 CF，不是你的域名）。灰云 = 直连，Caddy 一条命令搞定证书。想用橙云也可以，但要把证书方式换成 DNS-01，教程不展开。

### 2.2 验证解析

在你自己的电脑上：

```powershell
nslookup bot.wows-tool.top 8.8.8.8
```

应该返回你服务器的 IP。**必须先解析成功再往下走**，否则 QQ 平台校验必失败。

---

## 3. 初始化服务器

以下命令都在服务器上执行（用 SSH 登录）。

### 3.1 登录

```bash
ssh root@你的服务器IP
```

### 3.2 建一个专用用户（别用 root 跑服务）

```bash
adduser --disabled-password --gecos "" wows
usermod -aG sudo wows

# 把你本机的公钥装给 wows（推荐，之后就不用密码了）
mkdir -p /home/wows/.ssh
# 把本机 ~/.ssh/id_ed25519.pub 的内容粘到下面
echo "ssh-ed25519 AAAA...你的公钥" > /home/wows/.ssh/authorized_keys
chown -R wows:wows /home/wows/.ssh
chmod 700 /home/wows/.ssh
chmod 600 /home/wows/.ssh/authorized_keys
```

### 3.3 基础软件 + 防火墙

```bash
apt update && apt upgrade -y
apt install -y curl git ufw ca-certificates

ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```

### 3.4 时区（日志时间才对得上）

```bash
timedatectl set-timezone Asia/Shanghai
```

---

## 4. 装 Node 与 Caddy

### 4.1 Node 22

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v      # 期望 v22.x
npm -v
```

### 4.2 Caddy（自动 HTTPS）

```bash
apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
caddy version
```

---

## 5. 放代码

```bash
mkdir -p /opt/wows-pr
chown wows:wows /opt/wows-pr

sudo -u wows git clone https://github.com/JiangYiJiang/wows-pr-lab.git /opt/wows-pr
cd /opt/wows-pr
sudo -u wows npm install --omit=dev
```

> 仓库是公开的，不需要配凭据。如果以后改成私有库，用 deploy key 或 `gh auth login`。

确认数据文件都在：

```bash
ls -lh app/data/
# baselines.json  calibration.json  shipmeta.json  names_zh_sg.json  valuation.json
```

---

## 6. 写环境变量

```bash
sudo tee /etc/wows-pr.env >/dev/null <<'EOF'
WG_APP_ID=你的32位应用ID
QQ_SITE_ORIGIN=https://bot.wows-tool.top
QQ_APP_ID=你的机器人AppID
QQ_CLIENT_SECRET=你的机器人ClientSecret
PORT=5173
HOST=127.0.0.1
EOF

chown root:wows /etc/wows-pr.env
chmod 640 /etc/wows-pr.env
```

要点：

- `WG_APP_ID`：Wargaming 开发者后台的 application_id（就是网站现在用的那个）
- `QQ_APP_ID` / `QQ_CLIENT_SECRET`：**第 9 步**从 QQ 开放平台拿，先把文件建好，值后面再补
- `HOST=127.0.0.1`：只让 Caddy 反代，不直接暴露到公网
- **不要**加 `QQ_SKIP_SIGN=1`（那是本地联调用的，生产加了等于不验签）

---

## 7. 注册成系统服务

```bash
cp /opt/wows-pr/deploy/wows-pr.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wows-pr
systemctl status wows-pr --no-pager
```

看到 `PR site running at http://127.0.0.1:5173` 就对了。

本机先自测一下：

```bash
curl -s http://127.0.0.1:5173/api/meta | head -c 200
curl -s "http://127.0.0.1:5173/api/player?q=JiangYi_HuaiXi" | head -c 300
```

第二条第一次会慢（要拉 WG API，约 10–20 秒），正常。

---

## 8. 配 Caddy 反代 + 证书

```bash
cp /opt/wows-pr/deploy/Caddyfile /etc/caddy/Caddyfile
# 把里面的 qq.example.com 改成 bot.wows-tool.top
sed -i 's/qq.example.com/bot.wows-tool.top/' /etc/caddy/Caddyfile

caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
journalctl -u caddy -n 30 --no-pager
```

证书是自动的，30 秒内就能好。验证：

```bash
curl -I https://bot.wows-tool.top/
# 期望 HTTP/2 200
```

`curl: (60) SSL certificate problem` → 域名还没解析到这台机器，或 80 端口没放行。

---

## 9. 在 QQ 开放平台接上机器人

### 9.1 注册与建应用

1. 打开 <https://q.qq.com/>（QQ 机器人开放平台），用 QQ 扫码登录
2. 首次需要注册开发者：个人开发者即可（企业主体才能上架到更多场景，先不管）
3. 「创建机器人」→ 填名称、头像、简介 → 创建
4. 进入机器人 → **开发设置**，抄下三样：

| 字段 | 用途 |
|---|---|
| AppID | → `QQ_APP_ID` |
| AppSecret（有的版本叫 ClientSecret） | → `QQ_CLIENT_SECRET` |
| Token | 老版本用于签名；本项目的验签用的是 AppSecret 派生的 Ed25519 公钥，**这一项不用填** |

> ⚠️ 把 **AppSecret** 填进 `CLIENT_SECRET`，不要填 Token —— 填错了平台校验会一直 401。

### 9.2 填回调地址

还是「开发设置」页：

```
https://bot.wows-tool.top/api/qq/webhook
```

点「保存」的瞬间，腾讯会立刻发一个 `op=13` 的校验请求过来。此时：

- 服务器日志会看到一次 `POST /api/qq/webhook`
- 页面上显示「校验成功」

**这一步失败，后面全白搭**，先看第 11 节的排查。

### 9.3 订阅事件

在「事件订阅」里勾上：

- `GROUP_AT_MESSAGE_CREATE`（群里 @ 机器人）
- `C2C_MESSAGE_CREATE`（私聊）

### 9.4 沙箱测试

新机器人默认在沙箱环境：

1. 「沙箱配置」→ 添加你的测试群（需要你是群主/管理员）
2. 群里 @机器人 发 `帮助`

正常应该 1–3 秒内收到回复（首次查询要算分，可能 5–20 秒，机器人会先 ACK 再回复）。

### 9.5 上线

测试没问题后，「发布」→ 选择发布范围（群聊/单聊）→ 提交审核。个人开发者审核通常 1–3 个工作日。

---

## 10. 验证清单

| 检查项 | 命令 / 操作 | 期望 |
|---|---|---|
| 服务在跑 | `systemctl status wows-pr` | `active (running)` |
| 端口只在本机 | `ss -lntp \| grep 5173` | `127.0.0.1:5173` |
| HTTPS 正常 | `curl -I https://bot.wows-tool.top/` | `HTTP/2 200` |
| 回调可达 | 开放平台点「保存」 | 校验成功 |
| 查询可用 | 群里 `@机器人 JiangYi_HuaiXi` | 返回 T 分、百分位、场次 |
| 估值可用 | 群里 `@机器人 估值 JiangYi_HuaiXi` | 返回港口价值（未授权时按战绩船池算） |
| PK 可用 | 群里 `@机器人 pk A B` | 返回胜负判词 |

机器人支持的指令（`worker/qq/handler.js` 里的别名表）：

| 指令 | 别名 |
|---|---|
| `wws 昵称` | `/pr` `pr` `查询` `评级` `rating` `ps`（也可以直接喊昵称） |
| `wws 估值 昵称` | `/估值` `估值` `估价` `资产` `zd` `valuation` |
| `wws pk A B` | `/pk` `pk` `vs` `对比` `compare`（支持 `A vs B`、`A、B`） |
| `wws bind asia 昵称` | `bind` `绑定` |
| `wws me` | `me` |
| `wws unbind` | `unbind` `解绑` |
| `wws 帮助` | `/帮助` `帮助` `help` `指令` `菜单` `?` |

首词 `wws`（`wwsbot` 也认）是主触发词；第二个词若是上面的指令就走对应查询，否则整段当作昵称。昵称本身叫「估值」这类词时，用 `wws pr 估值` 显式指定。

> `bind` / `me` / `unbind` 需要本地存储，**官方平台这条通道不提供**（Worker 是无状态的），会提示改用自建 OneBot 通道。

---

## 11. 排错手册

### 回调校验一直失败

```bash
# 1) 先确认腾讯能访问到（从服务器自己测）
curl -X POST https://bot.wows-tool.top/api/qq/webhook \
  -H 'Content-Type: application/json' \
  -d '{"op":13,"d":{"plain_token":"test","event_ts":"1725442341"}}'
```

期望返回 `{"plain_token":"test","signature":"..."}`。

| 现象 | 原因 | 解决 |
|---|---|---|
| 连接超时 | 安全组没开 443 / 域名没解析 | 检查防火墙 + `nslookup` |
| 证书错误 | Caddy 没拿到证书 | `journalctl -u caddy -n 50` |
| 返回 `503 QQ 机器人未配置 QQ_CLIENT_SECRET` | 环境变量没加载 | `systemctl show wows-pr -p EnvironmentFiles`，确认 `/etc/wows-pr.env` 路径和权限 |
| 返回 `405` | 平台用的 GET | 正常现象，平台只会 POST |

### 消息发出去了但没回

```bash
journalctl -u wows-pr -f
```

在群里 @ 一次，看日志：

- `[qq] send failed: 401 ...` → AppSecret 填错
- `[qq] send failed: 40054010` → 消息里有 URL 被拦。代码已经会自动去掉链接重发一次
- 完全没有日志 → 事件没订阅，或机器人不在这个群的沙箱里

### 首次查询很慢

`/api/player` 冷启动要 20 秒左右（WG API 串行拉取）。QQ 侧已经处理：先返回 `{"op":12}` ACK，再后台算分推送。用户看到的是「等一会儿回复」，而不是「机器人没反应」。

如果想更快，可以给常用账号加预热定时任务：

```bash
# crontab -u wows -e
*/30 * * * * curl -s "http://127.0.0.1:5173/api/player?q=JiangYi_HuaiXi" >/dev/null
```

---

## 12. 日常运维

### 更新代码

```bash
cd /opt/wows-pr
sudo -u wows git pull
sudo -u wows npm install --omit=dev
sudo systemctl restart wows-pr
```

### 看日志

```bash
journalctl -u wows-pr -f          # 实时
journalctl -u wows-pr --since "1 hour ago" -p err   # 只看错误
```

### 备份

真正需要备的只有 `app/data/`（基准表、校准表、船名表）：

```bash
tar czf /root/wows-data-$(date +%F).tgz -C /opt/wows-pr app/data
```

### 成本

| 项 | 费用 |
|---|---|
| 轻量服务器 2核2G 香港 | ¥60–90/月 |
| 域名 | 已有 |
| HTTPS 证书 | 免费（Let's Encrypt） |
| QQ 机器人 | 免费 |
| WG API | 免费 |

---

## 附：本地联调怎么做

不需要真连 QQ，跑仓库自带的测试：

```bash
node tools/qq-selftest.mjs
```

想手动打 webhook（跳过验签）：

```bash
# Linux/macOS
QQ_CLIENT_SECRET=xxx QQ_SKIP_SIGN=1 npm start

curl -X POST http://127.0.0.1:5173/api/qq/webhook \
  -H 'Content-Type: application/json' \
  -d '{"op":13,"d":{"plain_token":"test","event_ts":"1725442341"}}'
```

> `QQ_SKIP_SIGN=1` **只能**在本机用，千万别写进 `/etc/wows-pr.env`。
