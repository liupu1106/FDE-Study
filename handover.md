# FDE-Study 项目交接文档（Handover）

> 最后更新：2026-09-14 · 版本 `?v=2026091412` · 最新部署见 GitHub master
> 维护者：liupu（pu）· 平台：WorkBuddy 智能体协作产出

---

## 1. 这是什么

**FDE-Study** 是一个交互式 FDE（前沿部署工程师）能力陪学平台，面向「想用 AI 降本的中小企业主 / 想搞懂 AI 落地的人」。

两条主线：
- **自学模式**：八域能力地图 + 自测题 + 苏格拉底式主题对话（接大模型）。
- **在线教练模式**：实时 AI 对话，可语音输入（中英文）、自动语义纠错。

核心卖点（已落地）：语音对话陪学、自动语义纠错、自动续学（接上上次进度）、**本地服务器磁盘级持久化**（关/重启服务器、关机重启电脑都不丢进度）。

---

## 2. 线上入口（唯一）

| 环境 | 地址 | 状态 |
|---|---|---|
| 线上（Railway，主入口） | https://fde-study-production.up.railway.app | ✅ 在线，最新版 `?v=2026091412`，多账户鉴权 + 按账户隔离 |
| 旧版（workbuddy.host v6 及之前） | fde-study-v*.app.workbuddy.host | ❌ 已弃用（旧无鉴权/全局单文件模型） |

> 当前主入口是 **Railway 部署**（零依赖 `server.js`，自动从 GitHub master 重部署）。进度按登录账户存于服务器 `data/users/<uid>/state.json`，**不再依赖浏览器 localStorage 持久化**；换链接/换设备用同一账户登录即互通，不存在「链接一变进度就丢」。
> 已发布应用管理：WorkBuddy 左侧「设置 → 数据管理 → 应用」中管理 `fde-study-v6`。

---

## 3. 本地运行

```bash
cd FDE-Study
node server.js            # 默认端口 4173
# 或指定端口：node server.js 8080
# 浏览器打开：http://localhost:4173/
```

- `server.js` 是**零依赖**纯 Node 标准库实现（`node server.js` 即可，不用 `npm install`）。
- 它做这些事：① 托管静态文件；② `/api/auth/*` 账户鉴权（注册/登录/登出/me）；③ `GET/POST /api/state` 按当前登录用户原子读写其 `data/users/<uid>/state.json`；④ `/api/asr` 代理 DashScope 转写。
- 安全护栏：禁止静态访问 `.git` / `.ssh_deploy` / `data`，防目录穿越（已实测编码穿越返回 403/404）。
- 直接双击 `index.html`（file://）也能跑，但未连后端时**不持久化**（进度仅留内存，刷新可能丢失）——多账户强制走后端，离线仅作临时查看，正式使用请登录 Railway 主入口。

---

## 4. 目录结构

```
FDE-Study/
├── index.html                 # 入口，所有 js 以 ?v= 带版本号引入
├── server.js                  # 零依赖本地服务器（CommonJS）
├── css/styles.css             # 全部样式（含护眼字体、整宽对话框气泡）
├── js/                        # ES Modules（17 个）
│   ├── app.js                 # 入口装配：异步 boot() 先探测后端再渲染
│   ├── config.js              # 全局大模型配置（自学/自测/教练三场景共用）
│   ├── store.js               # 进度/笔记/主题/会话状态 持久化
│   ├── persist-backend.js     # 后端探测（已登录→落盘到 data/users/<uid>/state.json，否则内存态）
│   ├── correct.js             # 本地术语纠错词典（零延迟：FDE→爱迪、MCP→美c…）
│   ├── voice.js               # 语音识别分发（浏览器/Whisper）+ 两阶段纠错
│   ├── coach.js               # 在线教练对话（callLLMStream 在此定义）
│   ├── studychat.js           # 主题苏格拉底对话
│   ├── selftest.js            # 自测区（含自测位置持久化）
│   ├── render.js / ui.js / dom.js / data.js / diagrams.js / settings.js
├── data/                      # 运行时状态 state.json（已 gitignore，不入库）
├── sessions/ progress/        # 模板与 tracker
├── CLAUDE.md                  # 八域 FDE 体系原始定义（生成平台依据）
└── README.md / 认证体系对比-Anthropic与腾讯云.md
```

