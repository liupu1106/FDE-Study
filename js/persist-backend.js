// ====== persist-backend.js · 本地服务器磁盘持久化（双轨之一） ======
// 设计目标：Node 服务器跑本应用时，进度直接落盘到服务器的 data/users/<uid>/state.json（按登录账户隔离），
// 这样「关闭/重启服务器」「关机/重启电脑」「甚至清空浏览器缓存」都不会丢进度。
// 学习数据只存后端（per-user 磁盘）；无后端时（纯 file:// 或无服务器）本模块失效，前端不持久化（多账户强制走后端，file:// 也无账户体系）。
//
// 工作流：
//   1) detectBackend()  —— 启动早期探测 GET /api/state，可用则标记 ready 并缓存后端状态。
//   2) 各模块 initBackendHydrate()  —— 用后端状态覆盖内存（后端为唯一真相源，不再写 localStorage）。
//   3) 每次数据变更 → pushState()  —— 防抖把全量快照 POST 回服务器落盘（唯一持久化通道）。
// 后端返回的结构：{ _type, _version, ts, progress, learnings, ui, coach, cfg, sttCorrect }

let ready = false;
let backendState = null;
const providers = [];   // 各模块注册：() => 部分状态对象
let timer = null;
let pendingAfterReady = false;   // 后端未 ready 时若有强制推送请求，待 ready 后自动补推（防导入/批量写入冷启动丢数据）

// 灾难恢复镜像：每次落盘同时把快照缓存到浏览器 localStorage（仅当非空），作为后端临时磁盘被清时的兜底。
// 后端为唯一真相源；镜像只在「后端返回空但镜像非空」时回填，绝不覆盖有效后端数据。
const DR_KEY = 'fde-study-dr-mirror-v1';
function _hasContent(o) {
  return !!(o && (
    (o.progress && typeof o.progress === 'object' && Object.keys(o.progress).length) ||
    (o.learnings && typeof o.learnings === 'object' && Object.keys(o.learnings).length) ||
    (Array.isArray(o.coach) && o.coach.length)
  ));
}
function _cacheMirror(merged) { try { if (_hasContent(merged)) localStorage.setItem(DR_KEY, JSON.stringify(merged)); } catch (e) {} }
function _buildMerged() {
  const merged = { _type: 'fde-study-state', _version: 1, ts: new Date().toISOString() };
  for (const p of providers) {
    try { const part = p(); if (part && typeof part === 'object') Object.assign(merged, part); } catch (e) {}
  }
  _cacheMirror(merged);
  return merged;
}
export function getMirror() { try { const s = localStorage.getItem(DR_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
export function hasMirror() { const m = getMirror(); return _hasContent(m); }
export function clearMirror() { try { localStorage.removeItem(DR_KEY); } catch (e) {} }

export function registerProvider(fn) { if (typeof fn === 'function') providers.push(fn); }

// 探测后端并缓存状态。已登录态(有 sid cookie)给长超时 + 失败重试一次，
// 避免 Railway scale-to-0 冷启动(常 >700ms)时 hydrate 失败、退回 localStorage 导致首屏看到空进度。
function _hasSessionCookie() { return /(^|;\s*)sid=/.test(document.cookie || ''); }
async function _tryFetchBackend(timeoutMs) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/state', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: ctrl.signal
    });
    clearTimeout(to);
    if (r.ok) {
      const data = await r.json().catch(() => ({}));
      backendState = (data && typeof data === 'object') ? data : {};
      ready = true;
      _maybeFlushPending();
      return backendState;
    }
  } catch (e) { /* 没有本地服务器 / 跨域失败 / 超时：静默 */ }
  clearTimeout(to);
  return null;
}
export async function detectBackend(timeoutMs = 3000, retry = false) {
  if (ready && backendState) return backendState;   // 已被 boot 预热，直接复用，不重复网络
  let st = await _tryFetchBackend(timeoutMs);
  if (!st && retry && _hasSessionCookie()) st = await _tryFetchBackend(9000); // 已登录重试一次(长超时，扛冷启动)
  if (!st) { ready = false; backendState = null; }
  return st;
}

export function isBackendReady() { return ready; }
export function getBackendState() { return backendState; }

// 重新拉取后端状态（手动「一键同步」用，确保拿到磁盘最新值，而非启动时的缓存）
export async function refreshBackendState(timeoutMs = 1500) {
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch('/api/state', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: ctrl.signal
    });
    clearTimeout(to);
    if (r.ok) {
      const data = await r.json().catch(() => ({}));
      backendState = (data && typeof data === 'object') ? data : {};
      ready = true;
      _maybeFlushPending();
      return backendState;
    }
  } catch (e) { /* 没有本地服务器 / 跨域失败：保留原状 */ }
  return backendState;
}

// 立即把合并后的全量快照 POST 回服务器（不走防抖，保证「一键同步」后磁盘与本地立刻一致）
export async function forcePush() {
  if (!ready) return false;
  const merged = _buildMerged();
  try {
    const r = await fetch('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(merged)
    });
    return r.ok;
  } catch (e) { return false; }
}

// 防抖落盘：合并所有 provider 的当前状态，POST 到 /api/state
export function pushState() {
  if (!ready) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const merged = _buildMerged();
    try {
      await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(merged)
      });
    } catch (e) { /* 落盘失败不影响前端使用，下次变更会重试 */ }
  }, 250);
}

// 立即把当前全量快照 POST 回服务器（不走防抖）。用于「导入同步文件 / 恢复备份 / 批量写入」等需要强一致落盘的场景。
// 后端已 ready：立即发送；未 ready（冷启动/刚打开后端探测未完成）：标记 pending，待 detectBackend/refreshBackendState 成功时自动补推，绝不静默丢数据。
function _flush() {
  const merged = _buildMerged();
  fetch('/api/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(merged)
  }).catch(() => {});   // 落盘失败不阻塞前端，下次变更/补推会重试
}
export function pushStateNow() {
  if (timer) { clearTimeout(timer); timer = null; }   // 取消防抖定时器，立即发最终态
  if (!ready) {
    pendingAfterReady = true;                          // 待后端就绪补推（不丢）
    // 主动唤醒后端（冷启动/刚打开）：连通后 _tryFetchBackend/refreshBackendState 成功会 _maybeFlushPending() 自动补推，
    // 避免「boot 探测失败 → 自动同步未启动 → pending 永远不被 flush」的死局
    detectBackend(9000, true).catch(() => {});
    return;
  }
  _flush();
}
function _maybeFlushPending() {
  if (pendingAfterReady && ready) { pendingAfterReady = false; _flush(); }
}

// 清空后端状态（重置用）：直接推一个最小骨架
export function clearBackend() {
  if (!ready) return;
  backendState = { _type: 'fde-study-state', _version: 1, ts: new Date().toISOString() };
  pushState();
}
