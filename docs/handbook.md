# 战舰世界 PR 实验室 · 项目手册

> 写给准备一起做这个项目的人。看完这份文档，你应该能：
> ① 在本地把它跑起来；② 知道每个文件在干什么；③ 知道分数是怎么算出来的；
> ④ 知道现在卡在哪、下一步要做什么。

最后更新：2026-12-10 ｜ 当前线上版本：`main@413fe21`

---

## 0. 一页速览

| 项目 | 内容 |
|---|---|
| 是什么 | 《战舰世界》(World of Warships) 玩家数据分析站 + QQ 群机器人 |
| 线上 | <https://pr.wows-tool.top>（Cloudflare Workers）<br>自建节点 `http://<IP>:5173`（Node，带机器人） |
| 技术栈 | 后端纯 Node 20+/Cloudflare Workers，前端原生 HTML+CSS+JS（无构建）、SVG 手绘图表、`sharp` 出图 |
| 规模 | 62 个文件、约 1.17 万行（含数据 JSON 与第三方 vendor） |
| 数据 | Wargaming 官方 API + wowsdb 公开基准表 + 游戏客户端拆包的中文船名 |
| 许可 | 个人研究用途，不商用 |

一句话：**把「你打得怎么样」这件事，从一堆原始数字变成一张能看懂、能比的图。**

---

## 1. 我们在解决什么问题

### 1.1 现有工具的痛点

| 工具 | 问题 |
|---|---|
| wows-numbers | 只有 PR 一个数，不解释为什么；七维数据不展示；国内访问被 Cloudflare 拦 |
| wowsdb | 有七维，但权重不公开、不可调；不提供逐船明细的对比视图 |
| 官方 API | 只有原始计数（伤害、击杀……），没有任何"相对水平"的判断 |

我们做的事：**把"相对水平"这件事拆开、摊平、允许玩家自己调权重**，并且给出可信的百分位。

### 1.2 三条设计原则

1. **同一把尺子**：同一艘船 = 同一基准 = 同一分母。跨船比较必须先归一到"相对同船基准"。
2. **承认不确定**：10 场的船和 300 场的船不该等权。小样本要收缩，结论要给置信度。
3. **可解释**：任何分数都要能点开看到"哪一维拉高/拉低了它"，而不是一个黑箱数字。

---

## 2. 现在已经能用的东西

### 2.1 五个页面

| 路由 | 名称 | 做什么 |
|---|---|---|
| `/` | PR 计算器 | 输入昵称 → 0–3000 评级、百分位、分布曲线、七维条形、按舰种汇总、逐船明细（翻页/筛选/排序） |
| `/ship.ship?q=&sid=` | 单船详情 | 这条船的单船分、队内排名、七维 vs 同船全服基准、命中率、最近战斗 |
| `/pk?a=&b=` | 玩家 PK | 同船对决：只比两人都打过的船，天平 + 逐船胜负表 |
| `/valuation?q=` | 港口估值 | 全港资产折算成达布隆，四张 Voronoi 资产图 |
| `/vpk?a=&b=` | 船坞估值 PK | 两人港区按真实面积对比 |

> 注：`/ship` 的真实路由是 `/ship.html?q=&sid=`，Node 版做了无后缀兼容。

### 2.2 QQ 群机器人

群里发 `wws 昵称`（或 `@机器人 昵称`），回一张 1280×1404 的战绩卡（图片）。

支持的指令：

| 指令 | 别名 | 输出 |
|---|---|---|
| `wws 昵称` | `/pr` `查询` `评级` `ps` | **图片**（战绩卡） |
| `wws pk A B` | `/pk` `vs` `对比` | 文字 + **图片**（PK 战报卡） |
| `wws value 昵称` | `估值` `估价` `资产` `zd` `valuation` | 图片（港口估值卡） |
| `wws vpk 甲 乙` | `估值pk` | 图片（港口估值 PK，圆面积比总价值） |
| `wws bind asia 昵称` | `绑定` | 文字（绑定结果） |
| `wws me` | — | **图片**（自己绑定账号的战绩卡） |
| `wws @群友` | — | **图片**（这位群友绑定账号的战绩卡） |
| `wws pk @甲 @乙` | — | **图片**（两位群友绑定账号的 PK 战报） |
| `wws unbind` | `解绑` | 文字（解绑结果） |
| `wws 帮助` | `/帮助` `help` `?` | 文字（指令表） |

> 绑定只支持亚服（`asia`）：PR 的评分基准是按亚服样本拟合的，`wws bind eu` 这类会被直接拒绝。
> 绑定信息存在服务器本地 `data/bindings.json`，按发消息的 QQ 号记，部署不会覆盖。
> 圈人查（`wws @群友`、`wws pk @甲 @乙`）读的就是这张绑定表；对方没绑会提示让他先 `wws bind`。

### 2.3 战绩卡长什么样

卡片信息层级（对齐 Kokomi 那类工具的观感，但颜色语义是我们自己的）：

```
昵称 / 区服 / 账号ID / 公会 / 注册时间
评级条： 「良好」 距离下一评级 +8      PR 1,993
五项概况： 场数 · 胜率 · 场均伤害 · 场均击杀 · 场均经验
船只数据： 航母/战列/巡洋/驱逐/潜艇 × (场数/PR/胜率/伤害/击杀/经验)
等级数据： II–XI 级 × 同上
分数分布： 全服人群曲线 + 你的位置
```

