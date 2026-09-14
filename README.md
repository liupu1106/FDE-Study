# FDE-Study

> 用「引导式学习（Guided Learning）」方法掌握 **FDE（Forward Deployed Engineer / 前沿部署工程师）** 能力的陪学仓库。
> 改编自 [chenran818/CFP-Study](https://github.com/chenran818/CFP-Study) 的苏格拉底式 AI 陪学系统——把「CFP 考证陪练」换成「FDE 能力陪练」。

---

## 这是什么 / 不是什么

- **是**：一份可 `clone`、可复用、可交给 AI 教练接着用的 FDE 能力准备体系。包含知识域地图、交互式自学平台、会话记录模板、唯一进度真相文件。
- **不是**：FDE 官方认证教材，也不是一份「背完就能过考」的题集。FDE 目前没有像 CFP 那样的权威统考，本仓库把「考试准备」替换为「能力准备」——目标是让你真能在客户现场审计、评估、部署 AI 方案。

---

## 目录结构

```
FDE-Study/
├── README.md                          ← 本文件（仓库总说明）
├── CLAUDE.md                          ← AI 教练提示词（苏格拉底式陪学协议 + 八域知识体）
├── index.html                         ← 交互式学习平台（单文件、可离线、双击即用）
├── 认证体系对比-Anthropic与腾讯云.md   ← 两份官方认证的对照与来源出处
├── sessions/
│   ├── SESSION-TEMPLATE.md            ← 每次深聊后的会话记录模板
│   └── 2026-09-11/
│       └── session-notes.md           ← （示例）按日期归档的会话笔记
└── progress/
    └── fde-study-tracker.md           ← 唯一真相进度文件（single source of truth）
```

---

## 快速开始

```bash
git clone <你的仓库地址> FDE-Study
cd FDE-Study
```

然后用两种方式配合推进：

1. **自学 + 自测（日常）**——直接双击 `index.html`：
   - 八域课程地图、26 主题逐一点开看「学习目标 + 苏格拉底自测题」
   - 勾选「未开始 / 在学 / 已掌握」，进度自动保存到你的登录账户（服务器 `data/users/<uid>/state.json`，跨设备互通）
   - 顶部实时显示总进度环 + 八域雷达图
   - 选目标（现场交付 / 拿腾讯云证 / 过 Anthropic 面试）自动高亮重点域
   - 🔊 朗读（TTS，浏览器原生 Web Speech API，纯输出无需 Key）；语音识别（STT）/ 语音纠错已于 2026-09-14 移除
   - 📖 每个主题内「查说明」展开参考概述（标注需核对官方文档）
   - 🤖 在线教练模式：填你自己的 API Key + Base + Model，浏览器直连 OpenAI 兼容 / DeepSeek / 通义 / Anthropic / Ollama，流式苏格拉底对话（含本地 CORS 代理方案）
   - 「导出进度」可下载 JSON，辅助同步到下方 tracker
2. **深聊 + 记录（和 AI 教练）**——把 `CLAUDE.md` 连同本仓库交给任意支持 CLAUDE.md 的 AI（WorkBuddy / Claude Code）：
   - 它按苏格拉底式协议陪你讲透每个概念
   - 每次会话后维护 `progress/fde-study-tracker.md`（唯一真相）与 `sessions/YYYY-MM-DD/session-notes.md`

---

## 三步工作流

```
① 自学（index.html）  →  ② 深聊（CLAUDE.md 教练，搞懂卡住的点）  →  ③ 记录（tracker + session-notes）
        ↑                                                              │
        └──────────── 导出平台进度 JSON 辅助同步 ──────────────────────┘
```

- **两套进度不冲突**：`index.html` 的勾选是每日自查（快、本地）；`fde-study-tracker.md` 是跨会话给教练看的权威路线图（含置信度、缺口、计划）。教练以 tracker 为准，平台的 JSON 只作辅助同步。

---

## 知识域速览（融合两证权重，建议值）

| 域 | 名称 | 权重 | 定位 | 来源 |
|----|------|------|------|------|
| A | AI 与生成式 AI 基础 | 12% | 地基 | 腾讯云 ADP FDE 10–15% |
| B | 场景理解与方案设计 | 22% | ⭐ 核心 | 腾讯云 20–25%（官方重点） |
| C | 生产级 AI 工程 | 23% | ⭐ 技术深水 | Anthropic CCAR-F 五大域 |
| D | 应用搭建与原型 | 16% | 交付主力 | 腾讯云 18–22% |
| E | 交付、评测与运维 | 12% | 上线保障 | 腾讯云 10–15% |
| F | 安全合规与责任 AI | 8% | 🔒 必考 | 腾讯云 8–12%（必考） |
| G | 行业落地与案例 | 5% | 迁移能力 | 腾讯云 15–20% |
| H | 角色演进与组织机制 | 2% | 飞轮 | 腾讯云 FDE Competency Model |

> ⚠️ 权重为**融合建议值，非任一机构官方数字**。Anthropic 偏技术深度，腾讯云偏业务广度。目标不同加权不同：拿腾讯云证→重点 B/D/E/F/G；过 Anthropic 系面试→重点 C。详见 `认证体系对比-Anthropic与腾讯云.md`。

---

## 官方体系出处（引用以官方页面为准）

- **Anthropic《Claude Certified Architect – Foundations (CCAR-F)》**（2026-03，Claude Partner Network；被明确称为"直接对应 OpenAI / Anthropic / Palantir 的 FDE 面试"）
  - 来源：<https://www.anthropic.com/learn/certifications>
- **腾讯云《ADP 前沿部署工程师 (FDE) 认证》**（2026-08-18 由「AI 应用工程师认证」更名升级）
  - 来源：<https://cloud.tencent.com/announce/detail/2409>

---

## ⚠️ 禁止瞎猜纪律（源自 CLAUDE.md）

FDE 动的是客户真实生产系统、真实数据。以下断言**必须先联网查证再开口**：

- 框架 / 库 / 云服务的当前版本与 API 行为
- 模型能力边界与定价（频繁变动）
- 合规要求（数据出境、等保、行业监管）
- 安全配置（认证、鉴权、加密建议）
- 任何具体数字或百分比（限额、配额、SLA）
- 复杂方案可行性与坑（RAG 召回、私有化部署）

**底线：不确定就查，绝不瞎猜。涉及安全 / 合规 / 生产，先验证再开口。**

---

## 引用免责

本仓库为个人能力准备用途，内容融合公开认证框架与社区方法论，**非官方教材、非授权材料**。认证内容变动极快，报名 / 引用前请以官方页面为准。如涉及对外发布，请遵循相应出处标注与版权规范。

---

## 跨设备同步（server.js 部署到 Railway）

`server.js` 是**零依赖**（仅 Node 标准库）的小服务，兼做「静态站托管」+「跨设备同步中心」：
手机/电脑浏览器通过 `GET/POST /api/cloud?room=<房间名>` 读写同一份进度文件，实现近实时共享。

### 本地运行
```bash
node server.js            # 默认 http://localhost:4173
PORT=8080 node server.js  # 自定义端口
```

### 部署到 Railway（公网，手机⇄电脑共享）
1. 推到 GitHub（`liupu1106/FDE-Study`）→ [railway.app](https://railway.app) → New Project → Deploy from GitHub repo。
   或用 CLI：`railway login && railway link && railway up`。
2. Railway 读 `package.json` 的 `start` 脚本 + `railway.json`，自动 `node server.js`，注入 `process.env.PORT`。
3. 拿到形如 `https://fde-study-xxx.up.railway.app` 的域名 → 即前端「云端地址」。

**持久化**：Railway 文件系统默认临时，重启会清 `data/`。建一个 Volume 挂载到 `/data`，并设环境变量
`RAILWAY_VOLUME_MOUNT_PATH=/data`，`server.js` 会把数据写到卷里、重启不丢（不挂卷也能跑，仅同步镜像会重置）。

### 前端用法
「同步」弹窗：登录同一账户后点「拉取进度」即从挂载盘（`data/users/<uid>/state.json`）单向载入本机（覆盖式，不做合并）；
勾「自动拉取」后每 30s 静默拉取一次，多端各自反映磁盘最新态；本地编辑 250ms 内落盘，故拉取不会丢本端改动。导出/导入同步文件用于在设备间搬运完整进度。

### 接口
| 方法 | 路径 | 说明 |
|------|------|------|
| GET/POST | `/api/state` | 本地服务器进度快照 |
| GET/POST | `/api/cloud?room=R` | 某房间共享槽（CORS 放开任意来源，房间名即密钥） |

> 安全：本服务**无登录鉴权**，仅适合个人多设备自用；房间名即密钥，别用弱名、别公开。同步数据不含 API Key。