**关键模块职责速查**
- `app.js::boot()`：先 `detectBackend()` → `hydrate` 配置与 store → 再渲染。改初始化逻辑从这里入手。
- `persist-backend.js`：所有「落盘」的唯一通道。每次操作 `PB.pushState()`（防抖）全量快照。
- `correct.js::localCorrect()`：12/12 单测通过，含「爱迪生不被拆成 FDE生」「rapid 内 api 不误伤」边界保护。
- `voice.js::runCorrect()`：先本地秒回 `onResult`，AI 后台精修后 `onRefine` 原地替换。

---

## 5. 已落地功能清单

| 模块 | 功能 |
|---|---|
| 体系 | 八域能力地图、自测题、苏格拉底模板、生产影响环（CLAUDE.md 派生） |
| 持久化 | ① 学习数据/笔记/对话/UI：登录账户服务器 `data/users/<uid>/state.json`（磁盘级，唯一真相源）② 模型 Key/Base/Model、主题等配置：浏览器 localStorage（隐私隔离，不经服务器）③ 离线未连后端：仅内存态，刷新可能丢失 |
| 语音 | Web Speech API（浏览器）/ Whisper API（真中英混合）可切换；突破 zh-CN 写死 |
| 纠错 | 本地术语词典秒回 + AI 后台精修（可关 / 仅本地 / 本地+AI 三档）；`max_tokens` 收紧、`temperature:0`、8s 熔断 |
| 导出 | 带样式 HTML / 纯文本 MD 双格式；内容为「当天真正学到的总结」 |
| 配置 | 全局模型配置 + 导出/导入 JSON 文件（含 Key 安全警告） |
| 体验 | 放大对话框、整宽自适应、护眼字体、用户/教练差异化气泡（头像+蓝/浅紫） |
| 进度 | 八域雷达实时自动更新（对话驱动）：教练/自学对话后由大模型自动评估掌握度，**只升不降**；教练模式去掉手动填表，自学手动按钮降级为可选微调 |
| 同步 | 「🔄 同步进度」两个路径：**① 一键全量同步**（检测到本地服务器时）：当前账户内存 ⇄ 登录账户服务器磁盘 `data/users/<uid>/state.json` 自动双向对账合并（progress/learnings 较新者胜、ui 整体取较新+数组并集、coach 去重并集、cfg 按 key 并集本地优先），合并后立刻写回磁盘，绝不丢数据；**② 跨设备/云端**靠可移植 JSON 文件桥接（两环境不同 origin，localStorage 互不可见），导入前自动备份可「↩️ 撤销导入」 |
| 反馈 | 📊 **实时学习反馈**（hero 下方常驻）：逐主题判断「真扎实（已掌握 + 有笔记/讨论证据）」vs「薄弱（未开始 / 在学 / 会了没沉淀）」，**每条注明好在哪里 / 不好在哪里 + 怎么补**；store 加数据变更通知，标记掌握/写笔记/聊天/自测/导入都即时刷新；另含「🤖 教练点评」（两段式：确定性面板秒出，配模型后后台 LLM 生成连贯点评，可「重新点评」） |
| 导出梳理 | 「导出学习总结」新增**五、在线教练对话梳理**专章：统计教练对话轮数、识别覆盖的 FDE 主题、列出关键问答节选，并嵌入「教练对话 AI 总结」（点教练面板「📝 生成对话总结」生成后持久化，自动带入此章） |
| 教练总结+导出 | 在线教练面板新增工具条：**📝 生成对话总结**（基于完整教练对话 + 当前薄弱区，流式 AI 梳理：覆盖主题 / 学懂了 / 还模糊 / 下一步）、**⬇️ 导出(样式)** 与 **⬇️ 导出(文本)**（仅教练对话，自包含可打印 HTML 或纯文本 MD） |
| 自适应提问 | 教练对话与主题苏格拉底对话的系统提示均注入 **learnerContext() 学习者画像**（基于实时进度 + 目标 + 薄弱区）：用户没指定主题时优先围绕薄弱主题追问、把"会了没沉淀"逼出总结，已扎实的不重复基础直接考盲区；说"讲一遍 XX"时先确认已知多少再在其基础上搭 |
| 导出 PDF（#4） | 顶部「📄 导出 PDF」生成**自包含打印稿**（buildSummaryHTML：与 Markdown 总结同源数据，含五大章节 + 进度表 + 打印样式 + 右上角悬浮「打印」按钮）。点按钮经 `window.open` 打开打印对话框，选「另存为 PDF」即得；弹窗被拦截时降级下载可打印 HTML（Ctrl/Cmd+P 同样可存）。零依赖、离线可用，不引第三方 PDF 库 |
| 错题巩固（#5） | 自测「❌ 完全不会」自动进**待巩固队列**（store 新增 getConsolidate/addConsolidate/removeConsolidate/clearConsolidate，持久化进 uiState，随同步文件迁移/恢复）；自测抽题时待巩固主题**优先排前回放**；「✅ 已掌握」自动移出队列；首页「🩹 待巩固」卡片显示数量、可逐条「✓ 已会」移除、可「开始巩固复习」一键跨域只刷薄弱点 |
| 今日推荐 | 首页「📌 今日推荐」卡片复用 `store.nextSteps()`（必考 > 核心 > 其余按权重 > 延续在学），按目标+薄弱区排先学哪几个，随进度自动更新（#3 增强） |
| 反馈→行动闭环 | 实时学习反馈的「薄弱区」每条带「💬 让教练带我补」按钮，点击切到在线教练并预填空缺主题的补强提问（#2 增强） |
| 重置安全 | 重置进度前自动 `backupCurrent()` 并出现「↩️ 撤销重置」按钮，与「导入同步」的备份+撤销体验一致（#1 增强，原重置不可逆已修复） |
| 本轮七维优化（2026-09-12） | **用户选定执行的 10 项**（功能/效率/新颖性/实时性/稳定性/同步性/便捷性）：<br>• **F1+N1 自测 AI 出题**：自测 voicebar 新增 `🤖 AI 出题`，复用 `callLLMStream` 按当前域流式生成 2–3 道开放式题插队首（未配模型 toast 提示）。<br>• **F3 八域能力图谱** `renderConceptGraph()`（diagrams.js）：域圆环 + 主题叶节点 + `RELATED` 概念边（16 条），按 `progress` 绿/橙/灰着色，boot 时与标记变更后即时重绘。<br>• **E1 主题匹配加速**：`mentionsTopic` 改用预编译正则缓存（`_idReCache`/`_nameReCache`），消除每次 `new RegExp`；短缩写（如 API）改**大小写不敏感**边界匹配，提升教练/洞察的主题覆盖准确度。<br>• **E2 数据变更防抖**：`setDataListener` 回调统一 150ms 防抖刷新洞察/今日计划/画像/图谱；标记或写笔记后 **2s 触发 `runSynthesisNow`** 即时刷新教练点评。<br>• **N2 待巩固队列升级为 SRS**：`uiState.consolidate` 改为 `{tid,due,reps}` 间隔复习结构（艾宾浩斯式 0/1/3/7/14/30 天），连续 3 次掌握才出队，未掌握 reps 归零并立即重排；`coachTopicHits` 记忆化（按教练版本号 `_coachVer` 重算）供洞察复用。<br>• **N3 学习者画像可视化** `renderProfileVis()`：反馈面板新增八域掌握度横条（`.profile-vis`/`.pv-*`），随进度实时刷新。<br>• **R1 标记/笔记即时刷新点评**：见 E2 的 `runSynthesisNow`。<br>• **S2 后端水合冲突检测**：`initBackendHydrate` 比较本地 `localTs` 与磁盘 `ts`，本地更新优先 `PB.pushState()` 推回，避免旧磁盘覆盖新进度（toast 提示）。<br>• **C1 Esc 关闭弹层**：全局 `keydown` 监听，Esc 一键关闭全部 `.overlay.show`（Enter 发送在 coach.js/studychat.js 已具备）。 |
| 布局优化（2026-09-13） | **反馈面板下移 + 列表限高滚动**：实时学习反馈整块从 Hero 下方第 3 位移到自学面板末尾（查证纪律之后、footer 之前），首屏直接进入「模式 Tab + 域卡片/自测」学习入口；扎实区/薄弱区两栏 `.fb-list` 加 `max-height:340px` + 内部滚动 + 细滚动条，任一国主题数都不无限向下撑；`.feedback-grid` 改 `align-items:start` 两栏顶部对齐。渲染按 id 定位，移动不影响 store 数据变更实时刷新。版本 `?v=2026091412`。 |
| 一键全量同步（2026-09-13） | **当前账户内存 ⇄ 登录账户服务器磁盘 一键双向对账**：`store.syncNow()` + `persist-backend.refreshBackendState/forcePush`；合并策略 progress/learnings 较新者胜、ui 整体取较新+数组并集、coach 去重并集、cfg 按 key 并集本地优先，合并后立刻 `forcePush` 写回磁盘；同步弹窗加「🔁 一键全量同步」按钮（后端就绪才可用，否则引导用文件）。注意：仅限「已登录后端」场景；跨设备靠同一账户登录，无需房间名。版本 `?v=2026091412`。 |
| 云端一键同步（2026-09-13，已重构为账户登录式） | **手机⇄电脑跨设备同步**：登录同一账户即在任意设备读取自己的 `data/users/<uid>/state.json`；「🔄 同步进度 → 一键全量同步」把当前账户内存与服务器磁盘双向对账合并（时间戳较新者胜、数组并集去重、绝不丢数据）。旧的「房间名共享槽」`/api/cloud` 已移除，不再需要填云端地址/房间名。版本 `?v=2026091412`。 |

