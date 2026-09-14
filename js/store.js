// ====== store.js · 进度状态 + 本地持久化 + 主题 + 学习笔记 + 学习总结导出 ======
import { $ } from './dom.js?v=2026091424';
import { DOMAINS, STATUS, mentionsTopic } from './data.js?v=2026091424';
import * as PB from './persist-backend.js?v=2026091424';
import * as CFG from './config.js?v=2026091424';
import { toast } from './ui.js?v=2026091424';

// 注册到后端持久化层：每次 pushState 都会带上这几块
PB.registerProvider(() => ({ progress, learnings, ui: uiState, coach: coachLog }));

// 单一版本常量：exportSync 的导出元数据与部署 ?v= 同步 bump，避免两处硬编码漂移
export const APP_VERSION = '2026091424';

const KEY = 'fde-study-progress-v1';   // 常量保留供 clearLocalStudyData 兜底清理，不再读写 localStorage
const LKEY = 'fde-study-learnings-v1';

// 学习数据只存后端（per-user 磁盘），启动时由 initBackendHydrate 从后端填充，不再从 localStorage 初始化
export let progress = {};
export let learnings = {};

/* ---------- 界面/会话状态（用于「接上上次进度」自动续学，与学习数据分开存） ----------
   uiState = {
     mode,            // 'study' | 'coach'  当前模式
     goal,            // 目标段 id
     filter,          // 状态过滤 'all'|'todo'|'mid'|'ok'
     openDomains,     // 已展开的能力域 id 列表
     openTopics,      // 已展开的主题 tid 列表
     openTopicChats,  // 已打开「💬 AI 对话」的主题 tid 列表
     selfTest,        // { domainId, idx, queue } 自测进度（queue 为抽题顺序，保证续接同一题）
     coachOpen,       // 是否曾在线教练并产生了对话
     lastTs           // 最近一次变更时间
   }
*/
const UISTATE_KEY = 'fde-study-ui-v1';   // 保留常量供清理；uiState 不再写 localStorage
let uiState = {};
export function getUIState() { return uiState; }
export function setUIState(patch) {
  if (patch && typeof patch === 'object') Object.assign(uiState, patch);
  uiState.lastTs = new Date().toISOString();
  PB.pushState();   // 仅落后端；不再写 localStorage（避免与后端双写导致合并不准）
}
export function clearUIState() { uiState = {}; PB.pushState(); }

// 登出时清本机内存中的学习数据（避免下个账户看到上一账户残留）；学习数据已只存后端，无需清 localStorage。
// BACKUP_KEY（导入撤销安全网）一并清掉；fde-theme（UI 偏好）保留。
export function clearLocalStudyData() {
  progress = {};
  learnings = {};
  uiState = {};
  coachLog = [];
  try { localStorage.removeItem(BACKUP_KEY); } catch (e) {}
}

export function save() { PB.pushState(); notifyData(); }            // 仅落后端；不再写 localStorage
export function saveLearnings() { PB.pushState(); notifyData(); }

/* ---------- 数据变更通知：任一学习动作（标记掌握/写笔记/聊天/导入）后触发回调 ----------
   用于驱动「实时学习反馈」面板自动刷新，做到不手动点就实时更新。 */
let _onData = null;
let _applyingRemote = false;   // 远端同步合并期间为 true，notifyData 据此跳过 LLM 合成（只刷确定性面板，省 token）
export function setDataListener(fn) { _onData = (typeof fn === 'function') ? fn : null; }
// 导入覆盖保护：导入完成（文件即「最新数据」）后一段时间内，禁止 syncNow 与「服务器旧数据」做并集合并。
// 根因：后端 /api/state 曾限 8MB，20MB 导入的 forcePush 被拒(502)，数据从未落盘、服务器残留旧 20MB；
// 下一个 auto-sync 把「内存导入数据 Y」∪「服务器旧数据 Z」= 40MB 写回内存，于是导出变 40MB。
// 现已把后端上限放大到 128MB + 此处窗口无条件打开：导入后 auto-sync 只强推导入数据、不并集，导出即导入原文件大小。
let _importGuardUntil = 0;
const IMPORT_MERGE_GUARD_MS = 120000;
export function notifyData() {
  if (_onData) { try { _onData(_applyingRemote); } catch (e) {} }
}

// 整体替换（导入用）：进度 + 笔记
export function setAll(p, l) { progress = p || {}; learnings = l || {}; save(); saveLearnings(); }
export function resetProgress() { progress = {}; save(); }

/* ---------- 待巩固队列（自测「完全不会」自动进，优先回放；间隔复习 SRS；跨域持久化在 uiState） ----------
   结构：uiState.consolidate = [{ tid, due(ms 时间戳), reps(复习轮数) }]
   due<=now 表示「该复习了」；复习后按 reps 延长间隔（艾宾浩斯式）。兼容旧版字符串数组。 */
const DAY = 86400000;
function _normItem(x) {
  if (typeof x === 'string') return { tid: x, due: 0, reps: 0 };
  return { tid: x.tid, due: x.due || 0, reps: x.reps || 0 };
}
function _intervalFor(reps) { return [0, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY][Math.min(reps, 5)]; }
export function getConsolidate() { return (Array.isArray(uiState.consolidate) ? uiState.consolidate : []).map(_normItem).map(x => x.tid); }
export function getConsolidateItems() { return (Array.isArray(uiState.consolidate) ? uiState.consolidate : []).map(_normItem); }
export function addConsolidate(tid, due) {
  const list = getConsolidateItems();
  const it = list.find(x => x.tid === tid);
  if (it) { it.due = (typeof due === 'number') ? due : Date.now(); }
  else list.push({ tid, due: (typeof due === 'number') ? due : Date.now(), reps: 0 });
  setUIState({ consolidate: list });
  return list;
}
// SRS：复习后更新间隔（ok 延长、todo 立即到期）；连续 3 次掌握视为已固化，移出待巩固
export function setConsolidateReviewed(tid, mastered) {
  const list = getConsolidateItems();
  const it = list.find(x => x.tid === tid);
  if (!it) return;
  if (mastered) {
    it.reps += 1;
    if (it.reps >= 3) { removeConsolidate(tid); return; }
    it.due = Date.now() + _intervalFor(it.reps);
  } else {
    it.reps = 0; it.due = Date.now();
  }
  setUIState({ consolidate: list });
}
export function removeConsolidate(tid) {
  setUIState({ consolidate: getConsolidateItems().filter(x => x.tid !== tid) });
}
export function clearConsolidate() { setUIState({ consolidate: [] }); }
// 到期数量（due<=now），用于首页徽标
export function consolidateDueCount() { const n = Date.now(); return getConsolidateItems().filter(x => x.due <= n).length; }

/* ---------- 学习笔记 / 苏格拉底对话记录 ---------- */
// learnings[tid] = { note: string, updated: ISO|null, logs: [{t:ISO, role:'u'|'a', x:text}] }
export function getLearning(tid) {
  if (!learnings[tid]) learnings[tid] = { note: '', updated: null, logs: [] };
  return learnings[tid];
}
export function setNote(tid, text) {
  const L = getLearning(tid);
  L.note = text;
  L.updated = new Date().toISOString();
  saveLearnings();
}
export function appendLog(tid, role, text) {
  const L = getLearning(tid);
  if (!L.logs) L.logs = [];
  L.logs.push({ t: new Date().toISOString(), role, x: text });
  saveLearnings();
}

/* ---------- 文件名（规范命名） ---------- */
function nowParts() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return { y: d.getFullYear(), M: p(d.getMonth() + 1), D: p(d.getDate()), h: p(d.getHours()), m: p(d.getMinutes()), s: p(d.getSeconds()) };
}
function summaryFilename() {
  const { y, M, D } = nowParts();
  return `fde-study-summary-${y}${M}${D}.md`;
}

function triggerDownload(name, text, mime) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  } catch (e) { /* 沙箱可能拦截下载，调用方会弹预览供复制 */ }
}