颜色是**绝对刻度**（不是每张卡自己重新标定），所以不同玩家的同一列可以直接比：
场数按 log10(1..3000)、伤害/击杀/经验/胜率按比值、PR 按 scoreOf 映射，统一走一条 0→282° 的色相带（红→紫）。

---

## 3. 系统架构

### 3.1 为什么有两套运行时

早期部署在 Cloudflare Workers（免费、全球 CDN、免运维），后来要做 QQ 机器人，需要：

- 常驻进程（Workers 没有）
- `sharp` 渲染 PNG（Workers 跑不了原生二进制）
- WebSocket / 长连接（Worker 不适合）

于是变成**一套业务代码 + 两个入口**：

```
                    ┌────────────────────────────┐
   浏览器 ──HTTPS──▶ │ Cloudflare Worker          │
                    │  worker/index.js           │
                    │  + Workers Assets(静态资源) │
                    └──────────┬─────────────────┘
                               │ 复用
                    ┌──────────▼─────────────────┐
                    │ app/*  业务核心（纯 JS）     │
                    │  scorer / shipdetail /     │
                    │  pkcompare / valuation /   │
                    │  card / fleet / portauth   │
                    └──────────┬─────────────────┘
                               │ 复用
   QQ 群 ──OneBot──▶ NeroNet ──▶ app/server.js (Node, 5173)
                                  ├─ /api/*        查询
                                  ├─ /card/player  出图（仅 Node）
                                  └─ /api/onebot/event 机器人入口
```

**关键约定**：`app/` 下的模块全部是纯函数（输入数据、输出结构），不碰 IO；`server.js` 与 `worker/index.js` 各自负责取数、缓存、鉴权。这样同一份算法不会两边漂移。

### 3.2 一次查询的数据流

```
用户输入昵称
  → account/list (昵称 → account_id，支持纯数字 ID 直查)
  → account/info (账号级总计、注册时间)
  → ships/stats (逐船战绩，一次拿全)
  → encyclopedia/ships (船名/类型/等级，批量 ≤80)
  → clans/accountinfo + clans/info (公会名，缓存 24h)
  → scorer.scoreAccount()  ← baselines.json + sigma + calibration.json
  → JSON 返回 → 前端 SVG 画图 / 卡片渲染 PNG
```

---

## 4. 代码地图

### 4.1 后端核心 `app/`

| 文件 | 职责 | 关键导出 |
|---|---|---|
| `scorer.js` | **评分核心**：单船 z → 加权 C → 收缩 → 账号聚合 → 校准 | `scoreAccount`, `shipComposite`, `WEIGHTS`, `DIMS`, `scoreOf` |
| `shipdetail.js` | 单船详情结构：本船 vs 同船基准、百分位、队内排名 | `buildShipDetail` |
| `pkcompare.js` | 玩家 PK：L1 总账 + L2 同船对决（加权、edge、置信度） | `buildPk` |
| `valuation.js` | 港口估值：船池折算达布隆、舰种/等级分布 | `computeFleet` |
| `fleet.js` | 取玩家 `private.port`（需要 WG 授权） | `getPortShipIds`, `isTokenError` |
| `portauth.js` | WG OpenID 授权流程、Cookie 签名、分享状态 | `openToken`, `shareCookie` |
| `snapshot.js` | 船池快照存储（Worker 用 KV，Node 用文件） | `save/load/remove` |
| `card.js` | 战绩卡：手写 SVG → `sharp` 光栅化 PNG | `playerCardSvg`, `renderPng` |
| `onebot.mjs` | OneBot 11 适配层：收事件、解析指令、调实现端发消息 | `handleOneBot`, `stripCq` |
| `server.js` | Node 入口：路由、缓存、限流、静态服务、机器人接入 | — |
| `build_calibration.js` | 由人群样本生成 baselines/shipmeta/calibration（历史脚本） | — |
| `build_static_calibration.js` | **当前使用的**校准生成器（只吃 wowsdb 公开档位，不自行采样） | — |

### 4.2 Worker 入口 `worker/`

| 文件 | 职责 |
|---|---|
| `index.js` | 路由分发 + KV 缓存 + CORS；复用 `app/` 的算法 |
| `qq/handler.js` | QQ 官方机器人 webhook：Ed25519 验签、5 秒内 ACK、异步处理 |
| `qq/format.js` | 消息文案（文字版，`onebot.mjs` 也复用） |
| `qq/api.js` | 调 QQ 开放平台发消息 |
| `qq/sign.js` | 回调校验签名 |
| `qq/vendor/` | Ed25519 实现（第三方，带 LICENSE） |

### 4.3 前端 `app/public/`

| 文件 | 说明 |
|---|---|
| `index.html` + `app.js` | PR 计算器：搜索结果、分布曲线、七维条、权重编辑表、逐船表 |
| `ship.html` + `ship.js` | 单船详情 |
| `pk.html` + `pk.js` | 玩家 PK |
| `valuation.html` + `valuation.js` | 港口估值 |
| `vpk.html` + `vpk.js` | 船池对比 |
| `voronoi-chart.js` + `vendor/d3-*` | 资产树图（d3-voronoi-treemap，本地 vendor 约 62 KB） |
| `style.css` / `chart.css` | 深色主题、响应式、打印样式 |