---

## 6. 缓存与部署铁律

- **每次改 js/css/html 必须 bump 版本号** `?v=YYYYMMDDHH`（当前 `2026091412`）。
  - 位置：所有 `<script src>`、`<link>`、以及模块间 `import ... ?v=` 全部要带。
  - 机械替换：用 Node 脚本批量 `split(old).join(new)`，别手改（易漏）。
- **WorkBuddy 部署**必须用 `updateExistingApp`（原地更新 v6），不能用 `createNewApp`（会换链接→丢进度）。
- 未连后端（file:// 或离线）时 `detectBackend` 返回 false → 进度仅留内存（不写 localStorage），属预期降级，正式使用请登录 Railway 主入口。

---

## 7. 已知限制 / 待办

1. **GitHub 已推送**：`liupu1106/FDE-Study` 已用 SSH deploy key（`.ssh_deploy/id_ed25519`，Deploy Key 名 `FDE-Study-deploy`，已注册 verified）推上 `master` 分支（`80765ae..af9d74c`）。本仓 `core.sshCommand` 已固化指向该密钥，`git push github master` 即可。Railway 可连此仓库部署 `server.js`。
2. **CORS**：浏览器直连厂商 API（教练/Whisper）可能遇 CORS。页面底部可选「本地代理」把 Base 改 `http://localhost:8787`。
3. **Whisper 需 API Key**：未配时自动退回浏览器 Web Speech（仅 Chrome/Edge，zh-CN 受限）。
4. **跨设备同步：路线B 自建同步服务器（Railway）已落地**：登录同一账户即在手机/电脑读取自己的 `data/users/<uid>/state.json`；「🔄 同步进度 → 一键全量同步」对当前账户做内存⇄服务器双向对账合并（复用 `_merge*`，按时间戳较新者胜，不丢数据）。已新增「自动实时同步」开关：开启后改动 1.5s 自动推、每 8s 自动拉（`store.js` 的 `startAutoSync`/`stopAutoSync`，`_applyingRemote` 防自循环）。**WorkBuddy Cloud Service 路线② 在本环境实测不可用**（`activate` 无效、UI 无「云端后端」入口），已彻底弃用并删除 `cloud.js`/`cloud-config.js`；旧的房间名式 `/api/cloud` 共享槽也已移除，统一改为「登录账户 + 按用户隔离」模型。部署：`server.js` 零依赖，`package.json`/`railway.json`/`README` 已就绪；Railway 挂 Volume 并设 `RAILWAY_VOLUME_MOUNT_PATH=/data` 可跨重启持久化。仍保留「导出/导入 JSON 文件」兜底。

   ⚠️ 路线②（WorkBuddy 托管 Database）在本环境无可用绑定通道，已弃用；旧的房间名式 `/api/cloud` 也已移除；当前跨设备同步走「登录账户 + 按用户隔离」的 server.js（Railway）。