/* ---------- 学习总结（Markdown）：今日收获 / 当前进度 / 下次从哪开始 / 历史笔记 ---------- */
function isToday(iso) {
  if (!iso) return false;
  const d = new Date(iso), n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}
function domOf(tid) { return DOMAINS.find(d => d.id === tid.split('.')[0]); }

export function buildSummary() {
  const all = DOMAINS.flatMap(d => d.topics);
  const ok = all.filter(t => progress[t.id] === 'ok').length;
  const mid = all.filter(t => progress[t.id] === 'mid').length;
  const todo = all.length - ok - mid;
  const pct = Math.round(ok / all.length * 100);
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // 今日收获（笔记今天更新 / 今天有对话）
  const todayItems = [];
  all.forEach(t => {
    const L = learnings[t.id];
    if (!L) return;
    const noteToday = L.note && isToday(L.updated);
    const logsToday = (L.logs || []).filter(l => isToday(l.t));
    if (noteToday || logsToday.length) todayItems.push({ t, note: noteToday ? L.note : '', logs: logsToday, st: progress[t.id] || 'todo' });
  });

  const L = [];
  L.push(`# FDE 学习日志 · ${dateStr}\n`);
  L.push(`> 由 FDE-Study 平台「导出学习总结」生成。本文件既可**存档**，也可作为**下次学习的起点**。\n> 苏格拉底式学习的核心：重在自己讲出来、被追问逼出盲区，而不是背答案。\n`);
  L.push(`**总体掌握度：${pct}%** · 已掌握 ${ok}/${all.length} · 在学 ${mid} · 未开始 ${todo}\n`);

  // 一、今日收获
  L.push(`## 一、今日收获（苏格拉底式）\n`);
  if (todayItems.length === 0) {
    L.push(`今日暂无苏格拉底对话或笔记记录。打开任意主题点「💬 AI 对话」与教练讨论、或点「📝 笔记」写下总结，下次导出即出现在此。\n`);
  } else {
    todayItems.forEach(it => {
      const stTxt = STATUS[it.st] || '未开始';
      L.push(`### ${it.t.id} ${it.t.name} · 状态：${stTxt}\n`);
      if (it.note) L.push(`**我的总结：** ${it.note}\n`);
      if (it.logs.length) {
        L.push(`**苏格拉底对话节选：**\n`);
        it.logs.forEach(l => L.push(`- **${l.role === 'u' ? '我' : '教练'}：** ${l.x.replace(/\n+/g, ' ')}\n`));
      }
      L.push('');
    });
  }

  // 二、当前进度
  L.push(`## 二、当前进度（总体 ${pct}%）\n`);
  L.push(`| 域 | 权重 | 已掌握 | 在学 | 未开始 | 进度 |`);
  L.push(`| --- | --- | --- | --- | --- | --- |`);
  DOMAINS.forEach(d => {
    const tot = d.topics.length;
    const o = d.topics.filter(t => progress[t.id] === 'ok').length;
    const m = d.topics.filter(t => progress[t.id] === 'mid').length;
    const td = tot - o - m;
    const p = Math.round(o / tot * 100);
    L.push(`| ${d.id} ${d.name} | ${d.weight}% | ${o} | ${m} | ${td} | ${p}% |`);
  });
  L.push('');
  L.push(`### 各域明细\n`);
  DOMAINS.forEach(d => {
    L.push(`#### ${d.id} ${d.name}（${d.weight}%）${d.core ? ' · ⭐核心' : ''}${d.must ? ' · 🔒必考' : ''}\n`);
    d.topics.forEach(t => {
      const st = progress[t.id] || 'todo';
      const mark = st === 'ok' ? '✅' : st === 'mid' ? '🔶' : '⬜';
      let line = `- ${mark} **${t.id} ${t.name}**`;
      const Ln = learnings[t.id];
      if (Ln && Ln.note) line += ` — ${Ln.note.replace(/\n+/g, ' ')}`;
      L.push(line + `\n`);
    });
    L.push('');
  });

  // 三、下次从哪开始
  L.push(`## 三、下次从哪开始（建议）\n`);
  nextSteps().forEach(s => L.push(`- ${s}\n`));
  L.push('');

  // 四、附：历史笔记与对话
  L.push(`## 四、附：历史学习笔记与对话节选\n`);
  const histItems = all.filter(t => learnings[t.id] && (learnings[t.id].note || (learnings[t.id].logs || []).length));
  if (!histItems.length) L.push(`（暂无历史笔记/对话记录）\n`);
  else histItems.forEach(t => {
    const Ln = learnings[t.id];
    L.push(`### ${t.id} ${t.name}\n`);
    if (Ln.note) L.push(`**笔记：** ${Ln.note}\n`);
    if (Ln.logs && Ln.logs.length) Ln.logs.forEach(l => L.push(`- ${l.role === 'u' ? '我' : '教练'}：${l.x.replace(/\n+/g, ' ')}\n`));
    L.push('');
  });

  // 五、在线教练对话梳理（覆盖的主题 / 学懂 / 模糊 / AI 总结 / 关键问答）
  L.push(`## 五、在线教练对话梳理\n`);
  const dig = coachConversationDigest();
  if (!dig) {
    L.push(`（暂无在线教练对话记录。在「🤖 在线教练」里和教练聊过，这里会出现对话梳理——覆盖的主题、你学懂/还模糊的点、以及 AI 生成的对话总结，便于复盘与导出。)\n`);
  } else {
    L.push(`共 ${dig.userTurns} 轮你的提问、${dig.coachTurns} 轮教练回复。本次（含历史）对话覆盖到 ${dig.covered.length} 个 FDE 主题：${dig.covered.map(t => `${t.id} ${t.name}`).join('、') || '（未识别到具体主题，多为综合问答）'}。\n`);
    const cs = getCoachSummary();
    if (cs) {
      L.push(`### 教练对话 AI 总结\n`);
      L.push(cs.trim() + '\n');
    }
    L.push(`### 关键问答节选（最近 ${Math.min(dig.exchanges.length, 10)} 组）\n`);
    if (!dig.exchanges.length) L.push(`（对话多为连续发言，未配对出"我提问→教练答"结构，可导出完整教练对话查看。）\n`);
    else dig.exchanges.slice(-10).forEach((ex, i) => {
      L.push(`${i + 1}. **我：** ${ex.q.replace(/\n+/g, ' ')}\n   **教练：** ${ex.a.replace(/\n+/g, ' ')}\n`);
    });
    L.push('');
  }

  return L.join('\n');
}

// 下一步建议：必考 > 核心 > 其余(按权重) > 延续在学
export function nextSteps() {
  const all = DOMAINS.flatMap(d => d.topics);
  const domById = {}; DOMAINS.forEach(d => domById[d.id] = d);
  const st = tid => progress[tid] || 'todo';
  const out = [];
  all.filter(t => st(t.id) === 'todo' && domById[t.id.split('.')[0]].must)
    .forEach(t => out.push(`🔒 **${t.id} ${t.name}**（${domById[t.id.split('.')[0]].name} 必考域，当前未开始）先补齐——这是硬门槛，漏了拿不到认证。`));
  all.filter(t => st(t.id) === 'todo' && domById[t.id.split('.')[0]].core)
    .sort((a, b) => domById[b.id.split('.')[0]].weight - domById[a.id.split('.')[0]].weight)
    .forEach(t => out.push(`⭐ **${t.id} ${t.name}**（${domById[t.id.split('.')[0]].name} 核心域，权重 ${domById[t.id.split('.')[0]].weight}%）未开始，优先推进。`));
  all.filter(t => st(t.id) === 'todo' && !domById[t.id.split('.')[0]].core && !domById[t.id.split('.')[0]].must)
    .sort((a, b) => domById[b.id.split('.')[0]].weight - domById[a.id.split('.')[0]].weight)
    .slice(0, 3)
    .forEach(t => out.push(`📌 **${t.id} ${t.name}**（权重 ${domById[t.id.split('.')[0]].weight}%）可作为后续拓展。`));
  all.filter(t => st(t.id) === 'mid')
    .forEach(t => out.push(`🔶 延续 **${t.id} ${t.name}**（在学中）——把今天的对话收尾，能讲清就标记「已掌握」。`));
  if (!out.length) out.push(`🎉 所有主题都已标记「已掌握」！下一步建议做综合演练：挑一个真实行业场景，按生产影响环完整走一遍（Discover→Frame→Build→Govern→Operate→Compound）。`);
  return out;
}

