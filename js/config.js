// ====== config.js · 全局大模型配置（自学 / 自测 / 在线教练 三种场景共用同一份） ======
// 之前配置散落在「在线教练」面板的 DOM 输入框里，自学模式的主题对话只能去读那些 input，
// 一旦没打开过教练面板就拿不到配置。现在统一由本模块掌管：localStorage 持久化 + 全局读写。
import { VENDORS, COACH_SYS } from './data.js?v=2026091415';
import * as PB from './persist-backend.js?v=2026091415';

// 注册到后端持久化层：模型配置 + 纠错方式随进度一起落盘
PB.registerProvider(() => ({ cfg, sttMode }));

const KEY = 'fde-llm-cfg-v1';
const DEFAULT_VENDOR = 'deepseek';

function defaults() {
  const v = VENDORS[DEFAULT_VENDOR];
  return {
    vendor: DEFAULT_VENDOR,
    style: v.style,
    ver: v.ver || '',
    base: v.base,
    model: v.model,
    key: '',
    sys: COACH_SYS,
    sttProvider: 'browser',   // 'browser'（免费，中/英切换+实时中间字）| 'whisper'（OpenAI 兼容，需 Key）| 'dashscope'（阿里中文引擎，经 Railway 代理，需 DashScope Key）
    sttLang: 'zh-CN',         // 浏览器模式下的识别语言
    sttModel: 'whisper-1',    // Whisper 模型名（whisper 路径）；dashscope 路径默认 paraformer-v2
    sttBase: '',              // whisper: OpenAI 兼容 Base；dashscope: Railway ASR 代理地址（如 https://fde-study-production.up.railway.app）
    sttKey: ''                // 独立 STT Key（dashscope 用 DashScope Key；whisper 留空则沿用上方全局 Key）
  };
}

