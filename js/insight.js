// ====== insight.js · 实时学习反馈（扎实区 / 薄弱区，每条注明好/不好在哪里） ======
// 设计：纯确定性分析，读 progress / learnings / coachLog，不依赖大模型，永远能实时出结果。
// 标记「真扎实」必须有证据（写了笔记 / 和教练讨论过 / 在线教练聊过），避免"只点了一下已掌握"被误判为学得好。
// 薄弱区细分为：未开始 / 在学 / 会了没沉淀（已掌握但无笔记无讨论），每条给具体可执行的补法。
import { progress, learnings, getCoachLog, getUIState, coachTopicHits } from './store.js?v=2026091415';
import { DOMAINS, mentionsTopic } from './data.js?v=2026091415';
import { $ } from './dom.js?v=2026091415';

let aiText = '';
let aiPending = false;

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 一个主题的实时信号（coachTopicHits 已缓存，避免每次刷新全量过滤教练记录）
function sig(t) {
  const st = progress[t.id] || 'todo';
  const L = learnings[t.id] || {};
  const note = (L.note || '').trim();
  const noteLen = note.length;
  const logs = (L.logs || []).length;
  // 在线教练对话里提到过该主题（按 id 或名称匹配，粗粒度但够用）
  const coachMentions = coachTopicHits().hits.get(t.id) || 0;
  return { st, noteLen, logs, coachMentions };
}

function goodWhy(s) {
  const ev = [];
  if (s.noteLen > 0) ev.push(`写了 ${s.noteLen} 字笔记`);
  if (s.logs > 0) ev.push(`和教练讨论过 ${s.logs} 轮`);
  if (s.coachMentions > 0) ev.push(`在线教练聊过 ${s.coachMentions} 次`);
  return `已掌握，且${ev.join('、')}——说明你真能讲清，不是只过了一遍。`;
}
function todoWhy(s, tag) {
  let b = '还没开始：没点开过、没讨论、没笔记。';
  if (tag) b += `（这是 ${tag} 主题，优先级更高）`;
  b += '建议从「📖 查说明」+「💬 AI 对话」起步，搞懂后再自评。';
  return b;
}
function midWhy(s) {
  let b = '在学中，可能只过了一遍，还没到"能讲清"的程度。';
  if (s.logs > 0) b += `你已和教练讨论 ${s.logs} 轮，继续深聊把盲区逼出来就能转正。`;
  else b += '还没和教练深聊过，点「💬 AI 对话」让教练追问你，把卡住的地方讲出来。';
  return b;
}
function shallowWhy(s) {
  let b = '已标记"已掌握"，但没写笔记、也没和教练讨论过——属于"会了没沉淀"，容易忘。';
  if (s.coachMentions > 0) b += '虽在教练里提过，但没沉淀成自己的总结。';
  b += '建议补一句自己的话（点「📝 笔记」），否则下次就生疏了。';
  return b;
}

// 薄弱区排序权重：未开始 > 在学 > 会了没沉淀；同档下必考 > 核心 > 权重高
function prio(x) {
  const base = x.kind === 'todo' ? 100 : x.kind === 'mid' ? 40 : 10;
  const must = x.d.must ? 5 : 0;
  const core = x.d.core ? 3 : 0;
  return base + (x.d.weight || 0) + must + core;
}

// 核心分析：返回 { good[], weak[], shallowCount, okTotal, allTotal }
export function analyze() {
  const good = [], weak = [];
  let shallowCount = 0;
  DOMAINS.forEach(d => d.topics.forEach(t => {
    const s = sig(t);
    const tag = d.must ? '必考' : (d.core ? '核心' : '');
    const ev = s.noteLen > 0 || s.logs > 0 || s.coachMentions > 0;
    if (s.st === 'ok' && ev) {
      good.push({ t, d, s, tag, why: goodWhy(s) });
    } else if (s.st === 'ok') {
      shallowCount++;
      weak.push({ t, d, s, tag, kind: 'shallow', why: shallowWhy(s) });
    } else if (s.st === 'mid') {
      weak.push({ t, d, s, tag, kind: 'mid', why: midWhy(s) });
    } else {
      weak.push({ t, d, s, tag, kind: 'todo', why: todoWhy(s, tag) });
    }
  }));
  weak.sort((a, b) => prio(b) - prio(a));
  return {
    good, weak, shallowCount,
    okTotal: good.length + shallowCount,
    allTotal: DOMAINS.reduce((n, d) => n + d.topics.length, 0)
  };
}

// 外部（app.js）写入 AI 教练点评文本
export function setAISummary(text) {
  aiText = text || '';
  const el = $('#fbAIText');
  if (el) el.innerHTML = text ? esc(text).replace(/\n/g, '<br>') : '';
}
export function getAISummary() { return aiText; }
export function setAIPending(p) {
  aiPending = !!p;
  const pend = $('#fbAiPending');
  if (pend) pend.style.display = p ? 'inline' : 'none';
}