### 4.4 数据 `app/data/`

| 文件 | 大小 | 内容 | 来源 |
|---|---|---|---|
| `baselines.json` | 90 KB | 937 艘船的同船全服基准（场均伤害/击杀/侦察/抗伤/占点/存活/胜率） | wowsdb 公开基准表（逐页抓取后去重） |
| `shipmeta.json` | 119 KB | ~905 艘船的名字/类型/等级/国籍/slug | `encyclopedia/ships` + 客户端 `zh_sg` 中文名 |
| `calibration.json` | 30 KB | 1001 个分位点 + 人群分布曲线 + 6 个锚点 | 由 `build_static_calibration.js` 生成 |
| `names_zh_sg.json` | 31 KB | 亚服官方中文船名（`IDS_<id>` 映射） | 游戏客户端 `zh_sg` 语言包 |
| `valuation.json` | 114 KB | 1026 艘船的获取方式与价格 | 百科 + 资源船价格表 |

### 4.5 运维 `deploy/` 与 `.github/`

| 文件 | 作用 |
|---|---|
| `bootstrap.sh` | 一键部署到自建服务器（Node + 字体 + systemd + Caddy + 可选 OneBot） |
| `wows-pr.service` | systemd 单元（`User=wows`, `Restart=always`） |
| `wows-pr.env.example` | 环境变量样板（真实值放服务器 `/etc/wows-pr.env`） |
| `Caddyfile` | 自动 HTTPS 反代 |
| `.github/workflows/deploy.yml` | push 即部署：rsync → 按需 npm → 重启 → 健康检查 |

### 4.6 文档 `docs/`

| 文档 | 内容 |
|---|---|
| `docs/onebot-deploy.md` | OneBot 实现端选型与部署、NeroNet 实机踩坑 |
| `docs/cd-github-actions.md` | CI/CD 一次性配置（密钥、sudoers、secrets） |
| `docs/qq-bot-deploy.md` | 走官方 QQ 机器人路线的部署教程 |

---

## 5. 数据从哪来

### 5.1 Wargaming 官方 API

- Base：`https://api.worldofwarships.asia/wows/`（不同区服换域名）
- 必须带 `application_id`（32 位 hex），只放环境变量
- 应用类型选 **Mobile/standalone**：`Server` 类型绑定出口 IP，Workers 这类动态出口会被拒
- 限流：每个 app_id 约 **10 req/s**

用到的接口：

| 接口 | 用途 | 备注 |
|---|---|---|
| `account/list` | 昵称 → account_id | `type=exact`，支持前缀搜索 |
| `account/info` | 账号总计、注册时间、公会 | 各项统计只有 `pvp` 一个口径 |
| `ships/stats` | 逐船战绩 | 一次返回全部，约 200–500 KB |
| `encyclopedia/ships` | 船名/类型/等级 | 批量 ≤ 80 个 id |
| `clans/accountinfo` + `clans/info` | 公会名与标签 | 缓存 24 小时 |
| `wows/account/…`(授权) | `private.port` 船池 | 见 5.3 |

**拿不到的东西**（决定了产品边界）：
逐场战斗记录、队友/对手、时间序列、排位分、单野/双排/三排拆分。
所以卡片里没有 Kokomi 那种 `SOLO/DIV2/DIV3/RANK` 表格，改用**等级数据**替代。

### 5.2 基准表（baselines.json）

wowsdb 有一张公开的"每船全服平均"表，但它是**前端分页**的（每页 100 行、约 10 页）。
抓取时要注意 slug 里带 10 位 hash，必须先剥掉才能和 `shipmeta` 对上。

最终得到 937 条有效基准；匹配率 99.6%（个别新船没有基准，直接跳过并计数）。

### 5.3 船池（需要玩家授权）

`private.port` 是私有字段，必须玩家本人授权：

1. 前端跳 `https://api.worldoftanks.asia/wot/auth/login/?application_id=…&redirect_uri=…`
2. 回调拿 `access_token`，服务端立刻用它调一次 `private.port`
3. **只存"港里有哪些船"的快照，不存 token**；快照 30 天过期
4. 分享给他人看时，只暴露快照，不暴露账号绑定

> WG 的 OpenID 登录没有 Redirect URI 白名单，`redirect_uri` 传什么就回跳什么。
> 我们的回调是 `/api/port/callback`，地址按访问域名动态拼。

---

## 6. 评分算法（核心，请务必读完）

### 6.1 七维

| key | 含义 | 备注 |
|---|---|---|
| `dmg` | 场均伤害 | 主输出指标 |
| `frags` | 场均击杀 | |
| `scout` | 场均侦察伤害 | 体现点亮/视野贡献 |
| `pot` | 场均潜在伤害 | 体现承伤 |
| `cap` | 场均占点 | 分布极偏，σ 最大 |
| `surv` | 存活率 | 百分比 |
| `wr` | 胜率 | 百分比 |

### 6.2 单维标准化

```
z_k = clip( ln(实际值 / 同船基准) / σ_k , -3, +3 )
```

- 用**对数比**而不是差值：同样 +10%，1 万和 10 万伤害应当等价
- `σ_k` 是"该维度对数值的经验离散度"，不是拍脑袋的分母：

