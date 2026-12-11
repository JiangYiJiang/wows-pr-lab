# wows-pr-lab

《战舰世界》玩家数据分析站点：PR 评级计算、单船详情、玩家 PK、港区资产估值与资产可视化。

**线上地址：** https://pr.wows-tool.top

| | |
|---|---|
| 运行时 | Node 18+（本地 / Render）· Cloudflare Workers（线上） |
| 前端 | 原生 HTML / CSS / JS，无构建步骤 |
| 数据来源 | Wargaming 官方 API · WG ID 授权（`private.port`）· wowsdb 公开基准 |
| 图表 | `d3-voronoi-treemap`（UMD 本地 vendor，约 62 KB） |
| 许可 | 个人研究用途，不商用 |

项目起于 2026-10，最初是 PR 公式的数据抓取与原理拆解研究，后来沉淀成这个站点。

> **想一起做这个项目？先读 [`docs/handbook.md`](docs/handbook.md)。**
> 那份项目手册写清了：架构为什么长这样、评分每个常数怎么来的（附可手算的真实算例）、
> 已经踩过哪些坑、现在有哪些技术债、接下来 P0/P1/P2 要做什么、协作约定。

---

## 页面一览

| 路由 | 功能 |
|---|---|
| `/` | PR 计算器：输入昵称，输出 0–3000 的账号评级与七维拆解 |
| `/ship.html?q=&sid=` | 单船详情：该船数据与同船全服基准逐维对比 |
| `/pk?a=&b=` | 玩家 PK：同船对决，按有效场次加权出结论 |
| `/valuation?q=` | 港口估值：全港资产折算达布隆 + 四张 Voronoi 资产图 |
| `/vpk?a=&b=` | 船坞估值 PK：两人港区圆形图按真实面积对比 |

全部页面只读公开数据，不需要任何登录授权。

---

## 快速开始

### 本地运行（Node）

```powershell
$env:WG_APP_ID = "你的 32 位 application_id"
npm install
npm start                 # http://127.0.0.1:5173
```

也可以用附带脚本：`.\start.ps1 -AppId "你的ID" -Port 5173`。

