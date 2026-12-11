# 方案 B：OneBot 机器人部署（免审核，小群自用）

> 方案 A（QQ 开放平台官方机器人）见 [qq-bot-deploy.md](./qq-bot-deploy.md)。
> 两者只能选一个跑，不要同时接。

本站对机器人**实现端是解耦的**：只要求一个能说 OneBot 11 的进程，把消息 POST 到
`/api/onebot/event`，并把 `send_group_msg` / `send_private_msg` 开在 `127.0.0.1:3000`。
换实现端不需要改我们一行代码。

## 0. 先说风险

这类方案都是**在服务器上跑一个真实的 QQ 客户端**，把消息转成 OneBot 11。

- **违反腾讯用户协议**，账号有被封的概率，不是"会不会"而是"什么时候"。
- 只用**小号**，别用主号。主号一旦被风控，可能连带好友关系一起废掉。
- 登录要扫码，服务器没有桌面，得靠 WebUI / VNC / SSH 隧道。
- 掉线要重新登录，建议自动重启 + 定期看一眼。

能接受再往下走。

## 1. 实现端怎么选（2026-12 现状）

| 实现端 | 状态 | 说明 |
|---|---|---|
| **NeroNet** | ✅ 推荐 | [RinkaSK/NeroNet](https://github.com/RinkaSK/NeroNet)，v2.2.2（2026-12-07）。挂在已登录的 QQ 客户端上，**不需要签名服务**，OneBot v11 原生 |
| Lagrange.Core | ⚠️ 需签名 | 协议实现端，登录要过官方签名服务；V2 签名改成**白名单制**（GitHub 挂 GPG Key + 在指定群发指令领 token），自用不划算 |
| NapCat | ❌ 已下架 | `mlikiowa/napcat-docker` 等镜像 **2026-11-16 从 Docker Hub 删除**，`NapNeko/NapCatQQ` 仓库已清空，别再用老教程 |
| go-cqhttp | ❌ 停更 | 上游早已停止维护 |

> 本文件早期版本是 NapCat 教程，NapCat 下架后改写为通用版本，
> 具体实现端以 NeroNet 为例；其它实现端只要满足上面的 OneBot 11 约定即可。

## 2. 服务器规格

| 项目 | 要求 | 说明 |
|---|---|---|
| 系统 | Ubuntu 22.04 / 24.04 / 26.04 x86_64 | 阿里云、腾讯云轻量都行 |
| CPU | 2 核 | 本站 ~300MB，QQ 客户端 + 转换层 1.5–2GB |
| 内存 | **4 GB** | 2GB 容易 OOM |
| 磁盘 | 40 GB | QQ 客户端 + 消息缓存 |
| 地域 | **内地优先**，香港备选 | 只跑机器人时内地零备案 |
| 带宽 | 3 Mbps 够用 | 只有文字/图片消息 |

### 内地还是香港？

**只跑机器人 → 内地更好，而且不需要备案。**

机器人转换层和本站服务在同一台机器上，消息上报走 `127.0.0.1`，全程不出公网，
所以**不需要域名、不需要 80/443、不需要备案**。

| | 内地服务器 | 香港服务器 |
|---|---|---|
| 只跑机器人（本机互调） | ✅ 零备案 | ✅ 零备案 |
| 同时开网页给别人访问 | ❌ 域名解析到内地 IP 必须备案 | ✅ 免备案 |
| QQ 登录风控 | 相对更低（同城 IP） | 异地登录，风控更高 |
| 到 WG API | 走国际出口，绕一点但可用 | 直连新加坡，更快 |

> 网页版继续放 Cloudflare（`pr.wows-tool.top`），和机器人互不影响——不必同机。

系统装好后：

```bash
sudo apt update && sudo apt install -y curl git
# 中文字体：战绩图是服务端用 librsvg 画的，没有 CJK 字体会变方块
sudo apt install -y fontconfig fonts-noto-cjk
# 机器人需要虚拟显示（QQ 客户端是 GUI 程序）
sudo apt install -y xvfb x11vnc
```

> 确认字体：`fc-list :lang=zh | head`，至少要有 Noto Sans CJK。
> Docker 不是必须的，直装也能跑；`apt install -y docker.io` 装的是发行版自带版本。

## 3. 部署本站服务

```bash
sudo apt install -y nodejs npm   # 需要 Node >= 20
sudo git clone https://github.com/JiangYiJiang/wows-pr-lab.git /opt/wows-pr
cd /opt/wows-pr && sudo npm ci --omit=dev
```

写 `/etc/wows-pr.env`：

```bash
WG_APP_ID=<你的 Wargaming app_id>
PORT=5173
HOST=127.0.0.1
# 机器人回消息用的 token，与实现端里配的 Secret 保持一致
ONEBOT_TOKEN=<openssl rand -hex 24 生成一串>
# 可选：卡片图底部显示来源
ONEBOT_SITE_ORIGIN=https://pr.wows-tool.top
```

systemd（模板见 `deploy/wows-pr.service`）：

```bash
sudo cp /opt/wows-pr/deploy/wows-pr.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wows-pr
systemctl is-active wows-pr          # active
curl -s localhost:5173/api/meta | head -c 120; echo
curl -s -o /tmp/card.png "localhost:5173/card/player?q=JiangYi_HuaiXi" && file /tmp/card.png
```

最后一条要输出 `PNG image data, 900 x …`。

## 4. 接 NeroNet

NeroNet 不实现协议，它**挂载到已经登录的 QQ 客户端**上，由客户端跑协议。
所以它没有签名环节，也不需要白名单。

1. 从 [Releases](https://github.com/RinkaSK/NeroNet/releases) 取 `NeroNet-<ver>-linux-x64-with-node.tar.gz`
   （服务器在国内时用 `https://gh-proxy.com/` 前缀加速）。
2. 官方**不发布 Docker 镜像**，`-docker.zip` 里只有 Dockerfile，要自己 build；
   想省事就走直装 + `Xvfb`。
3. 装官方 Linux QQ（deb）并用 `Xvfb` 起一个虚拟桌面，扫码登录小号。
4. NeroNet 默认监听 `127.0.0.1:3000`（HTTP）与 `3001`（正向 WS），
   管理界面 `127.0.0.1:5099`，令牌在 `data/config/local-token`。
5. 在 NeroNet 的 OneBot 配置里：
   - **HTTP 服务**：**`0.0.0.0:3000`**（不是 `127.0.0.1`，见下方第一个坑），Secret 填 `ONEBOT_TOKEN`
   - **HTTP 上报**：`http://172.18.0.1:5173/api/onebot/event`（容器走 Docker 桥关网关，不是 `127.0.0.1`），Secret 同上

> 上报地址走内网，**不要暴露公网**。
> 管理界面也不要暴露：需要时用 `ssh -L 5099:127.0.0.1:5099 ubuntu@<公网IP>` 隧道过去。

### 实机踩到的两个坑

**坑 1：HTTP 服务 host 必须 `0.0.0.0`。**
容器里写 `127.0.0.1:3000` 时，Docker 的端口映射从 `172.18.0.2` 进来，连不上，
宿主访问表现为 `curl: (56) Recv failure: Connection reset by peer`。
改成 `0.0.0.0` 后 `/proc/net/tcp` 从 `0100007F:0BB8` 变成 `00000000:0BB8` 才正常。

**坑 2：改配置后只重启 gateway，不要 `docker restart`。**
`docker restart` 会丢掉 QQ 登录态，回到扫码页。正确做法：

```bash
sudo docker exec -u root neronet pkill -f "app/index.mjs gateway"
# supervisor 会在约 10 秒后自动拉起，QQ 进程不受影响
```

日志里看到 `[Gateway] independent upper started (OneBot http-default, ws-default, wows-pr, ...)` 即生效。

**鉴权：NeroNet 用的是 HMAC 签名，不是 Bearer。**
它发 `X-Signature: sha1=<hex HMAC-SHA1(secret, body)>`。
本站后端三种都认（`Authorization: Bearer` / `X-Signature` / `?access_token=`），
拒绝时会在日志打印实际收到的内容：

```
[onebot] reject: {"auth":"(none)","sig":"sha1=…","query":"(none)","ua":"…"}
[onebot] auth via hmac        # 通过时会这样记一行
```

## 5. 验证

本地已验证过的行为（用一个假实现端 POST 模拟事件）：

```bash
curl -s -X POST localhost:5173/api/onebot/event \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $ONEBOT_TOKEN" \
  -d '{"post_type":"message","message_type":"group","group_id":1,"user_id":2,
       "raw_message":"wws JiangYi_HuaiXi","message_id":123,"sender":{"nickname":"t"}}'
```

返回 `204`，并且实现端那边应该收到一条 `send_group_msg`。

真实环境：群里发 `wws 昵称`（或直接 @ 机器人 + 昵称），应回一张战绩卡片图。

绑定（`wws bind asia 昵称` / `wws me` / `wws unbind`）只在这条通道可用，数据落在 `data/bindings.json`。
圈人查（`wws @群友`、`wws pk @甲 @乙`）同样只在这条通道可用——它读的就是上面这张绑定表。
服务以 `wows` 用户跑，所以第一次部署后要给它写权限：

```bash
sudo mkdir -p /opt/wows-pr/data
sudo chown -R wows:wows /opt/wows-pr/data
sudo chmod 750 /opt/wows-pr/data
```

rsync 已排除 `data/`，后续部署不会删掉绑定。

## 6. 保活与备份

```bash
# 让 QQ 客户端和转换层都跟着 systemd 走，掉线自动拉起
systemctl status wows-pr          # 本站
# 转换层建议同样写成 systemd 单元，Restart=always

# 备份登录态（换机器时不用重新扫码）
sudo tar czf ~/qq-data-$(date +%F).tgz /opt/<实现端数据目录>
```

## 7. 排错

| 现象 | 排查 |
|---|---|
| 群里发消息没反应 | `journalctl -u wows-pr -f`；NeroNet 侧看 `docker exec neronet tail -5 /data/bot/logs/neronet-*.log` |
| 日志 `oneBotHttpPostFailed … TimeoutError` | 容器打不到宿主的端口：上报地址要用 `172.18.0.1`（桥网关），不是 `127.0.0.1` |
| 返回 401 | 看服务端 `[onebot] reject:` 那行；三种鉴权都不匹配说明 Secret 不一致 |
| 宿主 `curl: (56)` 连接重置 | NeroNet 的 HTTP 服务 host 写成了 `127.0.0.1`，改 `0.0.0.0` 后只重启 gateway |
| 掉登录要重新扫码 | 用了 `docker restart`；改成 `pkill -f "app/index.mjs gateway"` 热重启 |
| 图片是方块 | 装 `fonts-noto-cjk` 后 `systemctl restart wows-pr` |
| 图片接口 500 | `npm ls sharp`；缺 sharp 时会自动退回纯文本 |
| 掉线 | 重新扫码；检查是否被风控（换号更稳） |

## 8. 切回官方机器人

停掉实现端，在 `/etc/wows-pr.env` 填 `QQ_APP_ID` / `QQ_CLIENT_SECRET`，
回调地址指向 `https://<域名>/api/qq/webhook` 即可，代码不用改。