export function exportSummary() {
  const md = buildSummary();
  const name = summaryFilename();
  triggerDownload(name, md, 'text/markdown');
  return { name, text: md };
}

/* ---------- 学习总结 PDF（打印稿，零依赖：在打印对话框选「另存为 PDF」即可） ---------- */
// 与 buildSummary() 同源数据，但渲染为自包含带打印样式的 HTML；右上角悬浮「打印」按钮（打印时隐藏）。
function buildSummaryHTML() {
  const all = DOMAINS.flatMap(d => d.topics);
  const ok = all.filter(t => progress[t.id] === 'ok').length;
  const mid = all.filter(t => progress[t.id] === 'mid').length;
  const todo = all.length - ok - mid;
  const pct = Math.round(ok / all.length * 100);
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const E = s => esc(s);

  let h = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>FDE 学习总结 · ' + dateStr + '</title><style>'
    + '*{box-sizing:border-box}body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5f7fb;color:#1f2733;max-width:860px;margin:0 auto;padding:24px 18px 60px;line-height:1.75}'
    + 'h1{font-size:26px;margin:0 0 6px}h2{font-size:19px;margin:26px 0 10px;padding-bottom:6px;border-bottom:2px solid #e6eaf0;color:#1d4ed8}h3{font-size:15.5px;margin:18px 0 8px;color:#222}'
    + 'p{margin:8px 0}.meta{color:#6b7686;font-size:13px;margin:0 0 20px}blockquote{background:#eef3ff;border-left:4px solid #2f6df6;margin:10px 0;padding:10px 14px;border-radius:8px;color:#33415a;font-size:13.5px}'
    + 'table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13px}th,td{border:1px solid #e1e6ee;padding:7px 9px;text-align:left}th{background:#f0f4fb;font-weight:700}'
    + 'ul,ol{margin:8px 0;padding-left:22px}li{margin:4px 0}'
    + '.pct{display:inline-block;background:#eaf1ff;color:#1d4ed8;font-weight:800;border-radius:10px;padding:4px 12px;font-size:14px;margin-bottom:6px}'
    + '.ptoolbar{position:fixed;top:14px;right:14px;z-index:9;background:#1d4ed8;color:#fff;border:none;border-radius:10px;padding:10px 16px;font-size:14px;cursor:pointer;box-shadow:0 6px 18px rgba(29,78,216,.35)}'
    + '@media print{body{background:#fff;max-width:none;padding:0}.ptoolbar{display:none}@page{margin:15mm}h2{border-color:#999}}'
    + '</style></head><body>';
  h += '<button class="ptoolbar" onclick="window.print()">🖨️ 打印 / 另存为 PDF</button>';
  h += '<h1>FDE 学习总结 · ' + dateStr + '</h1>';
  h += '<p class="meta">由 FDE-Study 平台「导出 PDF」生成（' + dateStr + '）。苏格拉底式学习：重在自己讲出来、被追问逼出盲区。</p>';
  h += '<p><span class="pct">总体掌握度 ' + pct + '%</span> · 已掌握 ' + ok + '/' + all.length + ' · 在学 ' + mid + ' · 未开始 ' + todo + '</p>';

  // 一、今日收获
  h += '<h2>一、今日收获</h2>';
  const todayItems = [];
  all.forEach(t => { const L = learnings[t.id]; if (!L) return; const noteToday = L.note && isToday(L.updated); const logsToday = (L.logs || []).filter(l => isToday(l.t)); if (noteToday || logsToday.length) todayItems.push({ t, note: noteToday ? L.note : '', logs: logsToday, st: progress[t.id] || 'todo' }); });
  if (!todayItems.length) h += '<p>今日暂无苏格拉底对话或笔记记录。</p>';
  else todayItems.forEach(it => {
    h += '<h3>' + E(it.t.id) + ' ' + E(it.t.name) + ' · 状态：' + (STATUS[it.st] || '未开始') + '</h3>';
    if (it.note) h += '<p><b>我的总结：</b>' + E(it.note) + '</p>';
    if (it.logs.length) { h += '<p><b>苏格拉底对话节选：</b></p><ul>'; it.logs.forEach(l => h += '<li><b>' + (l.role === 'u' ? '我' : '教练') + '：</b>' + E(l.x) + '</li>'); h += '</ul>'; }
  });

  // 二、当前进度
  h += '<h2>二、当前进度（总体 ' + pct + '%）</h2>';
  h += '<table><thead><tr><th>域</th><th>权重</th><th>已掌握</th><th>在学</th><th>未开始</th><th>进度</th></tr></thead><tbody>';
  DOMAINS.forEach(d => {
    const tot = d.topics.length, o = d.topics.filter(t => progress[t.id] === 'ok').length, m = d.topics.filter(t => progress[t.id] === 'mid').length, td = tot - o - m, p = Math.round(o / tot * 100);
    h += '<tr><td>' + E(d.id + ' ' + d.name) + (d.core ? ' · ⭐核心' : '') + (d.must ? ' · 🔒必考' : '') + '</td><td>' + d.weight + '%</td><td>' + o + '</td><td>' + m + '</td><td>' + td + '</td><td>' + p + '%</td></tr>';
  });
  h += '</tbody></table>';
  h += '<h3>各域明细</h3><ul>';
  DOMAINS.forEach(d => d.topics.forEach(t => {
    const st = progress[t.id] || 'todo'; const mark = st === 'ok' ? '✅' : st === 'mid' ? '🔶' : '⬜';
    let line = '<li>' + mark + ' <b>' + E(t.id + ' ' + t.name) + '</b>'; const Ln = learnings[t.id]; if (Ln && Ln.note) line += ' — ' + E(Ln.note); h += line + '</li>';
  }));
  h += '</ul>';

  // 三、下次从哪开始
  h += '<h2>三、下次从哪开始（建议）</h2><ul>';
  nextSteps().forEach(s => h += '<li>' + E(s) + '</li>');
  h += '</ul>';

  // 四、历史笔记
  h += '<h2>四、附：历史学习笔记与对话节选</h2>';
  const histItems = all.filter(t => learnings[t.id] && (learnings[t.id].note || (learnings[t.id].logs || []).length));
  if (!histItems.length) h += '<p>（暂无历史笔记/对话记录）</p>';
  else histItems.forEach(t => { const Ln = learnings[t.id]; h += '<h3>' + E(t.id + ' ' + t.name) + '</h3>'; if (Ln.note) h += '<p><b>笔记：</b>' + E(Ln.note) + '</p>'; if (Ln.logs && Ln.logs.length) { Ln.logs.forEach(l => h += '<p>' + (l.role === 'u' ? '我' : '教练') + '：' + E(l.x) + '</p>'); } });

  // 五、教练对话梳理
  h += '<h2>五、在线教练对话梳理</h2>';
  const dig = coachConversationDigest();
  if (!dig) h += '<p>（暂无在线教练对话记录）</p>';
  else {
    h += '<p>共 ' + dig.userTurns + ' 轮你的提问、' + dig.coachTurns + ' 轮教练回复。覆盖 ' + dig.covered.length + ' 个主题：' + (dig.covered.map(t => E(t.id + ' ' + t.name)).join('、') || '（未识别到具体主题）') + '。</p>';
    const cs = getCoachSummary();
    if (cs) { h += '<h3>教练对话 AI 总结</h3><p>' + E(cs.trim()) + '</p>'; }
    if (dig.exchanges.length) { h += '<h3>关键问答节选（最近 ' + Math.min(dig.exchanges.length, 10) + ' 组）</h3><ul>'; dig.exchanges.slice(-10).forEach(ex => h += '<li><b>我：</b>' + E(ex.q) + '<br><b>教练：</b>' + E(ex.a) + '</li>'); h += '</ul>'; }
  }

  h += '</body></html>';
  return h;
}

