// ====== config.js · 全局大模型配置（自学 / 自测 / 在线教练 三种场景共用同一份） ======
// 之前配置散落在「在线教练」面板的 DOM 输入框里，自学模式的主题对话只能去读那些 input，
// 一旦没打开过教练面板就拿不到配置。现在统一由本模块掌管：localStorage 持久化 + 全局读写。
import { VENDORS, COACH_SYS } from './data.js?v=2026091210';
import * as PB from './persist-backend.js?v=2026091210';

// 注册到后端持久化层：模型配置 + 纠错开关随进度一起落盘
PB.registerProvider(() => ({ cfg, sttCorrect }));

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
    sttProvider: 'browser',   // 'browser'（免费，中/英切换+实时中间字）| 'whisper'（真·中英混合，需 OpenAI 兼容 Key）
    sttLang: 'zh-CN',         // 浏览器模式下的识别语言
    sttModel: 'whisper-1',    // Whisper 模型名
    sttBase: ''               // Whisper 专用 Base（留空则沿用上方 Base URL）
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

// ===== 语音识别自动纠错开关 =====
// 默认开启；需用户在「⚙️ 模型设置」配好模型才真正生效（见 voice.startSTT）。
const STT_KEY = 'fde-stt-correct-v1';
let sttCorrect = loadStt();
function loadStt() {
  try { const v = localStorage.getItem(STT_KEY); return v === null ? true : v !== '0'; }
  catch (e) { return true; }
}
export function getSttCorrect() { return sttCorrect; }
export function setSttCorrect(v) {
  sttCorrect = !!v;
  try { localStorage.setItem(STT_KEY, sttCorrect ? '1' : '0'); } catch (e) {}
  PB.pushState();
  return sttCorrect;
}

// ===== 语音识别引擎配置 =====
export function getSttCfg() {
  return {
    provider: cfg.sttProvider || 'browser',
    lang: cfg.sttLang || 'zh-CN',
    model: cfg.sttModel || 'whisper-1',
    base: cfg.sttBase || ''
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
      autoCorrect: getSttCorrect()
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
    sttModel: (typeof stt.model === 'string' && stt.model) ? stt.model : 'whisper-1'
  });
  const p = vendorPreset(vendor);
  if (p) setCfg({ style: p.style, ver: p.ver });
  setSttCorrect(stt.autoCorrect !== false);
  return getCfg();
}

/* ---------- 后端水合：用本地服务器磁盘的配置覆盖内存 + localStorage（后端优先） ---------- */
export function initBackendHydrate() {
  const st = PB.getBackendState();
  if (!st || !st.cfg || typeof st.cfg !== 'object') return false;
  cfg = Object.assign(defaults(), st.cfg);
  persist();
  if (typeof st.sttCorrect === 'boolean') {
    sttCorrect = st.sttCorrect;
    try { localStorage.setItem(STT_KEY, sttCorrect ? '1' : '0'); } catch (e) {}
  }
  return true;
}