| 维度 | σ | 说明 |
|---|---|---|
| dmg | 0.40 | 玩家间伤害差异相对集中 |
| frags | 0.55 | |
| scout | 0.45 | |
| pot | 0.30 | 潜在伤害受对局节奏影响，离散小 |
| cap | 1.00 | 占点高度依赖舰种与打法，分布最散 |
| surv | 0.55 | |
| wr | 0.25 | 胜率被队友摊平，个人离散最小 |

- 截断在 ±3：防止极端值（挂机、脚本、代练）把分数拉爆

### 6.3 舰种权重

单位是百分点，每行合计 100：

| 舰种 | 胜率 | 伤害 | 击杀 | 侦察 | 占点 | 抗伤 | 存活 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 战列 BB | 25 | 30 | 25 | 5 | 0 | 15 | 0 |
| 巡洋 CA | 25 | 25 | 20 | 10 | 10 | 10 | 0 |
| 驱逐 DD | 25 | 20 | 15 | 20 | 15 | 5 | 0 |
| 航母 CV | 25 | 30 | 25 | 15 | 0 | 0 | 5 |
| 潜艇 SS | 25 | 25 | 20 | 15 | 10 | 0 | 5 |

**这些是默认值，前端可以改**（100 点制、按舰种分组，改完即时重算，权重会跟着 URL 走，方便分享）。

设计取舍：战列的占点权重为 0（不该让 BB 去占点），驱逐的侦察权重最高（视野是 DD 的主职），存活只在航母/潜艇上有分（水面舰的存活更接近"结果"而非"贡献"）。

### 6.4 单船综合比值 C

```
C = Σ (w_k/100 · z_k)      （权重和不为 1 时自动归一）
```

### 6.5 小样本收缩

```
shrink = n / (n + 30)        n = 该船场次
zs     = C · shrink
```

经验贝叶斯：1 场 → 3%，10 场 → 25%，100 场 → 77%。
效果：一条 1 场 3000 伤害的船不会让总分暴涨。

### 6.6 账号聚合

```
zAcc = Σ(n · zs) / Σ n       （按场次加权，全部船都计入）
```

**所有有战绩的船都算**（`MIN_SHIP_BATTLES = 1`），小样本靠收缩处理，而不是直接丢弃。

### 6.7 分数与百分位

分数是**线性刻度**，与百分位解耦：

```
T = 1500 + 500 · (zAcc + 0.0844) / 0.2443      → clamp 0..3000
```

为什么是这两个常数：用 wowsdb 公开的 6 个百分位档位反推，得到

```
C(ratio) = 0.9156 + 0.2443 · z        R² = 0.9944
```

含义：**中位账号的综合比值只有 0.916（不是 1.0）**——因为基准是按场次加权的，被高活跃玩家抬高了；真实离散度 0.244（不是早先假设的 0.35）。

百分位由 `calibration.json` 的 1001 个分位点插值得到，锚点：

| 百分位 | 分数 |
|---|---:|
| 99% | 2022 |
| 95% | 1608 |
| 82% | 1235 |
| 65% | 990 |
| 45% | 770 |
| 25% | 547 |

### 6.8 两把尺子（重要）

| | 锚点含义 | 公式 |
|---|---|---|
| 账号分 | 1500 = 中位账号 | `1500 + 500·(C+0.0844)/0.2443` |
| 单船分 | 1500 = 该船全服基准水平 | `1500 + 500·C` |

**不能共用一把尺子**：单船 C 的离散度约 0.44，账号 C 只有 0.244（多船平均后压缩）。
如果给单船套账号公式，大部分单船分会顶到 3000 饱和。

### 6.9 置信区间

以**船**为单位估有效样本量（不是场次，因为同一条船的数据高度相关）：

```
nEff = (Σn)² / Σn²
se   = wsd / sqrt(nEff)
ci   = 1.96 · 500 · se / 0.2443
```

页面显示 `±N`。船越多、船间差异越小，区间越窄。

### 6.10 已知的局限

- σ 是经验常数，不是从真实人群拟合的（要做就得采样 1–2 万账号，见路线图）
- 基准表是全服平均，不区分版本强势船
- 七维之间不是正交的（伤害与击杀高度相关）
- 百分位用的是 wowsdb 的人群分布，其样本偏公会玩家（他们自己承认）

### 6.11 一个真实的算例（可以照着算一遍）

数据取自 2026-12-10：`JiangYi_HuaiXi` 的 **加斯科涅**（8 级法战，197 场）。

**第一步：七个维度的 z**

| 维度 | 你的值 | 同船基准 | 比值 | σ | z = ln(比值)/σ | 权重 |
|---|---:|---:|---:|---:|---:|---:|
| 胜率 | 52.79% | 51.80% | 1.019 | 0.25 | **+0.076** | 25 |
| 伤害 | 61,789 | 63,463 | 0.974 | 0.40 | **−0.067** | 30 |
| 击杀 | 0.594 | 0.780 | 0.761 | 0.55 | **−0.496** | 25 |
| 侦察 | 15,470 | 15,977 | 0.968 | 0.45 | **−0.072** | 5 |
| 占点 | 0.736 | 9.100 | 0.081 | 1.00 | **−2.515** | 0（不计分） |
| 抗伤 | 1,280,526 | 1,208,476 | 1.060 | 0.30 | **+0.193** | 15 |
| 存活 | 31.98% | 40.90% | 0.782 | 0.55 | **−0.447** | 0（不计分） |

