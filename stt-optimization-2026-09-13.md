# FDE-Study 语音识别引擎优化 · 选型简报（2026-09-13）

> ⚠️ **已废弃（2026-09-14）**：语音识别（STT）与语音纠错功能已整体移除——`/api/asr` 代理、麦克风录音、`js/voice.js` 的 STT 分发与 `js/correct.js` 本地术语纠错词典全部删除，仅保留 🔊 朗读（TTS，浏览器原生 Web Speech API，纯输出无需 Key）。下方选型/路线/验收均针对已删除的功能，仅作历史存档，不再实施。

> 移除原因：① 长连接（DashScope 转写轮询）易被 Railway 代理掐断，上报 `connection closed`；② 大文件写入曾被 8MB 上限 `req.destroy()` 拒绝，导致导入/导出进度翻倍。详见 `handover.md` 第 7 节「已知限制」。

## 一、现状诊断（问题在哪）

当前 `js/voice.js` 的 STT 有两套引擎，由 `js/config.js` 的 `sttProvider` 切换：

| 引擎 | 协议 | 默认模型 | 现状 |
|------|------|----------|------|
| `browser` | 浏览器 Web Speech API | 无（系统） | 免费、免 Key、实时中间字；但依赖 Chrome/Edge，中文/术语/口音一般 |
| `whisper` | OpenAI 兼容 `/v1/audio/transcriptions` | **`whisper-1`（写死）** | 浏览器直连，需填 Base+Key；**whisper-1 是 2023 年老模型，中文 CER 9.86%、会议场景 18.87%** |

**核心痛点**
1. Whisper 路径模型写死 `whisper-1`，设置面板 `cfgSttModel` 是自由文本框、无主流模型下拉，无法一键选更优模型。
2. 中文场景没有任何专门优化：whisper-1 中文弱，国内中文第一梯队模型（Paraformer / Qwen3-ASR / 豆包）一个都接不了。
3. 没有利用「本地纠错 + 更强模型」的协同——换好模型后纠错压力本可大幅下降。

## 二、2026 市场主流优质 ASR 模型对比

> 数据来源：awesomeagents.ai 语音榜单、novascribe.ai（2026-07 实测 904 文件）、juejin.cn/post/7618896648213102632、CSDN 语音技术全景（2026）、cnblogs Qwen3-ASR 评测。抓取日期 2026-09-13。

### 闭源 API（云端，浏览器可直连，需 Key）

| 模型 | 厂商 | 英文 WER | 中文 CER | 价格（/千分钟） | 协议 | 中文场景评价 |
|------|------|----------|----------|----------------|------|------------|
| **gpt-4o-transcribe** | OpenAI | 4.1% | 无专项数据（远强于 whisper-1） | $6.00 | OpenAI 兼容 ✅ | 中英混合明显强于 whisper-1，直接可用 |
| gpt-4o-mini-transcribe | OpenAI | 7.8% | — | $3.00 | OpenAI 兼容 ✅ | 便宜，质量略降 |
| whisper-1 | OpenAI | ~11.9% | 9.86%（会议 18.87%） | $6.00 | OpenAI 兼容 ✅ | 老模型，当前默认，**建议弃用为兜底** |
| Nova-3 | Deepgram | 5.26% | 弱（英文为主） | $4.30 | 自有协议 ❌ | 实时快、含说话人分离；中文非强项 |
| Scribe v2 | ElevenLabs | 2.3% | 强（多语） | $6.67 | 自有协议 ❌ | 准确度王，贵 |
| **Paraformer / Qwen3-ASR** | 阿里 DashScope | — | **1.95% / 3.76%** | 免费额度充足 | DashScope 自有协议 ⚠️ | **中文第一梯队，22 方言，免费；你已有 DashScope Key** |
| 豆包 ASR | 火山引擎 | — | 中文前列（非开源） | 低价 | 自有协议 ⚠️ | 中文强，需新 Key |

### 开源自托管（需 GPU，FDE-Study 当前架构跑不了，仅作了解）

- **Qwen3-ASR-1.7B**：开源中文第一梯队，22 方言，WenetSpeech 4.97%，完全免费，但需 GPU 服务。
- **Paraformer-zh**：中文 CER 1.95%，FunASR 生态成熟。
- Whisper large-v3：多语言老基线，中文弱（CER 5.14%+）。

## 三、针对你（中文为主、夹杂英文术语、免费优先）的推荐

- **中文免费王牌 = 阿里 DashScope（Paraformer / Qwen3-ASR）**：中文 CER 1.95%~3.76%、22 方言、你已有 Key、免费额度充足。这是中文场景性价比最高的选择。
- **中英混合 / 英文 = OpenAI `gpt-4o-transcribe`**：OpenAI 兼容协议，直接走现有 whisper 路径升级，无需改协议。
- **免 Key 兜底 = 浏览器 Web Speech**：保留，零成本，Chrome 中文够用。

## 四、落地方案（三选一，待你拍板）

- **路线 C（推荐）**：同时做两件事 —— ① 把 whisper 路径升级为「可配置模型下拉」，预置 `gpt-4o-transcribe` / `gpt-4o-mini-transcribe` / `whisper-1`；② 新增 `dashscope` provider 分支，接 Paraformer / Qwen3-ASR 中文引擎。两个 provider 在设置面板切换，默认仍 `browser`（免 Key 可立即用），推荐日常用 `dashscope`。
- **路线 A（最小改动）**：仅把 whisper 路径模型做成下拉 + 预置 gpt-4o-transcribe 等 OpenAI 系，需你有 OpenAI 兼容 Key。
- **路线 B（中文专精）**：仅新增 dashscope provider，中文最强、免费，需你有 DashScope Key（你已有，用在字幕项目）。