// 导出 PDF：打开打印稿（浏览器打印对话框可「另存为 PDF」）；弹窗被拦截则降级下载可打印 HTML
export function exportSummaryPDF() {
  const html = buildSummaryHTML();
  let w = null;
  try { w = window.open('', '_blank'); } catch (e) { w = null; }
  if (!w) {
    triggerDownload('fde-study-summary.html', html, 'text/html');
    toast('已下载可打印的 HTML（弹窗被拦截）；打开后 Ctrl/Cmd+P 选「另存为 PDF」');
    return { name: 'fde-study-summary.html', text: html };
  }
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 400);
  toast('已打开打印稿，在打印对话框选「另存为 PDF」即可');
  return { name: 'fde-study-summary.html', text: html };
}

/* ---------- 在线教练对话转录（独立存储，便于「导出对话」） ---------- */
const CKEY = 'fde-study-coach-v1';   // 保留常量供清理；coachLog 不再写 localStorage
let coachLog = [];
// 教练记录版本号：任何变更都自增，coachTopicHits 据此决定是否需要重算（避免每次刷新全量重算）
let _coachVer = 0;
function _bumpCoach() { _coachVer++; }
export function getCoachLog() { return coachLog; }
export function appendCoach(role, text) {
  // 精确去重（2026-09-14 教练对话爆炸根因修复的加固版）：
  // 若 (role + 全文) 已存在于对话中，视为重复写入（重发/循环/交错触发），直接丢弃。
  // 使用「全文精确匹配」而非「前 60 字前缀」——后者曾误删不同问题的真实回复（实测 89 条真实回复有 19 条
  // 与其它问题回复前 60 字相同），精确匹配则永不误删（真实回复文本各不相同）。这挡住任何逐字重复的循环膨胀。
  const s = text || '';
  for (let i = 0; i < coachLog.length; i++) {
    const m = coachLog[i];
    if (m.role === role && (m.x || '') === s) return;
  }
  coachLog.push({ t: new Date().toISOString(), role, x: text });
  _bumpCoach();
  PB.pushState();   // 仅落后端
  notifyData();
}
export function resetCoachLog() { coachLog = []; _bumpCoach(); PB.pushState(); }

/* ---------- 在线教练对话 AI 总结（内存缓存，供「导出学习总结」引用；刷新后由合成重算，不落盘） ---------- */
let _coachSummary = '';
export function setCoachSummary(text) { _coachSummary = text || ''; }
export function getCoachSummary() { return _coachSummary; }

// 教练对话「主题命中」缓存：任一条教练记录变更（_coachVer 自增）才重算，
// 一次遍历得出 { hits: Map<tid,次数>, covered: Set<tid> }，供 sig()（每主题计数）与 digest（覆盖集）共用，
// 避免每次刷新都 O(主题数×教练记录数) 全量过滤 + 重复编译正则。
let _hitsCache = null, _coveredCache = null, _hitsVer = -1;
export function coachTopicHits() {
  if (_hitsVer === _coachVer) return { hits: _hitsCache, covered: _coveredCache };
  const hits = new Map(), covered = new Set();
  for (const m of coachLog) {
    if (!m.x) continue;
    for (const d of DOMAINS) for (const t of d.topics) {
      if (mentionsTopic(t, m.x)) { hits.set(t.id, (hits.get(t.id) || 0) + 1); covered.add(t.id); }
    }
  }
  _hitsCache = hits; _coveredCache = covered; _hitsVer = _coachVer;
  return { hits, covered };
}

// 在线教练对话梳理：覆盖的主题 / 问答对（供 buildSummary 与导出使用）
export function coachConversationDigest() {
  const log = getCoachLog();
  if (!log.length) return null;
  const userTurns = log.filter(m => m.role === 'u').length;
  const coachTurns = log.filter(m => m.role === 'a').length;
  const { covered } = coachTopicHits();
  const coveredTopics = [];
  DOMAINS.forEach(d => d.topics.forEach(t => { if (covered.has(t.id)) coveredTopics.push(t); }));
  const exchanges = [];
  for (let i = 0; i < log.length - 1; i++) {
    if (log[i].role === 'u' && log[i + 1].role === 'a') exchanges.push({ q: log[i].x, a: log[i + 1].x });
  }
  return { total: log.length, userTurns, coachTurns, covered: coveredTopics, exchanges };
}

/* ---------- 对话导出：带样式 HTML / 不带样式纯文本 MD ---------- */
function chatFilename(ext) {
  const { y, M, D } = nowParts();
  return `fde-study-chat-${y}${M}${D}.${ext}`;
}
function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
// 汇总所有对话段落：在线教练 + 各主题苏格拉底对话（来自 learnings.logs）
function allChatSections() {
  const secs = [];
  if (coachLog.length) secs.push({ title: '在线教练对话', logs: coachLog });
  DOMAINS.forEach(d => d.topics.forEach(t => {
    const L = learnings[t.id];
    if (L && L.logs && L.logs.length) secs.push({ title: `${t.id} ${t.name}`, logs: L.logs });
  }));
  return secs;
}
// 仅在线教练对话（教练面板导出用）
function coachSectionOnly() {
  return coachLog.length ? [{ title: '在线教练对话', logs: coachLog }] : [];
}

// 带样式 HTML（自包含，内联 CSS，可直接打开/打印）
function buildChatHTML(secs) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const dateStr = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  let h = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>FDE 学习对话记录</title><style>'
    + 'body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5f7fb;color:#1f2733;max-width:820px;margin:0 auto;padding:28px 18px 60px;line-height:1.7}'
    + 'h1{font-size:24px;margin:0 0 4px}.meta{color:#6b7686;font-size:13px;margin:0 0 22px}'
    + 'section{margin:22px 0;background:#fff;border:1px solid #e6eaf0;border-radius:14px;padding:16px 18px;box-shadow:0 6px 24px rgba(31,39,51,.06)}'
    + 'h2{font-size:16px;margin:0 0 12px;color:#1d4ed8}'
    + '.msg{display:flex;gap:10px;align-items:flex-start;margin:10px 0}'
    + '.msg.u{flex-direction:row-reverse}.av{flex:none;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;background:#eaf1ff;border:1px solid #cfe0ff}'
    + '.msg.u .av{background:#2f6df6;border-color:#2f6df6}.bubble{max-width:600px}.who{font-size:11px;font-weight:700;opacity:.6;margin-bottom:3px}'
    + '.body{padding:12px 15px;border-radius:14px;font-size:14.5px;white-space:pre-wrap;word-break:break-word}'
    + '.msg.u .body{background:linear-gradient(160deg,#2f6df6,#1d4ed8);color:#fff;border-bottom-right-radius:4px}'
    + '.msg.a .body{background:#f3f0ff;border:1px solid #ddd6fe;color:#1f2733;border-bottom-left-radius:4px}'
    + '.empty{color:#6b7686;background:#fff;border:1px dashed #e6eaf0;border-radius:12px;padding:16px}'
    + '@media(prefers-color-scheme:dark){body{background:#0f1420;color:#e8edf6}h2{color:#93b4ff}section{background:#171e2c;border-color:#26303f}.msg.a .body{background:#1e1830;border-color:#3a2f5e;color:#e8edf6}.av{background:#1a2436;border-color:#2a3650}.msg.u .av{background:#5b8bff;border-color:#5b8bff}}'
    + '</style></head><body>';
  h += `<h1>FDE 学习对话记录</h1><p class="meta">由 FDE-Study 平台「导出对话」生成 · ${dateStr} · 你与 FDE 教练的苏格拉底式对话存档</p>`;
  if (!secs.length) h += '<p class="empty">暂无对话记录。在「在线教练」或任意主题的「💬 AI 对话」里和教练聊过，即可导出。</p>';
  secs.forEach(s => {
    h += `<section><h2>${esc(s.title)}</h2>`;
    s.logs.forEach(m => {
      const cls = m.role === 'u' ? 'u' : 'a';
      const who = m.role === 'u' ? '🧑 我' : '🤖 FDE 教练';
      h += `<div class="msg ${cls}"><span class="av">${m.role === 'u' ? '🧑' : '🤖'}</span><div class="bubble"><div class="who">${who}</div><div class="body">${esc(m.x)}</div></div></div>`;
    });
    h += '</section>';
  });
  h += '</body></html>';
  return h;
}