// 渲染反馈面板（仅在面板存在于 DOM 时才渲染，避免无谓报错）
export function renderInsight() {
  const a = analyze();
  const sum = $('#fbSummary');
  if (sum) sum.innerHTML = `已掌握 <b>${a.okTotal}</b> 个（其中 <b style="color:var(--good)">${a.good.length}</b> 个真扎实 · <b style="color:var(--warn)">${a.shallowCount}</b> 个仅标记会了没沉淀） · 薄弱 <b style="color:var(--warn)">${a.weak.length}</b> 个`;

  const goodEl = $('#fbGood');
  if (goodEl) {
    if (!a.good.length) {
      goodEl.innerHTML = `<div class="fb-empty">还没有真扎实的主题——把一个主题点开，自测通过 + 写笔记 / 和教练聊聊，就会在这里出现。</div>`;
    } else {
      goodEl.innerHTML = a.good.map(x => `
        <div class="fb-item">
          <div class="fb-t"><span class="fb-code">${x.t.id}</span><span class="fb-name">${esc(x.t.name)}</span>${x.tag ? `<span class="fb-tag ${x.d.must ? 'must' : 'core'}">${x.tag}</span>` : ''}</div>
          <div class="fb-why good">✅ 好在这里：${esc(x.why)}</div>
        </div>`).join('');
    }
  }

  const weakEl = $('#fbWeak');
  if (weakEl) {
    if (!a.weak.length) {
      weakEl.innerHTML = `<div class="fb-empty">🎉 全部主题都真扎实了！可以挑一个真实行业场景，按生产影响环完整走一遍做综合演练。</div>`;
    } else {
      weakEl.innerHTML = a.weak.map(x => {
        const k = x.kind === 'todo' ? '未开始' : x.kind === 'mid' ? '在学中' : '会了没沉淀';
        return `<div class="fb-item">
          <div class="fb-t"><span class="fb-code">${x.t.id}</span><span class="fb-name">${esc(x.t.name)}</span><span class="fb-badge ${x.kind}">${k}</span>${x.tag ? `<span class="fb-tag ${x.d.must ? 'must' : 'core'}">${x.tag}</span>` : ''}</div>
          <div class="fb-why weak">⚠️ 不好在这里：${esc(x.why)}</div>
          <button class="btn mini fb-go" data-tid="${x.t.id}">💬 让教练带我补</button>
        </div>`;
      }).join('');
    }
  }
}

// 实时刷新入口：供 store 的数据变更通知调用
export function refreshInsight() {
  if (document.getElementById('fbGood')) renderInsight();
}

// 学习者画像上下文：基于实时进度 + 目标 + 薄弱区，生成供教练"自适应调整提问"的画像与引导原则。
// 由教练对话（coach.js）与主题苏格拉底对话（studychat.js）注入系统提示，使提问贴合用户实际掌握情况。
// 优化 B1：画像只在「进度/笔记/教练记录」变化时重算并缓存，对话中复用——不再每轮都 analyze() 重拼（省 token）。
let _lcCacheSig = null, _lcCacheVal = null, _lcVersion = 0;   // _lcVersion 必须显式声明：ESM 严格模式下给未声明变量自增会抛 ReferenceError（曾导致教练全程无回复）
function _lcSignature() {
  let lc = 0;
  try { lc = (getCoachLog() || []).length; } catch (e) {}
  const ln = Object.keys(learnings).map(tid => {
    const L = learnings[tid] || {};
    return (L.note || '').length + ':' + ((L.logs || []).length);
  }).join(',');
  return JSON.stringify(progress) + '#' + lc + '#' + ln;
}
export function learnerContext() {
  const sig = _lcSignature();
  if (sig === _lcCacheSig && _lcCacheVal) return _lcCacheVal;
  _lcCacheSig = sig;
  _lcCacheVal = _buildLearnerContext();
  _lcVersion++;
  return _lcCacheVal;
}
// 画像版本号：每次重算 +1。供 studychat 的 contextSys 记忆化做「失效键」，保证进度变化后自适应画像及时刷新。
export function getLearnerContextVersion() { return _lcVersion; }
function _buildLearnerContext() {
  const a = analyze();
  const ui = (typeof getUIState === 'function') ? (getUIState() || {}) : {};
  const goalMap = { deliver: '现场交付能力', tencent: '腾讯云 FDE 认证', anthropic: 'Anthropic 系面试' };
  const goal = goalMap[ui.goal] || '通用 FDE 能力提升';
  const okList = a.good.map(x => `${x.t.id} ${x.t.name}`);
  const weakList = a.weak.slice(0, 8).map(x => `${x.t.id} ${x.t.name}`);
  const lines = [];
  lines.push('【学习者当前画像 · 用于调整你的提问，不要念出来】');
  lines.push('· 目标侧重：' + goal);
  lines.push('· 已扎实（有笔记/讨论证据）：' + (okList.join('、') || '暂无明显扎实主题'));
  lines.push('· 薄弱待增强（共 ' + a.weak.length + ' 个）：' + (weakList.join('、') || '暂无明显薄弱主题'));
  lines.push('· "会了没沉淀"：' + a.shallowCount + ' 个（已标"已掌握"但没笔记没讨论，需逼出他自己的话）');
  lines.push('【自适应引导原则】');
  lines.push('· 用户没指定主题时，优先围绕薄弱主题追问，把"会了没沉淀"的逼出总结；已扎实的不要重复基础，直接考盲区或做综合串联。');
  lines.push('· 用户说"讲一遍 XX"时，先确认他已知多少，再在其基础上搭，不从头灌。');
  lines.push('· 每次讲完用 1–2 个追问检查，没懂就换讲法 / 类比 / 例子。');
  return lines.join('\n');
}