5. **`.ssh_deploy/`** 内含部署私钥，已 gitignore，切勿入库或泄露。

---

## 8. 接手时最先看哪几处

- 想加功能 → 先读 `index.html`（DOM id）+ `js/app.js`（`boot` 装配顺序）。
- 想改持久化 → 读 `js/persist-backend.js` + `js/store.js` + `server.js`。
- 想改语音/纠错 → 读 `js/voice.js` + `js/correct.js` + `js/config.js`（纠错方式开关 `getSttMode`）。
- 想改模型配置 → 读 `js/config.js` + `js/settings.js`。
- 想改同步（本地⇄线上搬运进度）→ 读 `js/store.js`（`exportSync` / `importSync` / `backupCurrent` / `restoreBackup`）。
- 想改自动进度评估（雷达实时更新）→ 读 `js/assess.js`（`scheduleSynthesis` 防抖 4s + `runSynthesisNow` 立即，**雷达评估 + 教练点评已合并为单次 LLM 调用**，复用 coach.js 的 callLLMStream，只升不降）。

---

## 9. 一键复查（部署后自测）

```bash
# 版本号是否一致
grep -o "2026091412" index.html js/app.js | wc -l
# 线上是否最新
curl -s https://fde-study-production.up.railway.app/ | grep -o "app.js?v=[0-9]*"
# 云端文件是否在线
curl -s -o /dev/null -w "auth %{http_code}\n" https://fde-study-production.up.railway.app/api/auth/me
curl -s -o /dev/null -w "state %{http_code}\n" https://fde-study-production.up.railway.app/api/state
# 旧版是否全下线（应全 404）
for n in 1 2 3 4 5; do curl -s -o /dev/null -w "v$n %{http_code}\n" https://fde-study-v$n.app.workbuddy.host/; done
```