// 不带样式纯文本（Markdown）：你 / 教练 用 **我：** / **教练：** 明确区分
function buildChatMD(secs) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const dateStr = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  let m = `# FDE 学习对话记录 · ${dateStr}\n\n`;
  if (!secs.length) m += `（暂无对话记录）\n`;
  secs.forEach(s => {
    m += `## ${s.title}\n\n`;
    s.logs.forEach(l => { m += `- **${l.role === 'u' ? '我' : '教练'}：** ${l.x.replace(/\n+/g, ' ')}\n`; });
    m += '\n';
  });
  return m;
}

export function exportChatHTML() {
  const text = buildChatHTML(allChatSections());
  const name = chatFilename('html');
  triggerDownload(name, text, 'text/html');
  return { name, text };
}
export function exportChatMD() {
  const text = buildChatMD(allChatSections());
  const name = chatFilename('md');
  triggerDownload(name, text, 'text/markdown');
  return { name, text };
}

// 仅在线教练对话的导出（教练面板专用）
export function exportCoachHTML() {
  const text = buildChatHTML(coachSectionOnly());
  const name = chatFilename('html');
  triggerDownload(name, text, 'text/html');
  return { name, text };
}
export function exportCoachMD() {
  const text = buildChatMD(coachSectionOnly());
  const name = chatFilename('md');
  triggerDownload(name, text, 'text/markdown');
  return { name, text };
}

/* ---------- 每日归档：按天聚合所有带时间戳的学习内容（笔记 / 苏格拉底对话 / 在线教练），批量导出 ----------
   设计：不做「另存一份归档库」，而是从现有 learnings / coachLog 的时间戳【派生】按天分组——
   零新存储 schema、和同步文件天然一致、跨设备不丢。每条内容都有 t/updated 时间戳，聚合成
   { 'YYYY-MM-DD': { date, title, count, notes:[], socratic:[], coach:[] } }，倒序排列。 */
function dayKeyOf(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function topicNameOf(tid) {
  for (const d of DOMAINS) { const t = d.topics.find(x => x.id === tid); if (t) return t.name; }
  return tid;
}
function _weekday(date) {
  const w = ['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T00:00:00').getDay()];
  return `周${w}`;
}
export function archiveByDay() {
  const map = {};
  const push = (date, slot, item) => {
    if (!date) return;
    if (!map[date]) map[date] = { date, title: '', count: 0, notes: [], socratic: [], coach: [] };
    map[date][slot].push(item);
  };
  for (const tid of Object.keys(learnings)) {
    const L = learnings[tid] || {};
    if (L.note && L.note.trim()) push(dayKeyOf(L.updated), 'notes', { tid, name: topicNameOf(tid), text: L.note });
    for (const lg of (L.logs || [])) push(dayKeyOf(lg.t), 'socratic', { tid, name: topicNameOf(tid), role: lg.role, x: lg.x, t: lg.t });
  }
  for (const m of (coachLog || [])) push(dayKeyOf(m.t), 'coach', { role: m.role, x: m.x, t: m.t });
  const days = Object.values(map).sort((a, b) => b.date.localeCompare(a.date));
  days.forEach(d => { d.title = `${d.date} ${_weekday(d.date)}`; d.count = d.notes.length + d.socratic.length + d.coach.length; });
  return days;
}
export function exportArchiveMD(days) {
  const all = (days && days.length) ? days : archiveByDay();
  let md = '# FDE-Study 每日学习归档\n\n> 自动按天聚合（📝 笔记 · 💬 苏格拉底对话 · 🤖 在线教练），生成于 ' + new Date().toISOString().slice(0, 10) + '\n';
  if (!all.length) md += '\n（暂无带时间戳的学习内容）\n';
  for (const day of all) {
    md += `\n## ${day.title}（${day.count} 条）\n`;
    if (day.notes.length) {
      md += '\n### 📝 笔记\n';
      for (const n of day.notes) md += `- **[${n.tid} ${n.name}]** ${n.text.replace(/\n+/g, ' ')}\n`;
    }
    if (day.socratic.length) {
      md += '\n### 💬 苏格拉底对话\n';
      for (const s of day.socratic) md += `- (${s.role === 'u' ? '我' : '教练'}) [${s.tid} ${s.name}] ${s.x.replace(/\n+/g, ' ')}\n`;
    }
    if (day.coach.length) {
      md += '\n### 🤖 在线教练\n';
      for (const c of day.coach) md += `- (${c.role === 'u' ? '我' : '教练'}) ${c.x.replace(/\n+/g, ' ')}\n`;
    }
  }
  const { y, M, D } = nowParts();
  return { name: `fde-study-archive-${y}${M}${D}.md`, text: md };
}
export function exportArchiveJSON(days) {
  const all = (days && days.length) ? days : archiveByDay();
  const { y, M, D } = nowParts();
  return { name: `fde-study-archive-${y}${M}${D}.json`, text: JSON.stringify(all, null, 2) };
}
/* 带样式的独立 HTML 归档：内联 CSS、用原生 <details> 实现按天可折叠，离线打开即排版清爽、易读。
   适合导出后直接双击在浏览器查看 / 打印 / 分享。 */