验算一维：`ln(0.761)/0.55 = −0.2730/0.55 = −0.496` ✓

**第二步：加权得 C**

```
C = (25×0.076 + 30×(−0.067) + 25×(−0.496) + 5×(−0.072)
     + 0×(−2.515) + 15×0.193 + 0×(−0.447)) / 100
  = (1.90 − 2.00 − 12.39 − 0.36 + 0 + 2.90 + 0) / 100
  = −0.0996
```

注意占点那条 −2.515 很吓人，但权重是 0，**对结果完全没影响**——这正是"权重可调"的意义。

**第三步：单船分**

```
tShip = 1500 + 500 × (−0.0996) = 1450.2  →  显示 1,450
```

页面还会标注「队内排名 305 / 413」——按单船分在这名玩家的所有船里排第 305。

**第四步：进账号聚合**

同上可得（示例）：

```
197 场 → shrink = 197/(197+30) = 0.8678
zs = −0.0996 × 0.8678 = −0.0865
```

遍及 413 艘船、6,699 场后：

```
zAcc = 0.1565
T    = 1500 + 500 × (0.1565 + 0.0844) / 0.2443 = 1992.6 → 1,993
pct  = 85.89%    ci = ±72
```

一句话读法：**这条船你打得比全服同船平均略差（1,450），但靠其他船把账号拉到 1,993（超过 85.9% 的账号）。**


---

## 7. API 一览

两个运行时尽量保持一致；只有 `card` 和 `onebot` 是 Node 独有。

| 方法 | 路径 | 参数 | 说明 | Worker | Node |
|---|---|---|---|---|---|
| GET | `/api/meta` | — | 维度、权重、σ、校准元信息、人群分布曲线 | ✅ | ✅ |
| GET | `/api/player` | `q`, `w?` | 玩家总账 | ✅ | ✅ |
| GET | `/api/ship` | `q`, `sid`, `w?` | 单船详情 | ✅ | ✅ |
| GET | `/api/pk` | `a`, `b`, `w?` | 两人对决 | ✅ | ✅ |
| GET | `/api/valuation` | `q` | 港口估值 | ✅ | ✅ |
| GET | `/api/port/login` | — | 跳 WG 授权 | ✅ | ✅ |
| GET | `/api/port/callback` | `code` | 授权回调 | ✅ | ✅ |
| GET | `/api/port/status` | — | 当前授权状态 | ✅ | ✅ |
| POST | `/api/port/share` | — | 开启/关闭分享 | ✅ | ✅ |
| GET | `/card/player` | `q`, `w?` | 战绩卡 PNG | ❌ | ✅ |
| POST | `/api/onebot/event` | — | OneBot 事件入口 | ❌ | ✅ |
| POST | `/api/qq/webhook` | — | 官方机器人回调 | ✅ | ✅ |

`w` 参数是 URL 编码的权重 JSON，不传就用默认值。

**缓存**：两级。进程内 LRU-ish Map（5 分钟）+ Worker KV / Node 文件快照（船池 30 天）。
同一次查询的账目缓存在 `queryPlayer` 层，卡片渲染单独缓存 5 分钟。

---

## 8. 部署与运维

### 8.1 三条部署路径

| 目标 | 方式 | 有机器人 | 有卡片图 |
|---|---|---|---|
| Cloudflare Workers | `npm run deploy` | 官方机器人可 | ❌ |
| Render / Railway | `render.yaml` / `Dockerfile` | 官方机器人可 | ✅（需字体） |
| 自建 Ubuntu | `deploy/bootstrap.sh` | ✅ OneBot | ✅ |

### 8.2 环境变量

| 变量 | 必需 | 说明 |
|---|---|---|
| `WG_APP_ID` | ✅ | WG 应用 ID，绝不出现在代码/仓库里 |
| `PORT` / `HOST` | — | Node 监听，默认 5173 / 0.0.0.0 |
| `ONEBOT_TOKEN` | 机器人 | OneBot Secret，同时用作 Bearer / HMAC key |
| `ONEBOT_API_BASE` | 机器人 | 默认 `http://127.0.0.1:3000` |
| `ONEBOT_SITE_ORIGIN` | 机器人 | 卡片里展示的网址 |
| `QQ_APP_ID` / `QQ_CLIENT_SECRET` | 官方机器人 | 走官方 webhook 时用 |
| `QQ_SKIP_SIGN` | 仅调试 | 跳过验签，**绝不能上生产** |
| `PORT_SNAP` (KV) | Worker | 船池快照命名空间 |

### 8.3 systemd + Caddy

```ini
# /etc/systemd/system/wows-pr.service（仓库里有模板）
User=wows
EnvironmentFile=/etc/wows-pr.env
ExecStart=/usr/bin/node /opt/wows-pr/app/server.js
Restart=always
```

Caddy 负责 80/443 与自动证书，反代到 `127.0.0.1:5173`；ufw 只放行 22/80/443。

### 8.4 CI/CD（push 即部署）

`.github/workflows/deploy.yml`：

```
push main → GitHub Actions → ssh + rsync → /opt/wows-pr
         → 只有 package-lock 变了才 npm install
         → systemctl restart wows-pr
         → curl /api/meta 必须 200，否则 Action 标红
```

