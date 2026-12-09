# 方案 B：NapCat 机器人部署（免审核，小群自用）

> 方案 A（QQ 开放平台官方机器人）见 [qq-bot-deploy.md](./qq-bot-deploy.md)。
> 两者只能选一个跑，不要同时接。

## 0. 先说风险

NapCat 的方式是**在服务器上跑一个真实的 QQ 客户端**，通过 Hook 拿到消息，再用 OneBot 11 协议暴露出来。

- **违反腾讯用户协议**，账号有被封的概率，不是"会不会"而是"什么时候"。
- 只用**小号**，别用主号。主号一旦被风控，可能连带好友关系一起废掉。
- 登录要扫码 / 过滑块，服务器没有桌面，得用 WebUI 或 SSH 隧道。
- 掉线要重新登录（扫码），所以建议开自动重启 + 定期看一眼。

能接受以上几点再往下走。

## 1. 服务器规格

| 项目 | 要求 | 说明 |
|---|---|---|
| 系统 | Ubuntu 22.04 / 24.04 x86_64 | 阿里云、腾讯云轻量都行 |
| CPU | 2 核 | NapCat 本身不重，但要跑 QQ 客户端 + Docker |
| 内存 | **4 GB** | 本服务 ~300MB，NapCat ~1.5–2GB，2GB 会 OOM |
| 磁盘 | 40 GB | QQ 客户端 + 消息缓存 |
| 地域 | **内地（腾讯云上海/广州）优先**，香港备选 | 机器人不需要公网，内地零备案；见下表 |
| 带宽 | 3 Mbps 够用 | 只有文字消息 |

### 内地还是香港？

**只跑机器人 → 内地更好，而且不需要备案。**

NapCat 和本站服务在同一台机器上，消息上报走 `127.0.0.1` / Docker 内网，全程不出公网，所以**不需要域名、不需要 80/443、不需要备案**。

| | 内地服务器 | 香港服务器 |
|---|---|---|
| 只跑机器人（本机互调） | ✅ 零备案 | ✅ 零备案 |
| 同时开网页给别人访问 | ❌ 域名解析到内地 IP 必须备案（7–20 天） | ✅ 免备案 |
| QQ 登录风控 | 相对更低（同城 IP） | 异地登录，风控更高 |
| 到 WG API | 走国际出口，绕一点但可用 | 直连新加坡，更快 |
| 价格（2核4G） | 新用户 ¥60–150/年 | ¥90/月左右 |

> 注：无论内地还是香港，云服务器都是**数据中心 IP**，QQ 风控对这类 IP 有额外检查，属于概率问题。
> 网页版继续放在 Cloudflare（`pr.wows-tool.top`），和机器人互不影响——两边不用部署在同一台机器。

系统装好后：

```bash
sudo apt update && sudo apt install -y curl git
# 中文字体：机器人回复的战绩图是服务端用 librsvg 画出来的，
# 没有 CJK 字体的话中文会变成方块
sudo apt install -y fontconfig fonts-noto-cjk
# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
```

> 用 `fc-list :lang=zh | head` 确认字体已注册（至少要有 Noto Sans CJK）。
> `sharp` 在 x64/arm64 上都有预编译包，`npm install` 一般不需要额外编译工具。

## 2. 部署本站服务

```bash
sudo useradd -r -m -d /opt/wows-pr -s /usr/sbin/nologin wows
sudo -u wows git clone https://github.com/JiangYiJiang/wows-pr-lab.git /opt/wows-pr
cd /opt/wows-pr && sudo -u wows npm install --omit=dev

sudo cp deploy/wows-pr.service /etc/systemd/system/
sudo cp deploy/wows-pr.env.example /etc/wows-pr.env
sudo chmod 600 /etc/wows-pr.env
sudo editor /etc/wows-pr.env      # 填 WG_APP_ID、ONEBOT_TOKEN（先空着也行）
sudo systemctl daemon-reload && sudo systemctl enable --now wows-pr
curl -s localhost:5173/api/meta | head -c 80
# 确认卡片渲染链路（sharp + 中文字体）可用
curl -s -o /tmp/card.png "localhost:5173/card/player?q=JiangYi_HuaiXi" && file /tmp/card.png
```

> **上报地址走内网，不要走公网。** NapCat 在容器里，本站服务在宿主机，两者同机：
> 把 `HOST` 改成 `0.0.0.0`，再用防火墙挡住外网即可（机器只需这一个端口对外开放给容器网桥用，不面向公网）。
>
> ```bash
> sudo ufw allow from 172.16.0.0/12 to any port 5173 proto tcp
> sudo ufw deny 5173
> ```
>
> 之后 NapCat 的上报地址填 `http://host.docker.internal:5173/api/onebot/event`。

## 3. 启动 NapCat

