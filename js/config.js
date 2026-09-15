// ====== config.js · 全局大模型配置（自学 / 自测 / 在线教练 三种场景共用同一份） ======
// 【挂载盘唯一数据源】配置（含 API Key）属于「进度」的一部分，只持久化到后端磁盘：
// registerProvider 已注册 cfg，每次 setCfg/replaceCfg/resetCfg 经 PB.pushState 写入
// data/users/<uid>/state.json 的 cfg 字段。浏览器里不再写 localStorage，避免并存第二份 cfg
// 与磁盘冲突。模块加载仅取默认值；boot 探测到后端后由 initBackendHydrate 用磁盘真值覆盖内存。
import { VENDORS, COACH_SYS } from './data.js?v=2026091428';
import * as PB from './persist-backend.js?v=2026091428';

// 注册到后端持久化层：模型配置随进度一起落盘
PB.registerProvider(() => ({ cfg }));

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
    sys: COACH_SYS
  };
}

// 模块加载仅取默认值（不读 localStorage）。boot 探测到后端后 initBackendHydrate 用磁盘真值覆盖内存。
let cfg = defaults();

// 读配置（返回副本，避免外部直接改内部状态）
export function getCfg() { return Object.assign({}, cfg); }

// 增量更新并持久化
export function setCfg(patch) {
  cfg = Object.assign(cfg, patch || {});
  PB.pushState();   // cfg 仅落后端磁盘（挂载盘唯一数据源），不再写 localStorage
  return getCfg();
}

// 整份替换（导入同步文件用）：以导入文件为唯一基准，完全覆盖当前配置、不留旧值。
// 以 defaults() 为基底再并入导入对象，保证缺字段时回落默认值而非 undefined；
// 导入对象里多出的未知字段也一并保留。导入后仅落后端磁盘落盘（不再写 localStorage）。
export function replaceCfg(obj) {
  cfg = Object.assign(defaults(), (obj && typeof obj === 'object') ? obj : {});
  PB.pushState();   // cfg 仅落后端磁盘；不再写 localStorage
  return getCfg();
}

export function resetCfg() { cfg = defaults(); PB.pushState(); return getCfg(); }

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

// ===== 本地文件配置：导出 / 导入 =====
// 把所有模型相关配置（LLM）序列化成可移植 JSON 文件，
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
    }
  };
}

// 从配置文件对象导入（带最小校验，缺字段用默认值兜底，避免坏文件搞崩配置）
export function applyConfigFile(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('配置文件格式不正确（应为 JSON 对象）');
  const llm = obj.llm || {};
  const vendor = llm.vendor || 'deepseek';
  setCfg({
    vendor,
    base: typeof llm.base === 'string' ? llm.base : '',
    key: typeof llm.key === 'string' ? llm.key : '',
    model: typeof llm.model === 'string' ? llm.model : '',
    sys: typeof llm.sys === 'string' ? llm.sys : ''
  });
  const p = vendorPreset(vendor);
  if (p) setCfg({ style: p.style, ver: p.ver });
  return getCfg();
}

/* ---------- 后端水合：用挂载盘（本地服务器磁盘）的配置覆盖内存；磁盘是唯一真相源 ---------- */
export function initBackendHydrate() {
  const st = PB.getBackendState();
  if (!st || !st.cfg || typeof st.cfg !== 'object') return false;
  cfg = Object.assign(defaults(), st.cfg);   // 磁盘真值覆盖内存；不回写 localStorage（避免第二份数据源）
  return true;
}
