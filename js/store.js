// ====== store.js · 进度状态 + 本地持久化 + 主题 + 学习笔记 + 学习总结导出 ======
import { $ } from './dom.js?v=2026091325';
import { DOMAINS, STATUS, mentionsTopic } from './data.js?v=2026091325';
import * as PB from './persist-backend.js?v=2026091325';
import * as CFG from './config.js?v=2026091325';
import { toast } from './ui.js?v=2026091325';

// 注册到后端持久化层：每次 pushState 都会带上这几块
PB.registerProvider(() => ({ progress, learnings, ui: uiState, coach: coachLog }));

// 单一版本常量：exportSync 的导出元数据与部署 ?v= 同步 bump，避免两处硬编码漂移
export const APP_VERSION = '2026091325';

const KEY = 'fde-study-progress-v1';
const LKEY = 'fde-study-learnings-v1';

export let progress = load();
export let learnings = loadLearnings();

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
const UISTATE_KEY = 'fde-study-ui-v1';
let uiState = loadUIState();
function loadUIState() { try { return JSON.parse(localStorage.getItem(UISTATE_KEY)) || {}; } catch (e) { return {}; } }
// 本地最近变更时间戳（用于后端水合冲突检测：取较新者，避免旧磁盘覆盖新进度）
const LTS_KEY = 'fde-local-ts';
let localTs = Number(localStorage.getItem(LTS_KEY) || 0);
function touchLocal() { localTs = Date.now(); try { localStorage.setItem(LTS_KEY, String(localTs)); } catch (e) {} }
export function getUIState() { return uiState; }
export function setUIState(patch) {
  if (patch && typeof patch === 'object') Object.assign(uiState, patch);
  uiState.lastTs = new Date().toISOString();
  touchLocal();
  try { localStorage.setItem(UISTATE_KEY, JSON.stringify(uiState)); } catch (e) {}
  PB.pushState();
}
export function clearUIState() { uiState = {}; try { localStorage.removeItem(UISTATE_KEY); } catch (e) {} PB.pushState(); }

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function loadLearnings() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch (e) { return {}; } }

export function save() { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) {} touchLocal(); PB.pushState(); notifyData(); }
export function saveLearnings() { try { localStorage.setItem(LKEY, JSON.stringify(learnings)); } catch (e) {} touchLocal(); PB.pushState(); notifyData(); }

/* ---------- 数据变更通知：任一学习动作（标记掌握/写笔记/聊天/导入）后触发回调 ----------
   用于驱动「实时学习反馈」面板自动刷新，做到不手动点就实时更新。 */
let _onData = null;
export function setDataListener(fn) { _onData = (typeof fn === 'function') ? fn : null; }
export function notifyData() {
  if (_onData) { try { _onData(); } catch (e) {} }
  if (_autoCloud && !_applyingRemote) _scheduleAutoPush();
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
const CKEY = 'fde-study-coach-v1';
let coachLog = loadCoach();
function loadCoach() { try { return JSON.parse(localStorage.getItem(CKEY)) || []; } catch (e) { return []; } }
// 教练记录版本号：任何变更都自增，coachTopicHits 据此决定是否需要重算（避免每次刷新全量重算）
let _coachVer = 0;
function _bumpCoach() { _coachVer++; }
export function getCoachLog() { return coachLog; }
export function appendCoach(role, text) {
  coachLog.push({ t: new Date().toISOString(), role, x: text });
  try { localStorage.setItem(CKEY, JSON.stringify(coachLog)); } catch (e) {}
  touchLocal(); _bumpCoach();
  PB.pushState();
  notifyData();
}
export function resetCoachLog() { coachLog = []; try { localStorage.removeItem(CKEY); } catch (e) {} _bumpCoach(); PB.pushState(); }

/* ---------- 在线教练对话 AI 总结（持久化，供「导出学习总结」引用） ---------- */
const COACH_SUM_KEY = 'fde-study-coach-summary-v1';
export function setCoachSummary(text) { try { localStorage.setItem(COACH_SUM_KEY, text || ''); } catch (e) {} }
export function getCoachSummary() { try { return localStorage.getItem(COACH_SUM_KEY) || ''; } catch (e) { return ''; } }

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

/* ---------- 后端水合：用本地服务器磁盘状态覆盖内存 + localStorage（冲突检测：取较新者） ---------- */
// 关键修正：原先「后端永远优先」会在「导入同步文件后未等磁盘刷新就被旧磁盘覆盖」时丢进度。
// 现比较后端写入时间(st.ts) 与本地最近变更时间(localTs)：本地更新则保留本地并回推后端，避免旧磁盘覆盖新进度。
export function initBackendHydrate() {
  const st = PB.getBackendState();
  if (!st) return false;
  const backendTs = st.ts ? new Date(st.ts).getTime() : 0;
  if (backendTs && localTs && backendTs < localTs) {
    PB.pushState();   // 本地更新：把本地进度推回后端，保证下次启动一致
    toast('已采用本机最新进度（检测到本地比服务器磁盘更新，未覆盖）');
    return false;
  }
  let changed = false;
  if (st.progress && typeof st.progress === 'object') { progress = st.progress; save(); changed = true; }
  if (st.learnings && typeof st.learnings === 'object') { learnings = st.learnings; saveLearnings(); changed = true; }
  if (st.ui && typeof st.ui === 'object') {
    uiState = st.ui;
    try { localStorage.setItem(UISTATE_KEY, JSON.stringify(uiState)); } catch (e) {}
    changed = true;
  }
  if (Array.isArray(st.coach)) { coachLog = st.coach; try { localStorage.setItem(CKEY, JSON.stringify(coachLog)); } catch (e) {} changed = true; }
  if (changed) toast('已从本地服务器磁盘恢复进度');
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
    coach: getCoachLog() || [],
    cfg: CFG.getCfg(),
    sttMode: CFG.getSttMode()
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

// 备份当前状态（导入覆盖前调用，便于撤销）
export function backupCurrent() {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ts: new Date().toISOString(), ...fullSnapshot() }));
  } catch (e) {}
}
export function hasBackup() { try { return !!localStorage.getItem(BACKUP_KEY); } catch (e) { return false; } }