---

## 10. 跨设备同步（路线B 自建同步服务器 / Railway）实现位置

- **同步服务器（已重构为多账户鉴权）**：`server.js`（零依赖 Node 标准库）提供 `/api/auth/*` 鉴权 + `GET/POST /api/state` 按当前用户读写 `data/users/<uid>/state.json`（无 `/api/cloud` 房间名模型）。部署到 Railway 即成为多账户进度中心；挂卷 `RAILWAY_VOLUME_MOUNT_PATH=/data` 跨重启持久化。
- **前端同步逻辑**：`js/store.js` 的 `syncNow()` / `importSync` / `exportSync` 直接对已登录账户的 `/api/state` 做双向对账合并与导入导出；复用 `_mergeRecords/_mergeUi/_mergeCoach/_mergeCfg`，与本地一键同步一致。
- **实时自动同步**：`store.js` 的 `startAutoSync()`（已登录后端时）数据变更防抖 1.5s 推、每 8s 拉当前账户服务器副本；`_applyingRemote` 防「拉取应用远端数据」触发自循环。
- **弹窗接线**：`index.html` 同步弹窗「🔄 同步进度」含「一键全量同步」（已登录后端可用）+「导出/导入同步文件」桥接；`js/app.js` 的 `syncNow()` / `importSync` / `exportSync` 接线。自动同步开关随账户状态持久化。
- **已弃用**：WorkBuddy Cloud Service 路线②（本环境无绑定通道）；以及旧「房间名式 `/api/cloud` 共享槽」也已移除，统一改为「登录账户 + 按用户隔离」模型。

---

*本文件由智能体在每轮实质改动后维护；下次大改请同步更新「线上入口 / 版本号 / 最新 commit / 已知限制」四节。*