let cfg = load();
function load() {
  try { return Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch (e) { return defaults(); }
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }

// 读配置（返回副本，避免外部直接改内部状态）
export function getCfg() { return Object.assign({}, cfg); }

// 增量更新并持久化
export function setCfg(patch) {
  cfg = Object.assign(cfg, patch || {});
  persist();
  PB.pushState();
  return getCfg();
}

// 整份替换（导入同步文件用）：以导入文件为唯一基准，完全覆盖当前配置、不留旧值。
// 以 defaults() 为基底再并入导入对象，保证缺字段时回落默认值而非 undefined；
// 导入对象里多出的未知字段也一并保留。导入后 persist() 同步覆盖 localStorage 与后端落盘。
export function replaceCfg(obj) {
  cfg = Object.assign(defaults(), (obj && typeof obj === 'object') ? obj : {});
  persist();
  PB.pushState();
  return getCfg();
}

export function resetCfg() { cfg = defaults(); persist(); PB.pushState(); return getCfg(); }

// 是否具备调用条件（Key / Base / Model 齐全）
export function isReady() { return !!(cfg.key && cfg.base && cfg.model); }

// 切换厂商时该厂商的预设（base / 默认模型 / 协议风格 / anthropic 版本号）
export function vendorPreset(v) {
  const p = VENDORS[v];
  if (!p) return null;
  return { vendor: v, style: p.style, ver: p.ver || '', base: p.base, model: p.model };
}

// 供调用方直接使用：已解析好的调用参数（model 已处理、base 去尾斜杠）
export function callParams() {
  const c = getCfg();
  return {
    style: c.style,
    ver: c.ver,
    key: (c.key || '').trim(),
    base: (c.base || '').trim().replace(/\/$/, ''),
    model: (c.model || '').trim(),
    sys: (c.sys || '').trim() || COACH_SYS
  };
}

// ===== 语音识别纠错方式 =====
// 'off' 关闭 | 'local' 仅本地词典（秒回、离线） | 'local+ai' 本地词典 + AI 精修（后台）
// 默认 local+ai：本地词典先秒回，AI 精修在后台跑，到了原地替换。
const STT_MODE_KEY = 'fde-stt-mode-v1';
const STT_MODES = ['off', 'local', 'local+ai'];
const STT_MODE_DEFAULT = 'local';   // ⑤ E3：默认仅本地词典纠错，零 AI 精修调用（最省 token）；需更强纠错时在设置里切 local+ai
let sttMode = loadSttMode();
function loadSttMode() {
  try { const v = localStorage.getItem(STT_MODE_KEY); return STT_MODES.includes(v) ? v : STT_MODE_DEFAULT; }
  catch (e) { return STT_MODE_DEFAULT; }
}
export function getSttMode() { return sttMode; }
export function setSttMode(m) {
  sttMode = STT_MODES.includes(m) ? m : STT_MODE_DEFAULT;
  try { localStorage.setItem(STT_MODE_KEY, sttMode); } catch (e) {}
  PB.pushState();
  return sttMode;
}

// ===== 语音识别引擎配置 =====
export function getSttCfg() {
  const provider = cfg.sttProvider || 'browser';
  const model = cfg.sttModel
    || (provider === 'dashscope' ? 'paraformer-v2' : 'whisper-1');
  return {
    provider,
    lang: cfg.sttLang || 'zh-CN',
    model,
    base: cfg.sttBase || '',
    key: cfg.sttKey || ''
  };
}

// ===== 本地文件配置：导出 / 导入 =====
// 把所有模型相关配置（LLM + STT + 纠错开关）序列化成可移植 JSON 文件，
// 用于浏览器/设备间迁移或备份。注意：文件会包含 API Key，请妥善保管。
export function buildConfigFile() {
  const c = getCfg();
  return {
    _type: 'fde-study-model-config',
    _version: 1,
    exportedAt: new Date().toISOString(),
    llm: {
      vendor: c.vendor,
      style: c.style,
      ver: c.ver,
      base: c.base,
      model: c.model,
      key: c.key,
      sys: c.sys
    },
    stt: {
      provider: c.sttProvider,
      lang: c.sttLang,
      model: c.sttModel,
      base: c.sttBase,
      key: c.sttKey,
      correctMode: getSttMode()
    }
  };
}

// 从配置文件对象导入（带最小校验，缺字段用默认值兜底，避免坏文件搞崩配置）
export function applyConfigFile(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('配置文件格式不正确（应为 JSON 对象）');
  const llm = obj.llm || {};
  const stt = obj.stt || {};
  const vendor = llm.vendor || 'deepseek';
  setCfg({
    vendor,
    base: typeof llm.base === 'string' ? llm.base : '',
    key: typeof llm.key === 'string' ? llm.key : '',
    model: typeof llm.model === 'string' ? llm.model : '',
    sys: typeof llm.sys === 'string' ? llm.sys : '',
    sttProvider: stt.provider === 'whisper' ? 'whisper' : 'browser',
    sttLang: typeof stt.lang === 'string' ? stt.lang : 'zh-CN',
    sttBase: typeof stt.base === 'string' ? stt.base : '',
    sttKey: typeof stt.key === 'string' ? stt.key : '',
    sttModel: (typeof stt.model === 'string' && stt.model) ? stt.model : 'whisper-1'
  });
  const p = vendorPreset(vendor);
  if (p) setCfg({ style: p.style, ver: p.ver });
  // 纠错方式：优先读 correctMode；兼容旧版 autoCorrect 布尔
  if (typeof stt.correctMode === 'string' && STT_MODES.includes(stt.correctMode)) setSttMode(stt.correctMode);
  else if (typeof stt.autoCorrect === 'boolean') setSttMode(stt.autoCorrect ? 'local+ai' : 'off');
  return getCfg();
}

/* ---------- 后端水合：用本地服务器磁盘的配置覆盖内存 + localStorage（后端优先） ---------- */
export function initBackendHydrate() {
  const st = PB.getBackendState();
  if (!st || !st.cfg || typeof st.cfg !== 'object') return false;
  cfg = Object.assign(defaults(), st.cfg);
  persist();
  if (typeof st.sttMode === 'string' && STT_MODES.includes(st.sttMode)) {
    sttMode = st.sttMode;
    try { localStorage.setItem(STT_MODE_KEY, sttMode); } catch (e) {}
  }
  return true;
}