// 整体替换教练日志（导入用）
export function setCoachLog(arr) {
  coachLog = Array.isArray(arr) ? arr : [];
  try { localStorage.setItem(CKEY, JSON.stringify(coachLog)); } catch (e) {}
  touchLocal(); _bumpCoach();
  PB.pushState();
}

// ⬇️ 导入：解析 + 校验 + 应用（覆盖当前），导入前自动备份
export function importSync(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        const obj = JSON.parse(r.result);
        if (!obj || typeof obj !== 'object') throw new Error('结构不合法');
        const data = (obj.progress && typeof obj.progress === 'object') ? obj.progress : {};
        const lrn = (obj.learnings && typeof obj.learnings === 'object') ? obj.learnings : {};
        const ui = (obj.ui && typeof obj.ui === 'object') ? obj.ui : {};
        const coach = Array.isArray(obj.coach) ? obj.coach : [];
        const cfg = (obj.cfg && typeof obj.cfg === 'object') ? obj.cfg : null;
        const sttMode = typeof obj.sttMode === 'string' ? obj.sttMode : null;

        backupCurrent();                                  // 覆盖前先备份
        setAll(data, lrn);                                // 进度 + 笔记
        setUIState(ui);                                   // 展开位置 / 模式 / 过滤等会话状态
        setCoachLog(coach);                               // 教练对话
        if (cfg) CFG.setCfg(cfg);                         // 模型配置（含 Key）
        if (sttMode) CFG.setSttMode(sttMode);             // 语音纠错方式
        PB.pushState();                                   // 落盘（本地服务器有后端则写 data/state.json）
        resolve({
          progress: Object.keys(data).length,
          learnings: Object.keys(lrn).length,
          coach: coach.length,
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
    if (obj.sttMode) CFG.setSttMode(obj.sttMode);
    PB.pushState();
    return true;
  } catch (e) { return false; }
}

/* ---------- 一键全量同步：本机浏览器 localStorage ⇄ 本地服务器磁盘（双向对账，合并不丢数据） ----------
   适用：当前实例能连到本地服务器（detectBackend 成功，即 /api/state 可用）。
   合并策略（全量、绝不丢数据）：
     - progress / learnings：按主题 id 并集；冲突取「时间戳较新」一方；时间相同则已掌握(ok)优先、再本地优先。
     - ui：整体取较新；openDomains/openTopics/openTopicChats 等数组字段做并集去重（不丢展开位置）。
     - coach：按 (role+内容) 去重并集，本地在前、服务器独有追加在后。
     - cfg / sttMode：按 key 并集，两边都非空时本地优先（你正在操作的这台机器优先），服务器独有 key 保留。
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
  const seen = new Set(), out = [];
  const push = arr => { for (const m of (arr || [])) { const k = (m.role || '') + '|' + (m.x || ''); if (!seen.has(k)) { seen.add(k); out.push(m); } } };
  push(local); push(server);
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
  let st;
  try { st = await PB.refreshBackendState(); } catch (e) { st = null; }
  if (!st) return { ok: false, reason: 'no-backend' };

  const local = fullSnapshot();
  const server = {
    progress: st.progress || {},
    learnings: st.learnings || {},
    ui: st.ui || {},
    coach: Array.isArray(st.coach) ? st.coach : [],
    cfg: st.cfg || {},
    sttMode: st.sttMode || ''
  };

  const merged = {
    progress: _mergeProgress(local.progress, server.progress),
    learnings: _mergeLearnings(local.learnings, server.learnings),
    ui: _mergeUi(local.ui, server.ui),
    coach: _mergeCoach(local.coach, server.coach),
    cfg: _mergeCfg(local.cfg, server.cfg),
    sttMode: local.sttMode || server.sttMode || 'local+ai'
  };

  // 应用到内存 + localStorage（各 setter 会触发本机持久化与实时刷新）
  setAll(merged.progress, merged.learnings);
  setUIState(merged.ui);
  setCoachLog(merged.coach);
  CFG.setCfg(merged.cfg);
  CFG.setSttMode(merged.sttMode);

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

/* ---------- 云端一键同步：本机 ⇄ 自建同步服务器（手机⇄电脑跨设备，双向对账合并不丢数据） ----------
   适用：把 baseUrl 指向一个可公网访问、实现了 /api/cloud?room= 的 server.js 实例（本项目自带 server.js，部署到 Railway/云即可）。
   流程：GET 云端当前房间槽 → 与本地 fullSnapshot 用同一套 _merge* 合并 → 应用到内存+localStorage → POST 合并结果回云端。
   房间名即密钥：只有填了同一地址+同一房间名的两端才能读写同一份（个人单用户足够安全）。合并策略与 syncNow 完全一致。
   失败返回 { ok:false, reason:'no-config'|'network'|'cloud-write', error }，由 UI 提示。 */
export async function cloudSyncNow(baseUrl, room) {
  if (!baseUrl || !room) return { ok: false, reason: 'no-config' };
  const url = (String(baseUrl).replace(/\/+$/, '')) + '/api/cloud?room=' + encodeURIComponent(room);

  let cloud;
  try {
    const r = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
    cloud = r.ok ? await r.json() : {};
  } catch (e) {
    return { ok: false, reason: 'network', error: String((e && e.message) || e) };
  }
  if (!cloud || typeof cloud !== 'object' || Array.isArray(cloud)) cloud = {};

  const local = fullSnapshot();
  const merged = {
    progress: _mergeProgress(local.progress, cloud.progress || {}),
    learnings: _mergeLearnings(local.learnings, cloud.learnings || {}),
    ui: _mergeUi(local.ui, cloud.ui || {}),
    coach: _mergeCoach(local.coach, cloud.coach || []),
    cfg: _mergeCfg(local.cfg, cloud.cfg || {}),
    sttMode: local.sttMode || cloud.sttMode || 'local+ai'
  };

  // 应用到内存 + localStorage（各 setter 触发本机持久化与实时刷新）
  setAll(merged.progress, merged.learnings);
  setUIState(merged.ui);
  setCoachLog(merged.coach);
  CFG.setCfg(merged.cfg);
  CFG.setSttMode(merged.sttMode);

  // 把合并结果写回云端共享槽（保证两端收敛到同一份）
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged)
    });
    if (!r.ok) return { ok: false, reason: 'cloud-write', status: r.status };
  } catch (e) {
    return { ok: false, reason: 'network-write', error: String((e && e.message) || e) };
  }

  const hadCloud = !!(cloud && (Object.keys(cloud.progress || {}).length || (cloud.coach || []).length || Object.keys(cloud.learnings || {}).length));
  return {
    ok: true,
    pulled: hadCloud,
    counts: {
      progress: Object.keys(merged.progress).length,
      learnings: Object.keys(merged.learnings).length,
      coach: merged.coach.length,
      ui: Object.keys(merged.ui).length,
      cfg: Object.keys(merged.cfg).length
    }
  };
}