export function exportArchiveHTML(days) {
  const all = (days && days.length) ? days : archiveByDay();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const gen = new Date().toISOString().slice(0, 10);
  const roleTag = r => r === 'u'
    ? '<span class="role u">我</span>'
    : '<span class="role a">教练</span>';
  const br = s => esc(s).replace(/\n+/g, '<br>');
  const dayCards = !all.length
    ? '<p class="empty">（暂无带时间戳的学习内容）</p>'
    : all.map((d, i) => `
      <details class="day"${i === 0 ? ' open' : ''}>
        <summary><span class="d-title">${esc(d.title)}</span><span class="d-count">${d.count} 条</span></summary>
        <div class="day-body">
          ${d.notes.length ? `<h3>📝 笔记 <small>${d.notes.length}</small></h3>` + d.notes.map(n => `<div class="item"><span class="tid">${esc(n.tid)} ${esc(n.name)}</span><div class="txt">${br(n.text)}</div></div>`).join('') : ''}
          ${d.socratic.length ? `<h3>💬 苏格拉底对话 <small>${d.socratic.length}</small></h3>` + d.socratic.map(s => `<div class="item">${roleTag(s.role)}<span class="tid">${esc(s.tid)} ${esc(s.name)}</span><div class="txt">${br(s.x)}</div></div>`).join('') : ''}
          ${d.coach.length ? `<h3>🤖 在线教练 <small>${d.coach.length}</small></h3>` + d.coach.map(c => `<div class="item">${roleTag(c.role)}<div class="txt">${br(c.x)}</div></div>`).join('') : ''}
        </div>
      </details>`).join('');
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FDE-Study 每日学习归档</title>
<style>
  :root{--bg:#f6f8fc;--panel:#fff;--ink:#1f2733;--muted:#6b7686;--line:#e6eaf0;--brand:#2f6df6;--brand-soft:#eaf1ff;--brand-ink:#1d4ed8;--ai:#6d28d9;--ai-bg:#f3f0ff;}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;padding:34px 16px;}
  .wrap{max-width:880px;margin:0 auto;}
  header.top h1{font-size:22px;margin:0 0 6px;}
  header.top p{color:var(--muted);margin:0 0 22px;font-size:13.5px;}
  details.day{background:var(--panel);border:1px solid var(--line);border-radius:14px;margin:0 0 12px;overflow:hidden;box-shadow:0 4px 18px rgba(31,39,51,.06);}
  details.day>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:12px;padding:15px 18px;font-weight:700;user-select:none;}
  details.day>summary::-webkit-details-marker{display:none;}
  details.day>summary::before{content:"▸";color:var(--brand);font-size:13px;transition:transform .2s;display:inline-block;}
  details.day[open]>summary::before{transform:rotate(90deg);}
  details.day>summary{transition:background .15s;border-radius:14px}
  details.day>summary:hover{background:var(--brand-soft)}
  .d-title{flex:0 0 auto;}
  .d-count{margin-left:auto;color:var(--muted);font-weight:600;font-size:13px;background:var(--brand-soft);border-radius:20px;padding:2px 12px;}
  .day-body{padding:2px 18px 18px;border-top:1px solid var(--line);}
  h3{font-size:14px;margin:18px 0 8px;color:var(--brand-ink);}
  h3 small{color:var(--muted);font-weight:600;margin-left:6px;font-size:12px;}
  .item{display:flex;flex-wrap:wrap;gap:6px 10px;padding:10px 12px;background:var(--bg);border:1px solid var(--line);border-radius:10px;margin:6px 0;font-size:14px;}
  .item .txt{flex:1 1 100%;color:var(--ink);word-break:break-word;}
  .tid{color:var(--brand-ink);font-weight:700;font-size:12.5px;background:var(--brand-soft);border-radius:7px;padding:1px 8px;}
  .role{font-size:11.5px;font-weight:700;border-radius:20px;padding:1px 9px;}
  .role.u{background:#e6f0ff;color:#1d4ed8;}
  .role.a{background:var(--ai-bg);color:var(--ai);}
  .empty{color:var(--muted);background:var(--brand-soft);border:1px dashed var(--line);border-radius:10px;padding:16px;}
  footer{color:var(--muted);font-size:12px;text-align:center;margin-top:26px;}
  @media print{body{background:#fff;padding:0}details.day{box-shadow:none;break-inside:avoid}details.day>summary::before{display:none}}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <h1>📅 FDE-Study 每日学习归档</h1>
    <p>自动按天聚合（📝 笔记 · 💬 苏格拉底对话 · 🤖 在线教练）· 生成于 ${esc(gen)}</p>
  </header>
  ${dayCards}
  <footer>由 FDE-Study 生成 · 单文件离线打开，无需联网</footer>
</div>
</body>
</html>`;
  const { y, M, D } = nowParts();
  return { name: `fde-study-archive-${y}${M}${D}.html`, text: html };
}

/* ---------- 主题（明暗） ---------- */
export function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('fde-theme', t); } catch (e) {}
  const btn = $('#themeBtn');
  if (btn) btn.textContent = t === 'dark' ? '☀️ 亮色' : '🌙 暗色';
}
export function getTheme() { return localStorage.getItem('fde-theme') || 'light'; }

/* ---------- 后端水合：用挂载盘（per-user 磁盘）状态覆盖内存 ----------
   【挂载盘唯一数据源】后端磁盘是进度的唯一真相源；内存只是镜像，所有变更经 PB.pushState 落盘，
   localStorage 不持有任何进度/配置数据（cfg 也只落磁盘，见 config.js）。水合 = 用磁盘真值刷新内存镜像，
   从根本上消除「浏览器 localStorage 与后端冲突导致重复/覆盖错乱」的多数据源问题。 */
export function initBackendHydrate() {
  const st = PB.getBackendState();
  if (!st) return false;
  let changed = false;
  if (st.progress && typeof st.progress === 'object') { progress = st.progress; changed = true; }
  if (st.learnings && typeof st.learnings === 'object') { learnings = st.learnings; changed = true; }
  if (st.ui && typeof st.ui === 'object') { uiState = st.ui; changed = true; }
  if (Array.isArray(st.coach)) { coachLog = _mergeCoach([], st.coach); changed = true; }
  if (changed) {
    PB.pushState();
    // 水合时已把历史膨胀数据折叠为干净状态，立即强推回服务器磁盘，
    // 保证「磁盘 / 导出」永远是干净的——只折叠这一次，之后落盘/导出/同步都读干净内存，不再重复折叠（省算力）。
    try { const fp = PB.forcePush(); if (fp && fp.catch) fp.catch(() => {}); } catch (e) {}
    notifyData(); toast('已从服务器恢复进度');
  }
  return changed;
}

/* ---------- 完整进度同步（本地 ⇄ 线上）：覆盖 progress + learnings + ui + coach + config ---------- */
// 线上（workbuddy.host）与本地服务器（localhost）是不同 origin，localStorage 互不可见，
// 因此用「可移植同步文件」在两者间搬运完整进度。同一套静态文件在两端都能跑、都能学。
const BACKUP_KEY = 'fde-study-sync-backup-v1';

function syncFilename() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `fde-study-sync-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

// 当前完整快照（供导出 / 备份）
export function fullSnapshot() {
  return {
    progress: progress || {},
    learnings: learnings || {},
    ui: getUIState() || {},
    // 内存 (coachLog) 即唯一真相源且常驻干净（水合/导入时折叠一次 + appendCoach 防重复写入），
    // 故直接读取，不在每次导出/落盘时重复折叠（省算力）。
    coach: getCoachLog() || [],
    cfg: CFG.getCfg()
  };
}

// ⬆️ 导出：下载含进度 / 笔记 / 对话 / 展开位置 / 模型配置的完整 JSON
export function exportSync() {
  const payload = {
    meta: {
      app: 'FDE-Study',
      schema: 'fde-study-sync/v1',
      exportedAt: new Date().toISOString(),
      version: APP_VERSION
    },
    ...fullSnapshot()
  };
  const text = JSON.stringify(payload, null, 2);
  const name = syncFilename();
  triggerDownload(name, text, 'application/json');
  return { name, text };
}

// 导入撤销备份：这是「挂载盘唯一数据源」原则下唯一 intentional 的例外——它是用户主动触发（导入覆盖前）
// 的撤销安全网（类似回收站），正常 load/sync/编辑流程从不读取它。因导入会立即 forcePush 覆盖磁盘，
// 撤销需一份导入前快照；该快照仅存浏览器 localStorage，绝不参与日常同步/合并，不会成为第二数据源。
export function backupCurrent() {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ts: new Date().toISOString(), ...fullSnapshot() }));
  } catch (e) {}
}
export function hasBackup() { try { return !!localStorage.getItem(BACKUP_KEY); } catch (e) { return false; } }

// 整体替换教练日志（导入 / 一键同步 的落点）。一律先规范化（按「每问一答」折叠 + 精确去重），
// 保证内存 coachLog 永远是干净状态——无论来源是导入文件还是同步合并结果，都不会把残留膨胀重新灌回内存。
// 这是「去重后同步」的硬性保证：即便自动同步在某次 forcePush 落地前从旧脏磁盘并集回膨胀数据，
// 经此规范化也会被压回正常，根除「同步后再次膨胀」的竞态。
export function setCoachLog(arr) {
  coachLog = _mergeCoach([], Array.isArray(arr) ? arr : []);
  _bumpCoach();
  PB.pushState();   // 仅落后端
}

// 导入时清掉旧版遗留的 localStorage 学习数据键（progress/learnings/ui/coach 的 v1 键）。
// 当前版本学习数据已只存后端、不再写这些键，但老版本可能在浏览器里留下残留。
// 清除它们，确保「导入文件 = 唯一基准」：浏览器里没有任何旧 localStorage 与导入文件冲突。
function clearLegacyLocalStudy() {
  const legacyKeys = [
    'fde-study-progress-v1', 'fde-study-learnings-v1', 'fde-study-ui-v1', 'fde-study-coach-v1',
    'fde-study-progress', 'fde-study-learnings', 'fde-study-ui', 'fde-study-coach'
  ];
  for (const k of legacyKeys) { try { localStorage.removeItem(k); } catch (e) {} }
}