配置步骤见 `docs/cd-github-actions.md`（专用密钥、最小 sudo 权限、known_hosts 固定）。
好处：**服务器完全不访问 GitHub**，避开了国内到 GitHub 的 TLS 抖动。

### 8.5 服务器现状（2026-12）

腾讯云轻量 · 上海 · Ubuntu 26.04 · 2 核 3.7 G：

- `/opt/wows-pr`（systemd `wows-pr`，5173）
- NeroNet 容器（挂 QQ 小号，OneBot 3000/3001 → 宿主 127.0.0.1）
- 日志：`journalctl -u wows-pr -f`

---

## 9. 机器人

### 9.1 两条技术路线（都实现了）

| 路线 | 入口 | 优点 | 缺点 |
|---|---|---|---|
| 官方 QQ 机器人 | `/api/qq/webhook` | 合规、稳定、不封号 | 要审核、要域名、只能被动回复、事件受限 |
| OneBot 实现端 | `/api/onebot/event` | 免审核、能看全群消息、可主动发 | 挂真实 QQ，理论上有封号风险 |

代码里两条路的业务逻辑共用 `worker/qq/format.js`，只是传输层不同。

### 9.2 OneBot 实现端怎么选（2026-12 现状）

| 实现 | 状态 | 说明 |
|---|---|---|
| **NeroNet** | ✅ 在用 | 挂在已登录的 QQ 客户端上，不需要签名服务 |
| Lagrange.Core | ⚠️ | 需要签名 API，2026 起改成白名单制，自用成本太高 |
| NapCat | ❌ | 2026-11-16 从 Docker Hub 整体下架，仓库清空 |
| go-cqhttp | ❌ | 停更 |

### 9.3 NeroNet 实机踩的坑（都写进 `docs/onebot-deploy.md` 了）

1. **HTTP 服务必须绑 `0.0.0.0`**：Docker 端口映射从 `172.18.0.2` 进来，绑 127.0.0.1 会连接重置
2. **上报地址必须是 `172.18.0.1`**（桥网关），不是 127.0.0.1
3. **改配置只重启 gateway**：`pkill -f "app/index.mjs gateway"`，`docker restart` 会掉登录态
4. **鉴权是 HMAC**：它发 `X-Signature: sha1=HMAC-SHA1(secret, body)`，不是 Bearer

### 9.4 机器人侧的防刷

- 只响应"@自己"或 `wws` 开头（以及旧指令）的消息，不监听全群
- 同群/同人 3 秒冷却
- `message_id` 去重（Set，上限 2000）
- 文字超过 1200 字截断
- 图片发失败自动退回文字

---

## 10. 已经踩过的坑（工程教训）

这些不值得重复踩，写下来：

| 坑 | 教训 |
|---|---|
| PowerShell `Set-Content` 不指定 `-Encoding utf8` | 中文全变乱码，还毁过一个脚本 |
| `curl \| ConvertFrom-Json` 处理 2MB JSON | 解析失败会把整个 payload 喷进上下文 |
| 单行压缩 JSON 上跑 `git diff` | 输出爆炸，比较请用 node 读字段 |
| `git push` 长时间不返回 | 可能已经成功，用 `git ls-remote` 验远端 ref，别按"卡住"处理 |
| wrangler OAuth 报"无法连接认证服务器" | 看 debug 日志的 HTTP 码，400 = 凭据失效不是网络 |
| `docker restart` 重启 QQ 容器 | 掉登录，要重新扫码 |
| 手写 SVG 用 `y +=` 推进游标 | 混用"相对上一段"和"相对已偏移起点"必然错位 |
| GitHub 在国内服务器上 pull | 时通时断；改成 Actions 主动 push |
| 前端改完页面不生效 | 先看是不是 CDN/浏览器缓存，再怀疑代码 |

---

## 11. 已知问题 / 技术债

按"影响面 × 修复成本"排：

| # | 问题 | 影响 | 备注 |
|---|---|---|---|
| 1 | 没有测试 | 改评分逻辑靠肉眼回归 | 至少该有 scorer 的快照测试 |
| 2 | σ 是经验值 | 百分位可能系统性偏移 | 需要真实人群采样 |
| 3 | Worker / Node 功能不对称 | `/card`、`/onebot` 只有 Node 有 | 有意为之，但要在文档里写清 |
| 4 | 卡片渲染依赖服务器字体 | 缺字体中文变方块 | bootstrap 已装 `fonts-noto-cjk` |
| 5 | 单船分没有百分位 | 只能看 1500 基准，不知"超过多少人" | 需要单船人群分布 |
| 6 | 机器人没有单船指令 | 用户高频需求缺口 | 复用 `/api/ship` + 卡片即可 |
| 7 | 无监控告警 | 挂了要等用户说 | 可加 uptime 探针 |
| 8 | 权重只在 URL 传递 | 机器人固定默认权重 | 需要 `wws 昵称 w=<b64>` |
| 9 | `shipmeta.json` 运行时会被写 | 服务器上新增船会与仓库版本打架 | 应拆成 overlay 文件 |
| 10 | 依赖 WG API 可用性 | 官方抖动时全站不可用 | 可加只读缓存兜底 |

---

## 12. 路线图（接下来做什么）

### P0 · 收尾（1–2 天）