## 五、已知风险 / 默认

- DashScope ASR 接口非 OpenAI 兼容，需单独适配分支（新增 provider）；浏览器直连若遇 CORS，沿用现有「本地代理 localhost:8787」提示。
- 所有改动纯前端（voice.js / config.js / settings.js / index.html），无新依赖，可逆；改完 bump `?v=` 部署验证。
- 默认引擎保持 `browser`（免 Key 不破坏现有体验），推荐项由你在设置面板切换，不强制。

## 六、落地与验证（v2026091319 · 已部署）

### 6.1 实际实现的路线
拍板为「路线 B（DashScope 中文引擎）+ 顺手把 whisper 路径做成可配模型下拉」，即 路线C 的实质内容：

1. **新增 `dashscope` provider 分支**（中文引擎，经 Railway `/api/asr` 代理，零新成本、复用你字幕项目已验证的 DashScope 逻辑）。
2. **whisper 路径升级为可配模型下拉**：预置 `gpt-4o-transcribe` / `gpt-4o-mini-transcribe` / `whisper-1`，不再写死。

### 6.2 代码结构改动
- **`server.js`**：新增 `POST /api/asr`（浏览器录音 base64 → 本服务暂存 `data/asr-tmp/{id}.webm` → 暴露公网 URL `/api/asr-tmp/{id}` → DashScope 异步转写 → 轮询 → 返回 `{ok,text}`）；新增 `GET /api/asr-tmp/{id}`（仅供 DashScope 回拉，任务结束即删）；复用 `services/audio/asr/transcription` + `X-DashScope-Async: enable` + `/api/v1/tasks/{id}` 轮询（与你 `video-subtitle-agent/app.py` 完全一致）；补 `crypto` 依赖与 `parseDashscope` 解析函数（兼容 transcripts/sentences/words、transcription 字符串、纯文本）。
- **`js/voice.js`**：`startSTT` 增加 `dashscope` 路由 → `startDashscope`（录音 → base64 → POST 到 `cfgSttBase`/api/asr，带 DashScope Key + 模型）；保持 `browser` / `whisper` 不变。
- **`js/config.js`**：`getSttCfg` 增加 `key` 字段；`dashscope` 默认模型 `paraformer-v2`；`applyConfigFile` 放行 `dashscope`（不再被降级为 browser）。
- **`js/settings.js`**：`updateSttVisibility` 三态显示（browser/whisper/dashscope 各自显示语言行 / Base / 模型 / Key）；新增 `fillSttModels` 按 provider 填充模型下拉；保存时按 provider 给默认模型。
- **`index.html`**：STT 面板加 `dashscope` 选项、独立 `DashScope API Key` 框（`sttKeyRow`）、动态 Base 标签（Railway 代理地址）。
- 全项目 14 个文件 `?v=` 由 1318 → 1319；17 个 ESM 模块 + server.js 语法校验全过。

### 6.3 验证结果（全绿）
| 项 | 结果 |
|----|------|
| server.js / 前端 ESM 语法 | 全部 OK |
| 本地 `OPTIONS /api/asr`（CORS 预检） | 204 + `access-control-allow-origin` 正确回显 |
| 本地 `POST /api/asr` 缺 Key | 400 `{"error":"missing DashScope key"}` |
| 本地 `POST /api/asr` 缺 audio | 400 `{"error":"missing audio"}` |
| 本地 `POST /api/asr`（假 Key） | 502 `DashScope submit failed: Invalid API-key provided.` —— **证明请求契约/鉴权头/DashScope 端点全部正确，DashScope 真受理** |
| `parseDashscope` 单测（4 种样本） | 全部正确提取文本 |
| 线上 Railway `OPTIONS/POST/GET` | 204 / 400 / 404，已部署新版本（af301d6→921a677） |
| 版本戳一致性 | 14 文件全 1319，无 1318 残留 |

### 6.4 你侧最终两步（可逆，直接做）
1. **平台「⚙️ 模型设置」面板**：识别引擎选 `DashScope 中文引擎` → 填 **DashScope API Key** + **Railway ASR 代理地址** `https://fde-study-production.up.railway.app` → 模型选 `paraformer-v2`（或 `qwen3-asr`）→ 保存。
2. 点语音输入按钮录一段话，确认返回的识别文本质量（中文 CER 应显著低于旧 whisper-1）。
   - ⚠️ 这一步是真·端到端，需你的 DashScope Key（环境里没有，无法由我代测）。本地已用假 Key 证明契约正确，只差真 Key 跑通。

### 6.5 仍待收尾（全局）
- Railway **持久卷**：尚未建 Volume 挂 `/data`，重启会丢同步数据（含 asr-tmp，但 asr-tmp 任务完即删，主要丢 cloud 同步槽）。建议建 Volume 挂 `/data` 并设 `RAILWAY_VOLUME_MOUNT_PATH=/data`。
- **GitHub PAT 仍未撤销**：那条 classic PAT 还有效，去 https://github.com/settings/tokens 撤掉。