```bash
sudo mkdir -p /opt/wows-pr/deploy/napcat/data
sudo cp /opt/wows-pr/deploy/napcat/docker-compose.yml /opt/wows-pr/deploy/napcat/
cd /opt/wows-pr/deploy/napcat
docker compose up -d
docker compose logs -f napcat   # 看到 "WebUI 已启动" 即可 Ctrl+C
```

WebUI 只监听 `127.0.0.1:6099`，从你自己电脑开隧道：

```bash
ssh -L 6099:127.0.0.1:6099 root@<服务器IP>
```

然后浏览器打开 `http://127.0.0.1:6099`，用 `docker compose logs napcat | grep -i token`
里打印的 token 登录，扫码登录你准备的**小号**。

## 4. 配置 OneBot 网络

WebUI → 网络配置 → 新建：

**① HTTP 服务器**（本站服务用它发消息）

| 字段 | 值 |
|---|---|
| 端口 | `3000` |
| Host | `127.0.0.1` |
| Token | 和 `/etc/wows-pr.env` 里的 `ONEBOT_TOKEN` 一致 |
| 消息格式 | `array` |
| 启用 | ✅ |

**② HTTP 上报**（NapCat 把消息推给本站服务）

| 字段 | 值 |
|---|---|
| URL | `http://host.docker.internal:5173/api/onebot/event` ← 走内网，推荐 |
| 备选 | `https://<你的域名>/api/onebot/event`（只有想走公网/多机部署时才用） |
| Secret | 同上，填成 `ONEBOT_TOKEN`（会以 `Authorization: Bearer <secret>` 发出） |
| 消息格式 | `array` |
| 上报自身消息 | ❌ 关（否则机器人会回自己） |
| 启用 | ✅ |

保存后 `curl -X POST localhost:3000/send_group_msg -H "Authorization: Bearer <token>" -H 'content-type: application/json' -d '{"group_id":你的群号,"message":[{"type":"text","data":{"text":"self-test"}}]}'`，群里能看到就通了。

## 5. 验证

在群里发：

| 输入 | 期望 |
|---|---|
| `/pr JiangYi_HuaiXi` | 返回**一张战绩卡图片**（T 分、评级、舰种表、等级表、分布曲线）+ 网页链接 |
| `@机器人 Reloading_Kawakaze_FOX` | 同上（被 @ 时可以直接喊昵称，不用指令） |
| `/估值 JiangYi_HuaiXi` | 港区资产估值 |
| `/pk 玩家A 玩家B` | 同船对决结果 |
| `帮助` | 指令列表 |
| 随便聊天 | **不回**（未 @ 且不是指令） |

> 图片出不来（缺字体 / sharp 装不上）时会自动退回**文字版**，不会让机器人报错。
> 手动看一张：`curl -o /tmp/c.png "http://127.0.0.1:5173/card/player?q=JiangYi_HuaiXi"`，能打开就是正常。

本地已验证的行为（`node` 起假 NapCat，POST 模拟事件）：

- `/pr`、`@我 昵称`、`/pk`、`帮助` 均正确发出 `send_group_msg`
- 闲聊消息被忽略
- 同一群 3 秒内第二条被限流
- 重复 `message_id` 被去重
- 错误 token → `401`，GET → `405`

## 6. 保活与备份

```bash
# 两个服务都设了 restart 策略，重启机器会自动起来
sudo systemctl status wows-pr
docker compose ps

# 备份 QQ 登录态（换机时不用重新扫码）
sudo tar czf ~/napcat-data-$(date +%F).tgz /opt/wows-pr/deploy/napcat/data
```

掉线处理：`docker compose logs -f napcat` 看是否要重新扫码；必要时
`docker compose restart napcat` 再开 WebUI 扫一次。

## 7. 排错

| 现象 | 原因 / 处理 |
|---|---|
| 群里发指令没反应 | 上报 URL 填错 / `Secret` 和 `ONEBOT_TOKEN` 不一致 / 服务没起 |
| `401` | token 不一致 |
| 有回复但乱码 | 两端消息格式都设成 `array` |
| 机器人回自己的消息 | 关闭「上报自身消息」 |
| NapCat 起不来 | `docker compose logs`；常见是 `data` 目录权限，`sudo chown -R 1000:1000 data` |
| 内存打满 | 服务器给 4G；`docker stats` 看 `napcat` 实际占用 |
| 登录掉线频繁 | 换香港/新加坡节点；同一 IP 别频繁重登 |

## 8. 与官方方案的关系

两条路共用同一套消息排版（`worker/qq/format.js`）和查询函数，只是入口不同：

- 官方：`POST /api/qq/webhook`（Ed25519 验签）
- NapCat：`POST /api/onebot/event`（Bearer Token）

想切回去只要停掉 NapCat 容器、改填 `/etc/wows-pr.env` 里的 `QQ_APP_ID` 即可。