/* ---------- 实时自动同步：每次本地改动自动推、定时拉（实现「不同设备实时共享同一份文件」） ----------
   startAutoCloud(url, room)：开启后，store.notifyData（任一学习动作）会防抖 1.5s 推一次；同时每 8s 拉一次云端与其它端合并。
   合并逻辑与 cloudSyncNow 完全一致（_merge*，按时间戳较新者胜），故多端并发也不会互相覆盖丢数据。
   关闭 stopAutoCloud()。_applyingRemote 防止「拉取应用远端数据」反过来触发推送，避免自循环。 */
let _autoCloud = null, _autoTimer = null, _autoPoll = null, _applyingRemote = false;
function _scheduleAutoPush() {
  if (!_autoCloud || _applyingRemote) return;
  if (_autoTimer) clearTimeout(_autoTimer);
  _autoTimer = setTimeout(() => { cloudSyncNow(_autoCloud.url, _autoCloud.room).catch(() => {}); }, 1500);
}
export function startAutoCloud(url, room) {
  if (!url || !room) return false;
  stopAutoCloud();
  _autoCloud = { url, room };
  _autoPoll = setInterval(() => {
    _applyingRemote = true;
    cloudSyncNow(url, room).catch(() => {}).finally(() => { _applyingRemote = false; });
  }, 8000);
  return true;
}
export function stopAutoCloud() {
  if (_autoTimer) clearTimeout(_autoTimer);
  if (_autoPoll) clearInterval(_autoPoll);
  _autoTimer = _autoPoll = null; _autoCloud = null;
}
export function isAutoCloud() { return !!_autoCloud; }