| 任务 | 做法 | 涉及文件 | 验收 |
|---|---|---|---|
| 打通 CI/CD | 生成部署密钥、配 6 个 secrets、空提交触发 | `.github/workflows/deploy.yml` | Actions 绿、`health: 200` |
| 域名 + HTTPS | Caddy 反代 + DNS 解析 | `deploy/Caddyfile` | `https://<域>/api/meta` 200 |
| 机器人上线自检 | `/帮助` 文案补全、群里跟用户对一遍 | `worker/qq/format.js` | 4 条指令都能回 |

### P1 · 用户能直接感知（3–5 天）

| 任务 | 做法 | 涉及文件 | 验收 |
|---|---|---|---|
| `/船 昵称 船名` 指令 | 复用 `/api/ship`，出单船卡 | `app/onebot.mjs`, `app/card.js` | 群里返回单船卡片 |
| PK 出图 | 天平 + 逐船胜负压成一张卡 | `app/card.js`, `app/pkcompare.js` | `/pk` 返回图片 |
| 估值出图 | 舰种/等级堆叠条形 | `app/card.js`, `app/valuation.js` | `/估值` 返回图片 |
| 被拉群自动打招呼 | 监听 group_increase 事件发一次帮助 | `app/onebot.mjs` | 新群自动欢迎 |
| 权重透传 | `/pr 昵称 w=<urlsafe-b64(JSON)>` | `app/onebot.mjs`, `app/server.js` | 带权重查询生效 |

### P2 · 数据质量（1–2 周）

| 任务 | 做法 | 验收 |
|---|---|---|
| 单船人群分布 | 采样 1–2 万活跃账号，按船统计 C 的分位数，替换当前的固定 1500±500 | 单船页显示"超过 X% 的该船玩家" |
| σ 重新拟合 | 用同一批样本估各维 `sigma`，对比当前经验值 | 百分位与 wowsdb 公开档位误差 < 2% |
| 基准版本化 | 按月快照 `baselines.json`，页面标注"基于 2026-12 基准" | 历史分数可复现 |

采样成本参考（实测 1.3 账号/秒）：

| 样本量 | 耗时 | 中位每船样本数 |
|---|---|---|
| 2,000 | ~25 分钟 | 65 |
| 5,000 | ~63 分钟 | 165 |

来源只能靠 `clans/list → clans/info(members_ids)` 枚举公会成员——WG 没有"列出全部账号"的接口。

### P3 · 体验（持续）

- 战绩卡支持主题/尺寸（群聊里 900px 略大）
- 移动端 PK 页逐船表改成卡片流
- 加一个"我的历史"（同账号多次查询的趋势，需要本地存快照）
- 英文界面

---

## 13. 新人上手（30 分钟）

```bash
git clone https://github.com/JiangYiJiang/wows-pr-lab.git
cd wows-pr-lab
npm install

# 去 https://developers.wargaming.net/ 申请 application_id（类型选 Mobile）
$env:WG_APP_ID="你的32位ID"
npm start
# → http://127.0.0.1:5173
```

验证用账号（亚服）：`JiangYi_HuaiXi`、`Reloading_Kawakaze_FOX`。

想看卡片：<http://127.0.0.1:5173/card/player?q=JiangYi_HuaiXi>
想看机器人：需要 OneBot 实现端，见 `docs/onebot-deploy.md`，没有也能跑站点。

### 调试小技巧

- `/api/meta` 能一眼看到当前权重、σ、校准版本——怀疑分数变了先打这个
- `app/server.js` 的缓存是内存 Map，改代码后重启最省事
- 渲染卡片不依赖具体 QQ：`curl /card/player?q=...` 直接存 PNG 看效果

---

## 14. 协作约定

### 分支与提交

- `main` 永远是**可部署**的（push 即上线，见 8.4）
- 大改动开 `feat/xxx` 分支，PR 里贴前后截图
- 提交信息用 Conventional Commits：`feat: / fix: / docs: / ci: / refactor:`
- 一条提交只做一件事；评分逻辑改动必须单独一条，便于回滚

### 代码风格

- 后端 CommonJS（`app/*.js`），机器人适配层用 ESM（`app/onebot.mjs`），**不要混**
- 纯函数放 `app/`，IO 放 `server.js` / `worker/index.js`
- 中文注释可以，但变量名/函数名一律英文
- 前端无构建、无框架，新增库请放 `app/public/vendor/` 并保留 LICENSE

### 评审关注点

1. 这个改动会不会改变**已有玩家**的分数？变了要说明原因
2. 有没有引入对 WG API 的额外请求（额度只有 10 req/s）
3. 前端改动在 390 px 下会不会溢出（`document.documentElement.scrollWidth === 390`）
4. 密钥有没有进仓库

---

## 15. 决策记录（简版 ADR）

| 决策 | 选择 | 理由 |
|---|---|---|
| 前端框架 | 无（原生 JS + 手写 SVG） | 页面就 5 个，引框架反而增加构建与心智负担 |
| 出图方案 | SVG → sharp | 服务器 2–4 G 还要跑 QQ 客户端，Chromium 太重 |
| 校准方式 | 参数化 + wowsdb 档位拟合 | 自采人群样本成本高且不稳定；先保证可复现 |
| 单船 vs 账号刻度 | 两套公式 | 离散度差 1.8 倍，共用会饱和 |
| 权重可调 | 前端 100 点制 + URL 透传 | 不同舰种玩家对"贡献"的定义不同 |
| 机器人传输层 | OneBot 优先 | 官方机器人要审核与域名，且只能被动回复 |
| 部署 | Worker 对外 + 自建节点跑机器人 | 免费 CDN + 常驻进程，各取所长 |
| CI/CD | Actions 主动 push | 服务器在国内，反向拉取不可靠 |