`application_id` 到 [developers.wargaming.net](https://developers.wargaming.net/) 申请。**只放环境变量，不写进任何文件**，服务端所有请求都由它代签。

港口估值的授权不需要在门户预注册回调地址。WG 的 OpenID 登录没有 Redirect URI 白名单，也不校验回调域名 —— 登录接口里 `redirect_uri` 传什么，认证结果就回跳到什么。本项目的回调是 `/api/port/callback`，地址由访问域名动态拼出（见 `app/portauth.js`）。

唯一需要留意的是**应用类型**：`Server` 类型限制请求来源 IP（最多 5 个），部署在 Cloudflare Workers 这类出口 IP 不固定的环境时必须选 `Mobile`（standalone），否则带 `access_token` 的私有方法会被拒。

### 本地调试 Worker

```powershell
npx wrangler dev --var WG_APP_ID:你的ID    # http://127.0.0.1:8787
```

### 部署

线上跑在 Cloudflare Workers（`worker/index.js` + Workers Assets 提供静态资源）：

```powershell
npx wrangler login                                  # 首次
npx wrangler secret put WG_APP_ID                   # 首次
npx wrangler kv namespace create PORT_SNAP          # 首次，把返回的 id 填进 wrangler.toml
npm run deploy
```

`wrangler.toml` 里的 `[[kv_namespaces]] binding = "PORT_SNAP"` 必须存在，否则 Worker 拿不到 KV，船池快照会退化成 isolate 内存（重启即失效，等于没存）。

备选 Render / Railway：仓库已带 `render.yaml` 和 `Dockerfile`，环境变量填 `WG_APP_ID` 即可。这两条路径没有 KV，快照存进程内存。

### 部署到自己的服务器（含机器人 + 卡片图）

Workers 跑不了 `sharp`，所以 **`/card/player`（QQ 机器人回的战绩图）只在 Node 版可用**。
一台干净的 Ubuntu 22.04/24.04（2 核 4G 起，QQ 客户端 + 转换层要 1.5–2G）上，一条命令装完：

```bash
sudo WG_APP_ID=<你的app_id> ./deploy/bootstrap.sh --domain pr.example.com --onebot
```

脚本会做：装 Node 22 + 中文字体 → 拉代码 → `npm ci` → 写 `/etc/wows-pr.env`（自动生成 `ONEBOT_TOKEN`）→
ufw 只放行 22/80/443（5173 仅内网可达）→ systemd 常驻 → Caddy 自动 HTTPS →
打印 OneBot 实现端的接入参数，并在最后跑一遍自检（`/api/meta` + 渲染一张卡）。

不带 `--domain` 就只跑 IP:5173；不带 `--onebot` 就只部署站点。重复执行安全（会 `git pull` 后重启）。

详细步骤与排错见 [docs/onebot-deploy.md](./docs/onebot-deploy.md)。

> `*.workers.dev` 域名在国内被 DNS 污染，直连超时，必须绑自定义域。

---

## 各页面说明

### PR 计算器 `/`

结果页给出总分、百分位、分数分布曲线、七维雷达式的分项条形图、按舰种的汇总，以及全部舰船逐条明细（可翻页、可筛选）。

评分口径见下方「PR 评分链路」。数据来自 Wargaming 官方 `ships/stats`，只取被查询者本人，不做人群采样。

### 单船详情 `/ship.html`

从结果页的舰船表点进去，看这艘船的具体表现：

- 单船分 + 该玩家队列内排名
- 七维「本船 / 同船全服基准」对比，含超过全服多少百分比
- 场均与单场最高、胜平负、存活率、主炮 / 鱼雷命中率、最近战斗

命中率取 `main_battery` / `torpedoes` 的 shots/hits，**航母不显示**（无主炮 / 鱼雷命中数据）。权重为 0 的维度只展示，标注「不计分」。

### 玩家 PK `/pk`

分两层：

- **L1 总账**：各自总分、百分位、七维 z。z 与权重无关，可以直接比。
- **L2 同船对决**（主判据）：只取两人都打过的船，同船即同一基准、同一分母。

L2 的计算：

```
逐船 ΔC = C_A − C_B
权重  w = n·n/(n+30)，n = min(场次A, 场次B)
edge  = Σw·ΔC / Σw
sdEdge = edge / SHIP_SD            (SHIP_SD = 0.72，单船 C 的离散度)
```

判词按 `|sdEdge|` 分档：<0.15 势均力敌 · <0.40 略占上风 · <0.80 明显更强 · 其余压倒性优势。
置信度用 `se = SHIP_SD/√n_eff`（`n_eff = (Σw)²/Σw²`）算 z 值，`|z| < 2` 记「置信度低」。
护栏：共同船 < 5 艘或共同场次 < 100 时只给 L1；单船样本 < 10 场按 0.55 透明度弱化并标注「样本少」。

### 港口估值 `/valuation`

按亚服当前单价估算玩家港区全部舰船，统一折算成达布隆。

**取价优先级**（单船只取其一，绝不重复计入）：

```
① 煤炭 / 钢铁 / 研发点价格折算（资源船）
→ ② 达布隆价 price_gold
→ ③ 银币白板价 ÷ 1500（四舍五入到十位）
```

**总价值** = 银币 ÷ 1500 + 煤炭 ÷ 10 + 钢铁 ÷ 1 + 研发点 ÷ 2 + 达布隆

**船池来源**：官方 `wows/account/info` 的私有字段 `extra=private.port`（Ships in Port）。这是官方 API 里唯一能读到「一场都没打过的新船」的入口——`ships/stats` 只返回出击过的船：

```
GET wows/account/info?account_id=&access_token=&extra=private.port
→ data[account_id].private.port = [ship_id, ...]
```

它属于私有数据，必须带玩家本人的 `access_token`，因此页面上有一个授权入口：

1. `/api/port/login` 302 到 `api.worldoftanks.asia/wot/auth/login/`，玩家在官网登录；
2. 登录后回跳 `/api/port/callback?status=ok&access_token=…&account_id=…&expires_at=…`；
3. 服务端把令牌封进 HttpOnly Cookie（`wgport`），**不落库、不下发前端**；
4. 查估值时若 Cookie 里的 `account_id` 与查询目标一致，就用它读港口。

令牌有效期受官方限制，**最长两周**，过期后页面提示重新授权。

汇总卡片下方是四张 Voronoi 资产图（按计价货币 / 按舰种 / 按稀有度 / 按国家），详见「资产图」一节。

#### 三种船池口径

| source | 含义 | 含港内 0 场次新船 | 含已卖出 |
|---|---|---|---|
| `official-port` | 本人授权有效，实时读 `private.port` | 是 | 否 |
| `official-snapshot` | 有人授权过，平台留着船池快照 | 是 | 否 |
| `official-played` | `ships/stats` 里 `battles > 0` | 否 | 是 |

后两者不是包含关系、差值方向不定：收藏型玩家 `played` 会被低估，卖船周转的玩家 `played` 反而可能更高。所以 PK 时必须标清口径，详见下一节。

#### 船池快照（让别人的 PK 也能用港口口径）

`private.port` 只有账号本人能读，所以别的玩家来查时天然只能拿到 `played`。为了对齐口径，做了一层**只存船 ID 的快照**：

```
KV key  snap:{account_id}
value   { ids: [ship_id, ...], at: 快照时间（秒）, ver: 1 }
TTL     14 天（binding PORT_SNAP）
```

**存快照而不是存 token**，原因有三：

1. WG 不发 refresh token，`access_token` 两周必然失效，存下来也会静默过期；
2. token 是账号读写凭证，落库后密钥一旦泄露等于全站玩家港口失守；
3. PK 只需要船 ID，快照泄露的最坏结果是「这人某天有这些船」，本就是半公开信息。

写入时机：本人同意共享后，每次带着有效令牌来查自己时顺手刷新（零额外请求）。
读取时机：拿不到实时港口时（没授权 / 过期 / 读取失败）退到快照，`source` 记为 `official-snapshot`。

快照的 `at` 会进缓存键（`val3|q|o{at}`），快照一刷新旧结果自动失效，不会被 10 分钟的缓存挡住。

**共享需要明示同意**，默认不写任何东西：

```
GET /api/port/share?on=1   同意 → 读一次港口写快照，Cookie wgshare=1
GET /api/port/share?on=0   撤回 → 直接删 KV 记录，Cookie wgshare=0
GET /api/port/logout       退出授权 → 连快照一起删
```

页面顶部状态条只在已授权时显示三个短词：`公开港口数据？[允许][不允许]`，选过后变成 `公开港口数据 · 12-02 [撤回]` 或 `不公开港口数据 [公开]`。

### 船坞估值 PK `/vpk`

两位玩家各铺一张「按计价货币」的圆形资产图并排比较，**圆的面积严格正比于港区总价值**。

实现方式是两张图共用同一个 viewBox（`0 0 1000 1000`、`R=494`），只改舞台的像素宽度：

```
w = MAXW · √(total / maxTotal)      MAXW = 430px
∴ 半径比 = √(总值比)，面积比 = 总值比
```

实测 JiangYi_HuaiXi（5,377,470）对 Kaga001（2,057,060）：阶段宽 430 / 266，面积比 2.613，与总值比 2.614 一致（差异来自宽度取整）。

页面还包含：双边总值卡 + 面积条、数据总览表（五类货币 / 船数 / 均价 / 最贵单船 / 船池交集，末列带差值着色）、船池差异（仅 A / 仅 B 持有的艘数、合计价值与最贵 5 艘）。

#### 口径不一致时

两边 `full` 属性（是否含港内未出击的船）不同时，页面不给出任何比较结论：

- 每侧名字后挂口径徽章 `港口`（绿）/ `快照 12-02`（蓝）/ `战绩`（灰），表头、图注同样带；
- 差值列统一显示 `≈`，不显示具体数字，也不做红绿着色；
- 中间的 `×1.13` 倍数改成 `≈1.13`，下方标注 `口径不同`；
- 面积占比条整条不渲染，胜方边框不加高亮。

各自的总值、船数、均价、船池构成照常显示——数据本身是真的，只是不能拿来做加减。

### QQ 机器人 `/api/qq/webhook`

把站内几个查询搬进 QQ 群：发一条 `wws 昵称`，它就回一段文本结果（触发词与 kokomi / yuyuko 那两个机器人一致）。走 **QQ 官方机器人平台**（q.qq.com）的 Webhook 模式，挂在同一个 Worker 上，不需要常驻机器，也不会因为协议端被封号。

| 指令 | 作用 | 等价网页 |
|---|---|---|
| `wws 昵称` | 评级 T 分与七维 | `/?q=昵称` |
| `wws value 昵称` | 港区资产估值 | `/valuation?q=昵称` |
| `wws vpk A B` | 港区估值 PK | `/vpk?a=A&b=B` |
| `wws pk A B` | 两位玩家对比 | `/pk?a=A&b=B` |
| `wws bind asia 昵称` | 把这个 QQ 号绑定到游戏账号 | — |
| `wws me` | 查自己绑定的账号（同 `wws 昵称` 的卡片） | `/?q=昵称` |
| `wws @群友` | 查这位群友绑定的账号 | `/?q=昵称` |
| `wws pk @甲 @乙` | 比两位群友绑定的账号 | `/pk?a=A&b=B` |
| `wws unbind` | 解除绑定 | — |
| `wws 帮助` | 指令列表 | — |

直接 @机器人 喊一个昵称（不带 `wws`）也按评级处理；旧写法 `/pr`、`/估值`、`/pk`、`/帮助` 与 `查询`、`估值`、`pk` 等中文别名仍然可用。

#### 绑定账号（`wws bind` / `wws me`）

一条群消息就能把 QQ 号和游戏账号挂上，之后发 `wws me` 直接出一张自己的卡，不用每次打昵称：

```
wws bind asia JiangYi_HuaiXi     →  绑定成功：JiangYi_HuaiXi（2029861378）· 亚服
wws me                          →  该账号的战绩卡片
wws unbind                      →  已解除绑定
```

- **只有亚服**。PR 的评分基准（`app/data/baselines.json` 与 `calibration.json`）是按亚服玩家样本拟合的，别的区服算出来的百分位没有意义，所以 `wws bind eu` 会被直接拒掉并说明原因。
- **第一个词不是区服时整段都当昵称**，所以带空格的昵称也能绑；`wws bind 某人` 与 `wws bind asia 某人` 等价。
- **判定依据是发消息的人**（事件里的 `user_id`），不是群号，所以在哪个群绑定都能在别的群用 `wws me`。
- 存储走 `app/bind.mjs`，一个 JSON 文件（默认 `data/bindings.json`，可用 `BIND_FILE` 覆盖）。部署流水线的 rsync 排除了 `data/`，`--delete` 不会把线上绑定冲掉。

#### 圈人查（`wws @群友` / `wws pk @甲 @乙`）

在群里直接圈人，不用打昵称：

```
wws @某人              →  TA 绑定的账号的战绩卡片
wws pk @甲 @乙         →  两个绑定账号的 PK 战报
wws value @某人        →  TA 的港区估值
```

- 一个参数里混着多个人（`wws @甲 @乙`）会提示改用 `wws pk @甲 @乙`；对方没绑定会提示 `TA 还没绑定账号，让 TA 先发：wws bind asia 游戏昵称`。
- 实现上，OneBot 的 `[CQ:at,qq=123]` 会在解析前换成不可见占位符（`U+2063` + 序号），参数落到查询前再换回绑定表里的 `account_id`，所以 `wws pk @甲 @乙` 的位置关系不会丢；`@机器人自己` 的段会被直接抹掉（那个 @ 只是打招呼）。只给 `message` 数组、没有 `raw_message` 的实现也能用（会先拼成 CQ 串）。
- 官方机器人通道没有绑定表，所以它的帮助里不列这两条。
- 绑定那一刻会把昵称解析成 `account_id` 存下来，所以之后昵称改了也不影响 `wws me`。
- 官方平台那条通道（Cloudflare Worker）是**无状态**的，存不了文件，`wws bind` 会提示改用自建 OneBot 通道。

#### 实现要点

- **先 ACK 再干活**：平台要求 5 秒内响应，而估值接口本身就要 5 秒以上。因此收到事件立刻回 `{"op":12}`，真正的查询与发消息塞进 `ctx.waitUntil()`。
- **回调校验**：配置回调地址时平台发 `op=13`，需要回 `{plain_token, signature}`，其中 `signature = Ed25519(event_ts + plain_token)`。
- **消息验签**：每个事件带 `X-Signature-Ed25519` 与 `X-Signature-Timestamp`，签名体是 `timestamp + 原始 body`；密钥由 Bot Secret 按字节重复到 32 字节作种子派生（WebCrypto 做不了这步，所以用 vendoring 进来的 `@noble/ed25519`，见 `worker/qq/vendor/`）。
- **被动回复有额度**：同一条 `msg_id` 只能回 5 次、60 分钟内有效；消息含 URL 会被平台拒（`40054010`），此时去掉「网页：…」那行用 `msg_seq=2` 重发一次。
- 代码都放在 `worker/qq/`：`sign.js`（seed 派生、验签、回调签名）、`api.js`（取 token 与发群/单聊消息，token 进程内缓存）、`format.js`（纯文本排版，单条 ≤800 字符）、`handler.js`（分发与降级）。

#### 首次接入

1. 在 q.qq.com 建一个机器人，拿到 `AppID` 与 `AppSecret`；
2. 写入两把密钥并重新部署：
   ```bash
   npx wrangler secret put QQ_APP_ID
   npx wrangler secret put QQ_CLIENT_SECRET
   npx wrangler deploy
   ```
3. 在平台「开发设置 → 回调地址」填 `https://pr.wows-tool.top/api/qq/webhook`，勾选群聊与单聊的 `@` 消息事件；
4. 把机器人拉进沙箱群，发 `wws 帮助` 试一下。

本地不连 QQ 也能验证逻辑：`node tools/qq-selftest.mjs`（打桩 fetch，覆盖验签、回调校验、四条指令的排版与 URL 重发，共 34 项断言）。

#### 方案 B：OneBot 11 `/api/onebot/event`（免审核，小群自用）

不想过平台审核、也不需要域名时，可以改走 **OneBot 11 实现端**（推荐 [NeroNet](https://github.com/RinkaSK/NeroNet)）：服务器上跑一个真实 QQ 客户端，用 OneBot 11 协议把消息推给 `POST /api/onebot/event`，我们再调它的 `/send_group_msg` 回消息。

- 复用同一套 `worker/qq/format.js`，所以 QQ 与 OneBot 两条通道的排版完全一致；
- 鉴权用 `Authorization: Bearer $ONEBOT_TOKEN`（实现端里的上报 Secret 与它保持一致）；
- 只响应「@了机器人」或「以指令开头」的消息，同一群 3 秒限流、`message_id` 去重，避免刷屏；
- 回的是**一张战绩卡片图**（`/card/player` 渲染），不是纯文字；
- **代价**：违反腾讯协议，账号可能被封，必须用小号。完整步骤见 [docs/onebot-deploy.md](./docs/onebot-deploy.md)。

> 老的 NapCat 镜像 2026-11-16 已从 Docker Hub 下架，网上教程大多失效；
> 实现端的选择与现状见文档第 1 节。

#### 战绩卡片样式

卡片由 `app/card.js` 的 `playerCardSvg()` 手写 SVG、再用 sharp 转 PNG（**固定 1280 宽**，玩家卡 1280×1404，不依赖 Chromium）。自上而下：查询时间 → 昵称/区服/公会/注册时间 + 右上头像 → 评级条 → 五项 KPI → 船只数据 → 等级数据 → 分数分布曲线（底下一行「超过 x% 的玩家」）。没有页脚，底部留白收在 26px。

- **档位尺度（9 档）**：评级条底色、「你 xxxx」气泡、PR 数字都取该玩家所属档位的颜色——

  | PR | 档位 | 色 |
  |---|---|---|
  | < 600 | 还需努力 | 红 `#ef4444` |
  | 600–999 | 低于平均 | 橙 `#f97316` |
  | 1000–1349 | 平均水平 | 黄 `#eab308` |
  | 1350–1599 | 好 | 浅绿 `#4ade80` |
  | 1600–1799 | 很好 | 深绿 `#16a34a` |
  | 1800–1999 | 非常好 | 蓝 `#3b82f6` |
  | 2000–2249 | 大佬水平 | 紫 `#a855f7` |
  | 2250–2499 | 神佬水平 | 深紫 `#7c3aed` |
  | ≥ 2500 | 战舰仙人 | 炫彩（`url(#rb)` 渐变） |

  同一套尺度也用于网页的 `BANDS`（`app/public/{app,ship,pk}.js`），保证网页与卡片口径一致。
#### PK 战报卡片

`wws pk A B` 回复一张 1280 宽的 PK 战报图（`app/pkcard.js` 的 `pkCardSvg()`，同样走 sharp）。宽度与战绩卡片统一（`card.js` 导出的 `CARD_WIDTH`），高度随内容走。

自上而下：查询时间 → 左右昵称/账号（A 蓝 `#4cc9f0`、B 黄 `#f2c14e`）→ 比分面板（双方 PR + 档位 + 前百分比，中间差值/维度胜负）→ 雷达对比（七维 z 值雷达 + 分舰种 PR 雷达并排，每根轴标出双方数值）→ 七维对比 → 分舰种对比。

- **七维雷达**：z 值映射成 `0.5 + 0.36z`（z=0 落在半幅），四圈网格，外侧标 `A值 / B值`。
- **分舰种雷达**：半径直接线性映射 `PR/3000`（内圈 0、外圈 3000），舰种 PR 由 `scorer.js` 的 `scoreOf(zs)` 算出。
- **对比条**：每条固定长度，按两值比例左右涂蓝/黄，数值写在各自段内（段太窄挪到条外侧），条右侧固定列给 `A − B` 差值（七维是 z 之差，舰种是 PR 之差）。
- 对手隐藏战绩时 B 侧数值显示 `—`、条形整段为 A 色、差值显示 `—`。
- **分数分布曲线**沿用 `url(#rb)` 线性渐变（红 `#ff6b6b` → 橙 → 黄 → 绿 → 青 → 紫 `#8b7cf6`），左端＝差、右端＝好；玩家气泡与竖线用上面那张表里的档位色。
- **顶部不显示品牌名**，只留一行「查询时间 yyyy-mm-dd hh:mm」（可用 `playerCardSvg` 的 `opt.queriedAt` 指定时间，默认当下）。
- **头像**：Wargaming 官方 API **不提供**玩家头像（`account/info` 只有 account_id / nickname / 统计等 14 个字段），所以头像靠约定目录内的文件：
  `app/public/avatar/<account_id>.png`（也认 `.jpg` / `.jpeg` / `.webp`），由 `app/server.js` 的 `avatarDataUri()` 读成 data URI 后交给 SVG 裁圆。
  没有文件就退回默认的舰影徽章；部署流水线的 rsync 对 `app/public/avatar/` 做了排除，服务器上直接放图不会被覆盖。

## 接口一览

| 接口 | 返回 | 缓存 |
|---|---|---|
| `GET /api/player?q=` | 总分、七维、逐船明细 | 10 分钟 |
| `GET /api/ship?q=&sid=` | 单船详情与同船基准对比 | 5 分钟 |
| `GET /api/pk?a=&b=` | 两人 L1 总账 + L2 同船对决 | 5 分钟 |
| `GET /api/valuation?q=` | 分项汇总、逐船明细、汇率、单价库版本 | 10 分钟 |
| `GET /api/meta` | 权重、校准参数、样本规模 | — |
| `GET /card/player?q=` | 战绩卡片 PNG（1280×1404，服务端 SVG + sharp 渲染） | 5 分钟 |
| `GET /card/pk?a=&b=` | PK 战报 PNG（1280×约 1500，服务端 SVG + sharp 渲染） | 5 分钟 |

`/card/player` 是给机器人用的图（1280×~1400）：昵称/区服/公会/注册时间 + 评级条（含距下一评级）+ 五项概况 + 按舰种与按等级的明细表（场数/评分/胜率/伤害/击杀/经验）+ 底部人群分布曲线标出玩家位置。它需要 `sharp`（已在 `dependencies`）和系统 CJK 字体（`fonts-noto-cjk`）；两者缺失时机器人会自动降级回纯文本。

机器人入口（只在本机/服务器跑 `app/server.js` 时可用，Worker 上只有官方 webhook）：

| 接口 | 作用 |
|---|---|
| `POST /api/qq/webhook` | QQ 官方平台回调（Ed25519 验签） |
| `POST /api/onebot/event` | OneBot 11 事件（NeroNet 等实现端，Bearer Token，需 `ONEBOT_TOKEN`） |

授权与快照（不返回业务数据）：

| 接口 | 作用 |
|---|---|
| `GET /api/port/login?to=` | 302 到 WG 登录页，`to` 记在 10 分钟 Cookie 里 |
| `GET /api/port/callback` | 收 `access_token`，封进 HttpOnly Cookie `wgport`，回跳 `?auth=ok&q={account_id}` |
| `GET /api/port/status` | 授权状态 / 到期时间 / 昵称 / 共享意愿 / 快照时间 |
| `GET /api/port/share?on=1\|0` | 同意或撤回港口船池共享，撤回会真的删 KV |
| `GET /api/port/logout` | 清 Cookie，连快照一起删 |

`q` 可以是昵称或 account_id。**解析顺序：昵称优先**——纯数字输入也先做一次「完全同名」昵称匹配（`account/list?type=exact`），命中就按昵称走，没命中才当 account_id；否则昵称恰好是纯数字的玩家会被误判成同号 ID 而查不到人。非纯数字输入按 `account/list` 的 exact → startswith 依次匹配。非 ASCII 昵称（国服常见）会跳过昵称搜索，因为 WG 的 `account/list` 会直接报 `INVALID_SEARCH`。`/api/player` 与 `/api/pk` 额外支持 `&w=<JSON>` 传自定义权重（每舰种 7 维合计须为 100），前端入口已下线，接口保留。

服务端限流：每 IP 每分钟 60 次真实查询，超出返回 429。

---

## 数据与口径

### PR 评分链路

```
每船每维  z = clip(ln(实际 / 基准) / σ, −3, +3)
→ 舰种权重加权     C
→ 小样本收缩       C′ = C · n/(n+30)
→ 按场次加权汇总   Z
→ 映射成账号分     T = 1500 + 500 · (Z + 0.0844) / 0.2443
```

几个常数不是拍脑袋定的：

- `0.2443` 是综合比值的真实离散度，由 wowsdb 公开的 6 个百分位档位反推（`C(ratio) = 0.9156 + 0.2443·z`，R² = 0.9944），不是人群实测。旧假设 0.35 过宽，会低估中上水平。
- `0.0844 = 1 − 0.9156`，含义是**中位账号的综合比值低于 1**——基准按场次加权，被高活跃玩家抬高了。
- 单船分不走这条映射，仍是 `1500 + 500·C`。账号分经多船平均后离散度被压缩，两个总体不能共用一把尺子。

基准来自 `app/data/baselines.json`（wowsdb 公开表，937 艘，按场次加权的七维均值）。

### 港口资产估值

| 项 | 口径 |
|---|---|
| 银币船 | 白板船体价 `price_credit`，不算模块与升级品 |
| 银币折算 | 1500 银币 = 1 达布隆 |
| 资源船 | 煤炭 / 钢铁 / 研发点原价折算，**不再计达布隆价** |
| 汇率 | 1 达布隆 = 1 钢铁 = 2 研发点 = 10 煤炭 |
| 取整 | 银币船达布隆等值四舍五入到十位 |

> 为什么不按模块算：官方 API 读不到玩家已安装的模块与升级品，只能白板或理论满配。白板是唯一能对所有账号公平比较的口径。

单价库 `app/data/valuation.json`：1026 艘，按 ship_id 索引，字段 `n` 译名 / `t` 等级 / `y` 舰种 / `na` 国家 / `c` 银币价 / `g` 达布隆价 / `r` 资源价 / `v` 达布隆等值 / `x` 稀有度。与 `亚服_舰船价值数据库.xlsx` 同源，版本更新后重新导出即可。

### 稀有度规则

游戏内五档白 / 绿 / 蓝 / 红 / 金，与单价库同源：

- 银币船：1–10 级白，11 级绿
- 加值 / 资源船：按「等级 + 达布隆价档位」判定
- 强制金：北上、岩城Alpha、阿肯色Beta、阿拉巴马ST、阿拉巴马VL、絮库夫

明细表按稀有度给每行做透明玻璃染色（左侧 3px 色条 + 向右渐隐底纹），稀有度列是带同色圆点的药丸标签。

### 资产图

四张 **Voronoi 树图**（泰森多边形）：整圆按大类先切，大类内部再按单船二次切割，每块面积严格正比于该船的达布隆等值。

- 按计价货币：银币 / 煤炭 / 钢铁 / 研发点 / 达布隆
- 按舰种：潜艇 / 驱逐 / 巡洋 / 战列 / 航母，未匹配归「其他」
- 按稀有度：白 / 绿 / 蓝 / 红 / 金，缺失归「未知」
- 按国家：美 / 德 / 日 / 法 / 苏 / 英 / 意 / 泛亚 / 欧洲 / 泛美 / 英联邦 / 西 / 荷，未匹配归「其他」

**全量绘制，不做 Top-N 合并**。长尾很极端，合并后的「其他」块反而会成为最大扇区，比例失真。代价是单圆 400+ 个叶子节点、布局不到 1 秒（20 次迭代收敛），所以只算当前标签页那一张，算过的结果缓存，来回切换不重算。

配色取色相环上互不重叠的站位，同一大类内部用明度阶梯（13 档 ±42）区分相邻单船。国家色里「德国」刻意用低饱和钢灰——饱和度强行拉到 22% 会和法国的蓝紫同色相。

一级分类名**全部标注**，不设占比门槛：位置取色块的面积质心（凹形、月牙形质心跑到块外时退回最大内接圆心）。字号先按内接圆半径与占比换算的等效半径估一档，插入 DOM 后再用 `getBBox` 量真实文字宽度收紧，但**下限 20 个 viewBox 单位**——整圆直径 988 单位、页面实际约 650px，缩放比 0.66，20 单位约合屏幕 13px，再小就糊了。

取舍是**宁可压边也不缩字**：占比 0.1% 的「未知」只有 3 艘船、色块是贴着圆的细条，标签必然大于色块本身，允许它压到邻块上。为了让压边时仍看得清，文字带深色描边（`paint-order:stroke`）；同时锚点会按文字包围盒四角向圆心收（`pullInsideCircle`），允许压邻块，但不允许飘到圆外的背景上——那样看着像渲染出错。

鼠标进入某个分类的任意色块时，该分类名自动淡出（`.vglabel.off`），避免压住鼠标下的单船提示；移到别的分类时恢复上一个、隐掉当前这个，移出圆外全部恢复。

悬停任一色块，该块以质心为锚点抬起放大并加白描边与投影，同时浮出提示卡（船名 / 等级·舰种·系别·稀有度 / 达布隆等值 / 占比横条 / 占港区比例）。放大倍数按色块尺寸自适应 `k = clamp(1.08, 1.5, 1 + 16/√(bw·bh))`，让大小块的弹起位移接近。

实现细节：高亮用一张固定的 `.vhot` 副本画在 `lay-hover` 层（介于色块层与描边文字层之间，天然盖住相邻块又不遮标签）；指针事件只绑在 `.vcell` 上走事件委托，530 个色块共 3 个监听器；描边层与文字层 `pointer-events:none`，避免线条挡住命中判定。

图表样式抽在 `app/public/chart.css`，`/valuation` 与 `/vpk` 共用。

---

## 项目结构

```
wows-pr-lab/
├── app/
│   ├── server.js                 本地 HTTP 服务 + 全部 API
│   ├── scorer.js                 评分核心
│   ├── shipdetail.js             单船详情聚合
│   ├── pkcompare.js              玩家 PK 对比
│   ├── valuation.js              港口估值核心
│   ├── fleet.js                  港口船池读取（官方 private.port）
│   ├── portauth.js               WG ID 授权：登录地址、令牌 Cookie 封装
│   ├── snapshot.js               港口船池快照（KV / 内存双实现，只存船 ID）
│   ├── build_calibration.js      分布校准表生成
│   ├── build_static_calibration.js  静态校准表导出
│   ├── data/
│   │   ├── baselines.json        同船全服基准（937 艘）
│   │   ├── calibration.json      分布校准参数（v4）
│   │   ├── names_zh_sg.json      亚服舰名（1324 条）
│   │   ├── shipmeta.json         舰船元数据（904 艘）
│   │   └── valuation.json        单价库（1026 艘）
│   └── public/
│       ├── index.html  app.js           PR 计算器
│       ├── ship.html   ship.js          单船详情
│       ├── pk.html     pk.js            玩家 PK
│       ├── valuation.html valuation.js  港口估值
│       ├── vpk.html    vpk.js           船坞估值 PK
│       ├── voronoi-chart.js             Voronoi 资产图（两页共用）
│       ├── style.css   chart.css        样式
│       └── vendor/                      d3 UMD 包（8 个）
├── worker/index.js                Cloudflare Workers 入口
├── wrangler.toml                  Worker 与静态资源配置
├── render.yaml / Dockerfile       备选部署方案
└── start.ps1                      Windows 启动脚本
```

`app/server.js` 与 `worker/index.js` 是同一套逻辑的两个运行时，共享 `scorer.js` / `shipdetail.js` / `pkcompare.js` / `valuation.js` / `fleet.js` / `portauth.js`。改功能要两边同步。

静态路由规则与 Cloudflare Assets 的 `html_handling` 对齐：`/pk` 会自动补成 `/pk.html`。

---

## 注意事项

- `WG_APP_ID` 从未写入任何文件，只存在于运行时环境变量 / Worker Secret。
- 授权拿到的 `access_token` 只存在访客浏览器的 HttpOnly Cookie 里，服务端不落库、不写日志、不下发前端；登出或过期即失效。
- 港口估值依赖玩家自愿授权。**不授权也能用**，只是只统计出击过的船。
- 抓取 wows-numbers 需要住宅节点并过 Cloudflare 人机验证，脚本依赖 `puppeteer-core` + 真实 Edge。
- 浩舰 / wowsdb / wows-numbers 均为第三方站点，数据仅作个人研究，批量抓取与再分发需谨慎。
- Wargaming 数据不得商用。
- 免费实例（Render）闲置 15 分钟休眠，首次访问约 30 秒冷启动，可用 cron-job.org 每 10 分钟请求 `/api/meta` 保活。

---

## 附录：早期研究素材（未入库）

下列文件属于早期工作区产物，**不在本仓库中**（`.gitignore` 已排除），仅作记录。

### 研究报告交付物

| 文件 | 内容 |
|---|---|
| `JiangYi_HuaiXi_战绩报告.html` | 站点数据版报告（wows-numbers 抓取，含 PR 与近 180 天趋势） |
| `Reloading_Kawakaze_FOX_战绩报告.html` | 同上，第二位玩家 |
| `*_官方API版.html` | 官方 API 版报告（无 PR，含七维自算汇总） |
| `PR评级计算原理.html` / `.pdf` | wows-numbers PR 公式拆解 + 算例 + 交互计算器 |
| `wowsdb-PR计算原理.html` / `.pdf` | wowsdb 七维拆解 + 七维总表 + 全量分布 |

报告均已统一为亚服中文舰名（取自客户端 `zh_sg` 语言包）。

### 数据资产

| 文件 | 大小 | 说明 |
|---|---:|---|
| `iwarship_asia_442.json` | 7.4 MB | 浩舰数据库全量（12 张表：舰船 / 主炮 / 穿深 / 防空…） |
| `wowsdb_baseline_full.json` | 181 KB | wowsdb PR 基准全量（937 艘，翻页抓取） |
| `ships_stats_raw.json` | 489 KB | 官方 API 逐船战绩（460 艘） |
| `expected.json` | 116 KB | wows-numbers 期望值表（1050 条） |
| `wowsdb_account.json` | 150 KB | 单账号 176 艘船的 wowsdb 复算结果 |
| `names_zh_sg.json` | 31 KB | 亚服舰名映射（来自客户端语言包，已入库） |

### 采集与生成脚本

| 分类 | 脚本 |
|---|---|
| 官方 API 采集 | `wows_api.js` · `api_fields.js` · `ship7.js` · `ship_detail.js` |
| 站点抓取 | `probe.js` `grab.js` `read.js` `extract.js` `parse.js` `search.js` |
| 代理通道 | `switch.js` `conn.js` `mihomo-ctl.js` |
| wowsdb 基准 | `wdb_net.js` `wdb_page.js` `wdb_scrape_all.js` `parse_baseline*.js` |
| 复算 | `pr_calc.js` `pr_work.js` `wowsdb_calc.js` `wowsdb_full.js` |
| 文档生成 | `build.js` `template.html` `pdf_gen.js` `shot.js` `crop.js` |
| 译名处理 | `build_names.js` `relocalize.js` |

脚本按原相对路径工作：**在 `pipeline` 目录内执行**，输出写到上一级。

### 参考数值

| 项目 | 结果 |
|---|---:|
| JiangYi_HuaiXi wows-numbers PR | 1631（站点 1632） |
| JiangYi_HuaiXi wowsdb PR | 1382（176 艘 / 5674 场） |
| 七维比值 | 伤害 1.246 · 击杀 1.227 · 侦察 1.257 · 抗伤 1.174 · 占点 0.618 · 存活 1.007 · 胜率 1.064 |
