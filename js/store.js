// ====== store.js · 进度状态 + 本地持久化 + 主题 + 学习笔记 + 学习总结导出 ======
import { $ } from './dom.js?v=2026091122';
import { DOMAINS, STATUS } from './data.js?v=2026091122';

const KEY = 'fde-study-progress-v1';
const LKEY = 'fde-study-learnings-v1';

export let progress = load();
export let learnings = loadLearnings();

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function loadLearnings() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch (e) { return {}; } }

export function save() { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch (e) {} }
export function saveLearnings() { try { localStorage.setItem(LKEY, JSON.stringify(learnings)); } catch (e) {} }

// 整体替换（导入用）：进度 + 笔记
export function setAll(p, l) { progress = p || {}; learnings = l || {}; save(); saveLearnings(); }
export function resetProgress() { progress = {}; save(); }
export function resetLearnings() { learnings = {}; saveLearnings(); }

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
function progressFilename() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `fde-study-progress-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}
function summaryFilename() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `fde-study-summary-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.md`;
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

/* ---------- 导出进度 JSON（含笔记，便于机器同步/再导入） ---------- */
export function exportProgress() {
  const payload = {
    meta: {
      app: 'FDE-Study',
      schema: 'fde-study/v2',
      exportedAt: new Date().toISOString(),
      count: Object.keys(progress).length,
      statuses: { ok: '已掌握', mid: '在学中', todo: '未开始' }
    },
    progress, learnings
  };
  const text = JSON.stringify(payload, null, 2);
  const name = progressFilename();
  triggerDownload(name, text, 'application/json');
  return { name, text };
}

/* ---------- 从 File 导入：解析并归一化（兼容裸对象与带 meta 对象），返回进度 + 笔记 ---------- */
export function importProgress(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        const obj = JSON.parse(r.result);
        const data = (obj && typeof obj === 'object' && obj.progress && typeof obj.progress === 'object')
          ? obj.progress
          : (obj && typeof obj === 'object' ? obj : null);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('结构不合法');
        const lrn = (obj && typeof obj === 'object' && obj.learnings && typeof obj.learnings === 'object') ? obj.learnings : {};
        resolve({ count: Object.keys(data).length, progress: data, learnings: lrn });
      } catch (err) { reject(err); }
    };
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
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

  return L.join('\n');
}

// 下一步建议：必考 > 核心 > 其余(按权重) > 延续在学
function nextSteps() {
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

/* ---------- 主题（明暗） ---------- */
export function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('fde-theme', t); } catch (e) {}
  const btn = $('#themeBtn');
  if (btn) btn.textContent = t === 'dark' ? '☀️ 亮色' : '🌙 暗色';
}
export function getTheme() { return localStorage.getItem('fde-theme') || 'light'; }