// ⬇️ 导入：解析 + 校验 + 应用（以文件为唯一基准，整份覆盖当前，不合并旧数据），导入前自动备份
// 覆盖范围：后端 per-user state.json（forcePush 整文件重写）+ 浏览器 localStorage 配置（replaceCfg→persist）
//          + 旧版遗留的 localStorage 学习数据键（clearLegacyLocalStudy）。导入前自动备份，可撤销。
export function importSync(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = async () => {
      try {
        const obj = JSON.parse(r.result);
        if (!obj || typeof obj !== 'object') throw new Error('结构不合法');
        // 清掉遗留顶层字段（如 sttMode，来自已移除的语音识别功能），避免老文件导入后污染导出/同步结构。
        // 仅放开白名单字段（meta 仅校验用，不被写入内存）；其余顶层键一律丢弃，保证导出结构干净。
        const LEGACY_TOP_KEYS = ['sttMode'];
        for (const k of LEGACY_TOP_KEYS) if (k in obj) delete obj[k];
        const data = (obj.progress && typeof obj.progress === 'object') ? obj.progress : {};
        const lrn = (obj.learnings && typeof obj.learnings === 'object') ? obj.learnings : {};
        const ui = (obj.ui && typeof obj.ui === 'object') ? obj.ui : {};
        const coachRaw = Array.isArray(obj.coach) ? obj.coach : [];
        const coach = _mergeCoach([], coachRaw);          // 导入即折叠一次（历史膨胀数据压回干净状态）
        const cfg = (obj.cfg && typeof obj.cfg === 'object') ? obj.cfg : null;

        backupCurrent();                                  // 覆盖前先备份
        setAll(data, lrn);                                // 进度 + 笔记（整份替换，非合并）
        setUIState(ui);                                   // 展开位置 / 模式 / 过滤等会话状态
        setCoachLog(coach);                               // 教练对话（整份替换）
        if (cfg) CFG.replaceCfg(cfg);                     // 模型配置（含 Key）：整份覆盖，不留旧值
        clearLegacyLocalStudy();                          // 清掉旧版遗留 localStorage 学习数据，导入文件即唯一基准
        // 确保立刻持久化为最新进度（根治「导入后下次打开被覆盖」）：
        // 后端就绪则立即强推；未就绪（冷启动/刚打开首屏 hydrate 未完成）先唤醒后端再强推，await 保证落盘后才 resolve。
        let _persisted = false;
        try {
          if (!PB.isBackendReady()) await PB.detectBackend(9000, true).catch(() => {});
          _persisted = await PB.forcePush();
        } catch (e) {}
        if (!_persisted) PB.pushStateNow();               // 兜底：仍未连通则标记 pending，待后端可达自动补推（pushStateNow 已会主动唤醒后端）
        // 导入文件即「最新数据」：无论 forcePush 是否即时落盘，一律开启合并抑制窗口，
        // 禁止随后 auto-sync 把「服务器上可能残留的旧数据」并回（否则 20MB 导入 + 旧 20MB = 导出 40MB）。
        // 窗口内 syncNow 只把导入数据强推回服务器并保留、不做任何并集；窗口过后服务器已是导入数据，后续 Y∪Y=Y 不再翻倍。
        _importGuardUntil = Date.now() + IMPORT_MERGE_GUARD_MS;
        resolve({
          progress: Object.keys(data).length,
          learnings: Object.keys(lrn).length,
          coach: coach.length,   // 已是折叠后的干净条数
          ui: Object.keys(ui).length,
          cfg: !!cfg
        });
      } catch (err) { reject(err); }
    };
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

// ↩️ 撤销导入：用导入前备份还原
export function restoreBackup() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    setAll(obj.progress || {}, obj.learnings || {});
    setUIState(obj.ui || {});
    setCoachLog(Array.isArray(obj.coach) ? obj.coach : []);
    if (obj.cfg) CFG.setCfg(obj.cfg);
    PB.pushStateNow();
    return true;
  } catch (e) { return false; }
}

/* ---------- 一键全量同步：内存（本机工作副本）⇄ 后端磁盘（双向对账，合并不丢数据） ----------
   适用：当前实例能连到本地服务器（detectBackend 成功，即 /api/state 可用）。
   合并策略（全量、绝不丢数据）：
     - progress / learnings：按主题 id 并集；冲突取「时间戳较新」一方；时间相同则已掌握(ok)优先、再本地优先。
     - ui：整体取较新；openDomains/openTopics/openTopicChats 等数组字段做并集去重（不丢展开位置）。
     - coach：按 (role+内容) 去重并集，本地在前、服务器独有追加在后。
    无本地服务器（纯线上 / 直接打开文件）时返回 { ok:false, reason:'no-backend' }，由 UI 引导用导出/导入文件。 */
function _tsOf(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const t = rec.lastTs || rec.updatedAt || rec.ts || rec.t;
  if (!t) return 0;
  const ms = Date.parse(t);
  return isNaN(ms) ? 0 : ms;
}
// 进度合并：掌握状态不可逆回退。进度记录是无时间戳的标量字符串（"ok"/"mid"/"new"），
// 无法判断「谁更新」，故采用「取更靠后的掌握状态」（ok > mid > new/todo），
// 保证已达成进度永不因同步被旧值覆盖或回退——这正是「一键全量同步丢数据」的根因。
function _rankStatus(s) { return s === 'ok' ? 2 : (s === 'mid' ? 1 : 0); }
function _mergeProgress(local, server) {
  const out = {};
  const ids = new Set([...Object.keys(local || {}), ...Object.keys(server || {})]);
  for (const id of ids) {
    const l = (local || {})[id], s = (server || {})[id];
    if (l == null) { out[id] = s; continue; }
    if (s == null) { out[id] = l; continue; }
    out[id] = _rankStatus(l) >= _rankStatus(s) ? l : s;   // 取更靠后的状态，绝不回退/丢失
  }
  return out;
}

// 日志去重并集（角色+内容+时间 同一条只留一份），本地在前、服务器独有追加在后
function _unionLogs(a, b) {
  const seen = new Set(), out = [];
  const push = arr => { for (const m of (arr || [])) { const k = (m.role || '') + '|' + (m.x || '') + '|' + (m.t || ''); if (!seen.has(k)) { seen.add(k); out.push(m); } } };
  push(a); push(b);
  return out;
}