---

## 16. 名词表

| 词 | 含义 |
|---|---|
| PR | 项目内指 0–3000 的综合评级（不是 wows-numbers 的 PR） |
| C | 单船综合比值，七维加权 z 的和 |
| zAcc | 账号级加权综合比值，`Σ(n·zs)/Σn` |
| 收缩 | 小样本向 0 拉回，`n/(n+30)` |
| 基准 | 同船全服平均（按舰种/船区分） |
| σ | 单维对数值的经验离散度 |
| 校准 | 把 zAcc 映射成 0–3000 与百分位 |
| 实现端 | OneBot 协议的 QQ 侧适配程序（NeroNet/Lagrange/NapCat） |

---

## 17. 联系方式与协作

- 仓库：<https://github.com/JiangYiJiang/wows-pr-lab>
- 线上：<https://pr.wows-tool.top>
- 想参与：开 issue 说明你要做的 P0/P1/P2 任务，避免撞车
- 数据/算法问题：先看第 6 节，再看 `app/scorer.js` 的注释，那里写了每个常数的来历

---

## 18. FAQ（新人最常问的）

**Q：为什么不用 React/Vue？**
页面就 5 个，逻辑集中在"取数 + 画图"；手写 SVG 反而更好控制像素（卡片要精确到 1px）。

**Q：为什么有两套后端？**
Worker 免费、CDN 快、免运维，但跑不了常驻进程和原生二进制。机器人必须自建，于是有了 Node 入口。业务逻辑在 `app/` 共用。

**Q：分数为什么不是 wows-numbers 的 PR？**
wows-numbers 的 PR 只有伤害/击杀/胜率三维、固定分母、不解释。我们做的是七维 + 可调权重 + 真实百分位。两者不能互相换算。

**Q：为什么我的分和 wowsdb 不一样？**
三处差异：① 权重不同（我们默认权重来自玩家调研，可改）；② 基准是同一张表，但 wowsdb 按服务器分区计算，我们用的是合并表；③ 账本聚合方式不同（我们按场次加权，且所有船都计入 + 收缩）。

**Q：一条 1 场的船会不会把分数刷爆？**
不会。`shrink = n/(n+30)`，1 场只有 3.2% 权重。

**Q：为什么占点在战列舰上权重是 0，页面上还显示？**
显示是为了"看得见"，权重 0 表示"不参与算分"（会标「不计分」）。这样玩家能判断是不是该去打点，而不是被一个不合理的权重拖分。

**Q：为什么不显示单野/双排/三排/排位？**
WG 的 `account/info` 与 `ships/stats` 现在只返回 `pvp` 一个口径，没有分模式字段。Kokomi 那张卡有，是因为它用了别的数据源或旧接口。

**Q：能不能查别人没授权的船池？**
不能。`private.port` 必须玩家本人走 WG OpenID 授权，我们只存"港里有哪些船"的快照，不存 token。

**Q：机器人为什么要挂真实 QQ？安全吗？**
OneBot 路线的本质是用真实客户端收发消息，理论上有风控风险，只建议自用/小群。合规路线是官方 QQ 机器人（已实现，需审核与域名）。

**Q：改完代码怎么让它上线？**
push 到 `main`，GitHub Actions 自动 rsync 到服务器并重启（约 1 分钟）。详见 8.4。

**Q：本地改了评分公式，怎么确认没算错？**
先 `curl localhost:5173/api/meta` 看常量，再用第 6.11 节的算例手算一条船对比 `tShip`。差异 > 1 分就是有 bug。

**Q：加一条新船的数据要改哪里？**
正常情况下不用改：`shipmeta.json` 缺船时服务端会自动从百科补；但基准（baselines.json）缺的船会被跳过，需要在抓取脚本里补一行基准。

---

## 附录 A：常用命令速查

```bash
# 本地跑起来
npm install && WG_APP_ID=xxx npm start

# 看当前算法参数
curl -s localhost:5173/api/meta | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.dims,j.sigma,j.calibration.version)})"

# 出卡片图
curl -s -o card.png "localhost:5173/card/player?q=JiangYi_HuaiXi"

# 服务器
systemctl status wows-pr
journalctl -u wows-pr -f
docker ps | grep neronet

# 部署（push 后自动）
git push origin main
```

## 附录 B：一次查询会打几个 API

| 步骤 | 请求数 | 缓存 |
|---|---:|---|
| 昵称 → id | 1 | 5 分钟 |
| 账号信息 | 1 | 5 分钟 |
| 逐船战绩 | 1 | 5 分钟 |
| 船名/类型（按需批量） | 1–6 | 24 小时 |
| 公会（有公会才查） | 1–2 | 24 小时 |

冷启动约 6–10 个请求、2–5 秒；命中缓存 < 100 ms。
配额 10 req/s，所以同 IP 的限流是必要的（Node 版对"真实调用"计数，缓存命中不计）。

---

*这份文档会随代码一起更新。改动架构或算法时，请顺手更新对应章节——它比代码更难重建。*