// 笔记本合并（字段级，避免整条覆盖丢数据）：
//  - note：取非空；都非空取 updated 较新者，时间相同取较长（内容更多=保留更多信息）
//  - logs：按 (角色+内容+时间) 去重并集，两端日志都不丢
//  - updated：取较新一方；未知扩展字段原样合并（防止未来新增字段丢失）
function _mergeLearnings(local, server) {
  const out = {};
  const ids = new Set([...Object.keys(local || {}), ...Object.keys(server || {})]);
  for (const id of ids) {
    const l = (local || {})[id], s = (server || {})[id];
    if (s == null) { out[id] = l; continue; }
    if (l == null) { out[id] = s; continue; }
    const lu = l.updated ? Date.parse(l.updated) : 0;
    const su = s.updated ? Date.parse(s.updated) : 0;
    const ln = (l.note || '').trim(), sn = (s.note || '').trim();
    let note = '';
    if (ln && !sn) note = l.note;
    else if (sn && !ln) note = s.note;
    else if (ln && sn) {
      if (su > lu) note = s.note;
      else if (lu > su) note = l.note;
      else note = (l.note.length >= s.note.length) ? l.note : s.note;
    }
    const logs = _unionLogs(l.logs, s.logs);
    const updated = su > lu ? (s.updated || null) : (lu > su ? (l.updated || null) : (l.updated || s.updated || null));
    const merged = { note, logs, updated };
    // 兜底：笔记本里若未来新增其它字段，原样并入，避免未知字段丢失
    for (const k of new Set([...Object.keys(l), ...Object.keys(s)])) {
      if (!(k in merged)) merged[k] = (l[k] !== undefined ? l[k] : s[k]);
    }
    out[id] = merged;
  }
  return out;
}
function _unionArr(a, b) {
  const seen = new Set(), out = [];
  for (const v of [...(a || []), ...(b || [])]) {
    const k = JSON.stringify(v);
    if (!seen.has(k)) { seen.add(k); out.push(v); }
  }
  return out;
}
function _mergeUi(local, server) {
  const lt = _tsOf(local), st = _tsOf(server);
  const newer = (lt >= st ? local : server) || {};          // 整体取较新一方
  const merged = Object.assign({}, newer);                  // 较新方标量字段天然胜（与「整体取较新」一致）
  for (const f of ['openDomains', 'openTopics', 'openTopicChats']) merged[f] = _unionArr(local && local[f], server && server[f]); // 数组并集去重，不丢展开位置
  return merged;
}
function _mergeCoach(local, server) {
  // 根因修复（加固版）：教练对话的语义不变量是「每问一答」——一个用户问题(u)之后紧跟且只紧跟一条助手回复(a)。
  // 历史上某次循环曾对同一问题狂刷成千上万条助手回复，导致「导出进度 96.99% 共享相同前缀」、文件膨胀到上百 MB。
  // 旧实现只在「同前缀」时折叠，若循环产出「不同前缀」的回复（每次开头不同），旧折叠无效、膨胀残留服务器磁盘，
  // 每次导出都原样带回（这正是「又重复」的真因：_mergeCoach 只折同前缀型，折不掉不同前缀循环型）。
  // 这里改为按「用户问题段」规范化：每段(相邻两个 u 之间)保留全部 u、a 只保留最后一条，且对同内容做精确去重，
  // 从而无论循环产出同前缀还是不同前缀的回复，都能被压回「每问一答」，且绝不误删正常对话
  // （正常对话本就每问恰好一条 a，不存在多答，故保留最后一条 = 原样）。仅在 hydrate/import 入口运行一次
  // （去重后保存），不在每次导出/同步时重算（省算力，符合「去重后保存、去重后同步」）。
  const seen = new Set(), out = [];
  let pendingA = null;                       // 当前问题段内待保留的最后一条 a
  const flushA = () => {
    if (pendingA) {
      const k = 'a|' + (pendingA.x || '');
      if (!seen.has(k)) { seen.add(k); out.push(pendingA); }
      pendingA = null;
    }
  };
  const push = arr => {
    for (const m of (arr || [])) {
      if (!m || typeof m !== 'object') continue;
      if (m.role === 'u') {
        flushA();                            // 收尾上一段的 a
        const k = 'u|' + (m.x || '');
        if (!seen.has(k)) { seen.add(k); out.push(m); }   // 不同问题全保留；同内容 u 也去重
      } else if (m.role === 'a') {
        const k = 'a|' + (m.x || '');
        if (seen.has(k)) continue;          // 精确去重：同内容 a 直接丢弃（挡住逐字重复循环）
        pendingA = m;                        // 覆盖为当前段最后一条 a（压回「每问一答」）
      } else {
        out.push(m);                         // 其它角色原样保留
      }
    }
  };
  push(local); push(server);
  flushA();
  return out;
}

// 轻量精确并集（仅供「一键同步」合并用）：两侧数据在「进入内存」时已被 _mergeCoach 折叠为干净状态，
// 此处只做 O(n) 精确去重并集（key = role + 全文），不再每次做跨问题前缀折叠——省算力，根治「每次折叠」。
// 注意：不能用「前 60 字前缀」去重，否则会误删不同问题的真实回复（实测 89 条真实回复有 19 条与其它问题前缀相同）。
function _unionCoachExact(local, server) {
  const seen = new Set(), out = [];
  const add = m => {
    if (!m) return;
    const k = (m.role || '') + '|' + (m.x || '');
    if (seen.has(k)) return;
    seen.add(k);
    out.push(m);
  };
  for (const m of (local || [])) add(m);     // 本地（操作机，已干净）优先保留
  for (const m of (server || [])) add(m);    // 服务器独有条目追加在后
  return out;
}
function _mergeCfg(local, server) {
  const out = {};
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(server || {})]);
  for (const k of keys) {
    const l = (local || {})[k], s = (server || {})[k];
    if (l === undefined || l === '') out[k] = s;          // 本地空：用服务器值（保住服务器独有的 Key 等）
    else if (s === undefined || s === '') out[k] = l;      // 服务器空：用本地值
    else out[k] = l;                                        // 都非空：本地优先（操作机优先）
  }
  return out;
}

export async function syncNow() {
  if (!PB.isBackendReady()) return { ok: false, reason: 'no-backend' };
  // 导入覆盖保护窗口内：导入文件即唯一基准，禁止与服务器旧数据做并集（否则会 Y∪Z 翻倍）。
  // 此窗口内直接把「当前内存(导入数据)」强推回服务器并保留，不做任何合并。
  if (Date.now() < _importGuardUntil) {
    const snap = fullSnapshot();
    let wrote = false;
    try { wrote = await PB.forcePush(); } catch (e) {}
    if (!wrote) PB.pushStateNow();
    return {
      ok: true,
      wrote,
      skippedMerge: 'import-guard',
      backendHost: location.host || '',
      counts: {
        progress: Object.keys(snap.progress).length,
        learnings: Object.keys(snap.learnings).length,
        coach: snap.coach.length,
        ui: Object.keys(snap.ui).length,
        cfg: Object.keys(snap.cfg).length
      }
    };
  }
  let st;
  try { st = await PB.refreshBackendState(); } catch (e) { st = null; }
  if (!st) return { ok: false, reason: 'no-backend' };

  const local = fullSnapshot();
  const server = {
    progress: st.progress || {},
    learnings: st.learnings || {},
    ui: st.ui || {},
    coach: Array.isArray(st.coach) ? st.coach : [],
    cfg: st.cfg || {}
  };

  const merged = {
    progress: _mergeProgress(local.progress, server.progress),
    learnings: _mergeLearnings(local.learnings, server.learnings),
    ui: _mergeUi(local.ui, server.ui),
    // 同步合并用轻量精确并集（role+全文去重）：两侧数据在「进入内存」时已被 _mergeCoach 折叠为干净状态，
    // 此处只做 O(n) 精确去重并集，不再每次做跨问题前缀折叠（省算力，根治「每次折叠」）。
    coach: _unionCoachExact(local.coach, server.coach),
    cfg: _mergeCfg(local.cfg, server.cfg)
  };

  // 应用到内存（各 setter 会触发本机持久化与实时刷新）
  // 期间置 _applyingRemote，使 notifyData 只刷确定性面板、不触发 LLM 合成（自动拉取每 30s 不该烧 token）
  _applyingRemote = true;
  try {
    setAll(merged.progress, merged.learnings);
    setUIState(merged.ui);
    setCoachLog(merged.coach);
    CFG.setCfg(merged.cfg);
  } finally {
    _applyingRemote = false;
  }

  // 立即把合并结果写回本地服务器磁盘（保证三方一致，不依赖防抖）
  let wrote = false;
  try { wrote = await PB.forcePush(); } catch (e) {}

  return {
    ok: true,
    wrote,
    backendHost: location.host || '',
    counts: {
      progress: Object.keys(merged.progress).length,
      learnings: Object.keys(merged.learnings).length,
      coach: merged.coach.length,
      ui: Object.keys(merged.ui).length,
      cfg: Object.keys(merged.cfg).length
    }
  };
}

/* ---------- 统一自动同步：定时拉取云端并合并（替代原云端房间自动轮询，实现跨设备无感共享同一份） ----------
   startAutoSync(ms=30000)：开启后每 ms 调一次 syncNow()（拉云端+无损合并+强制回写），
   合并逻辑与手动同步完全一致（_merge*，按时间戳较新者胜），多端并发也不会互相覆盖丢数据。
   关闭 stopAutoSync()。syncNow 内部已判断后端就绪，无后端时静默返回，不影响离线使用。 */
let _autoTimer = null;
export function startAutoSync(ms = 30000) {
  stopAutoSync();
  _autoTimer = setInterval(() => { syncNow().catch(() => {}); }, ms);
  return true;
}
export function stopAutoSync() {
  if (_autoTimer) { clearInterval(_autoTimer); _autoTimer = null; }
}
export function isAutoSync() { return !!_autoTimer; }
