// ====== studychat.js · 自学模式每个主题/自测题的苏格拉底对话（复用 coach 的流式调用） ======
// 对话直连用户自己在「在线教练」里配置的模型（Key/Base/Model 共用），写进 learnings[tid].logs，
// 并可一键存为学习笔记——这些都会进入「导出学习总结」的今日收获与历史节选。
import { DOMAINS, COACH_SYS } from './data.js?v=2026091340';
import { callLLMStream, errMsg } from './coach.js?v=2026091340';
import { callParams, isReady } from './config.js?v=2026091340';
import { getLearning, appendLog, setNote } from './store.js?v=2026091340';
import { startSTT } from './voice.js?v=2026091340';
import { toast } from './ui.js?v=2026091340';
import { scheduleSynthesis } from './assess.js?v=2026091340';
import { learnerContext } from './insight.js?v=2026091340';
import { $, $$ } from './dom.js?v=2026091340';

const hist = {};   // tid -> [{role, content}] 当前会话转录（内存）
const ctrls = {};  // tid -> AbortController

// 读全局模型配置（自学模式 / 自测深聊 / 在线教练 三种场景共用同一份，由 config.js 掌管）
function cfg() { return callParams(); }
function topicMeta(tid) {
  for (const d of DOMAINS) { const t = d.topics.find(x => x.id === tid); if (t) return { d, t }; }
  return null;
}
// 把主题上下文注入苏格拉底系统提示
// F2 优化：contextSys 是「静态内容（COACH_SYS + 主题 goal/自测题）+ 已缓存画像」拼成，同样输入必得同样输出，
// 故按 tid+question+画像版本 记忆化，避免每轮对话重拼大段 COACH_SYS（省 CPU；token 量不变）。
// 画像变化（getLearnerContextVersion 自增）即失效重建，保证进度变化后自适应提问仍及时刷新。
const _ctxCache = new Map();
function contextSys(tid, question) {
  const key = tid + '::' + (question || '') + '::' + getLearnerContextVersion();
  const hit = _ctxCache.get(key);
  if (hit) return hit;
  const m = topicMeta(tid);
  if (!m) { const s0 = COACH_SYS + '\n\n' + learnerContext(); _ctxCache.set(key, s0); return s0; }
  const { d, t } = m;
  let s = COACH_SYS + '\n\n现在请围绕【' + tid + ' ' + t.name + '】用苏格拉底式引导学习者。';
  s += '\n该主题学习目标：' + t.goal;
  s += '\n该主题自测题：' + t.q.join(' / ');
  if (question) s += '\n当前正在讨论的自测题：' + question;
  s += '\n要求：先问学习者已知什么，再追问引导他自己讲出来；不直接给标准答案；讲偏了先点出差异再用类比纠正；涉及技术/安全/合规/生产建议时提醒需查证官方最新文档。';
  s += '\n\n' + learnerContext();   // 自适应：按学习者整体进度/薄弱区调整本主题的提问深度
  _ctxCache.set(key, s);
  return s;
}

// 主题详情里的对话（幂等构建，toggle 显隐）
export function mountTopicChat(tid, mountEl) {
  if (mountEl.dataset.built !== '1') { buildChat(tid, null, mountEl); mountEl.dataset.built = '1'; }
  mountEl.style.display = 'block';
}
export function toggleTopicChat(tid, mountEl) {
  if (mountEl.dataset.built !== '1') { buildChat(tid, null, mountEl); mountEl.dataset.built = '1'; mountEl.style.display = 'block'; }
  else mountEl.style.display = mountEl.style.display === 'none' ? 'block' : 'none';
}
// 自测区针对某道题的对话（按 tid+question 区分，避免重复构建）
export function mountTestChat(tid, question, mountEl) {
  const key = tid + '::' + (question || '');
  if (mountEl.dataset.built === key) { mountEl.style.display = 'block'; return; }
  mountEl.dataset.built = key;
  buildChat(tid, question, mountEl);
  mountEl.style.display = 'block';
}

function buildChat(tid, question, mountEl) {
  mountEl.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'tchat-head';
  head.innerHTML = '<span>💬 苏格拉底对话 · ' + tid + (question ? '</span><span class="tchat-meta">针对该题</span>' : '</span><span class="tchat-meta">直连你的模型（全局配置）</span>');

  const box = document.createElement('div'); box.className = 'tchat-box';
  const live = document.createElement('div'); live.className = 'tchat-live';  // 语音实时中间字预览
  const input = document.createElement('textarea'); input.className = 'tchat-input'; input.placeholder = '就这个主题提问，或说「帮我过一遍这个知识点」…';
  const bar = document.createElement('div'); bar.className = 'tchat-bar';
  const mic = document.createElement('button'); mic.className = 'mic'; mic.title = '语音输入（点我说话）'; mic.setAttribute('aria-label', '语音输入');
  mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>';
  const send = document.createElement('button'); send.className = 'btn primary'; send.textContent = '发送';
  const stop = document.createElement('button'); stop.className = 'btn'; stop.textContent = '停止'; stop.style.display = 'none';
  const sum = document.createElement('button'); sum.className = 'btn mini'; sum.textContent = '✨ 用AI总结';
  const noteBtn = document.createElement('button'); noteBtn.className = 'btn mini'; noteBtn.textContent = '📝 存笔记';
  bar.append(mic, send, stop, sum, noteBtn);

  const noteWrap = document.createElement('div'); noteWrap.className = 'tnote'; noteWrap.style.display = 'none';
  const noteTa = document.createElement('textarea'); noteTa.className = 'tnote-input'; noteTa.placeholder = '写下你今天对这个主题学到的最关键的一点（会进学习总结与下次起点）…';
  const noteSave = document.createElement('button'); noteSave.className = 'btn primary'; noteSave.textContent = '保存笔记';
  noteWrap.append(noteTa, noteSave);

  mountEl.append(head, live, box, input, bar, noteWrap);

  // 载入已有对话（logs 即历史转录）
  const L = getLearning(tid);
  if (!hist[tid]) hist[tid] = (L.logs || []).map(l => ({ role: l.role, content: l.x }));
  (hist[tid] || []).forEach(m => addBubble(box, m.role, m.content));

  function doSend() {
    const text = input.value.trim(); input.value = '';
    if (!text) return;
    const c = cfg();
    if (!isReady()) { toast('请先点右上角「⚙️ 模型设置」填好 Key / Base / Model'); return; }
    const WINDOW = 12;                                  // A1：只发最近 N 条，避免历史无限膨胀、每轮重复烧 token（评估/总结也读这份窗口，C1/D1 一并生效）
    const windowed = hist[tid].slice(-WINDOW);
    const msgs = windowed.concat([{ role: 'user', content: text }]);
    addBubble(box, 'u', text);
    const aBody = addBubble(box, 'a', '');
    ctrls[tid] = new AbortController(); stop.style.display = '';
    callLLMStream({ ...c, sys: contextSys(tid, question), msgs, maxTokens: 1000, signal: ctrls[tid].signal, onDelta: t => { aBody.textContent = t; } })
      .then(r => {
        hist[tid] = windowed.concat([{ role: 'user', content: text }, { role: 'assistant', content: r }]);
        appendLog(tid, 'u', text);
        appendLog(tid, 'a', r);
        // 自动评估：合并到「单次合成」——防抖后由 scheduleSynthesis 一次 LLM 同时更新雷达 + 教练点评
        const transcript = hist[tid].map(m => (m.role === 'u' ? '我' : '教练') + ': ' + m.content).join('\n');
        scheduleSynthesis({ tid, isCoach: false, transcript });
      })
      .catch(e => { aBody.textContent = errMsg(e); })
      .finally(() => { stop.style.display = 'none'; ctrls[tid] = null; });
  }
  send.addEventListener('click', doSend);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); } });
  stop.addEventListener('click', () => { if (ctrls[tid]) ctrls[tid].abort(); });
  let lastVoice = '';
  mic.addEventListener('click', () => startSTT(
    t => { const base = input.value ? input.value + ' ' : ''; input.value = base + t; lastVoice = t; input.focus(); },
    mic, callLLMStream,
    { liveEl: live, onRefine: better => {
        if (lastVoice && input.value.endsWith(lastVoice)) input.value = input.value.slice(0, input.value.length - lastVoice.length) + better;
        else input.value = (input.value ? input.value + ' ' : '') + better;
        lastVoice = better; input.focus();
    } }
  ));
  sum.addEventListener('click', () => {
    const c = cfg();
    if (!isReady()) { toast('请先点右上角「⚙️ 模型设置」填好 Key / Base / Model'); return; }
    const transcript = (hist[tid] || []).map(m => (m.role === 'u' ? '我' : '教练') + ': ' + m.content).join('\n');
    if (!transcript) { toast('还没有对话可总结'); return; }
    const sys = COACH_SYS + '\n请把下面这段 FDE 学习对话提炼成 3–5 句中文总结：学习者今天在这个主题上弄懂了什么、还有哪个点模糊。只输出总结本身。';
    const aBody = addBubble(box, 'a', '');
    let acc = '';
    callLLMStream({ ...c, sys, msgs: [{ role: 'user', content: transcript }], maxTokens: 300, onDelta: t => { aBody.textContent = t; } })
      .then(r => { noteTa.value = r.trim(); noteWrap.style.display = 'block'; toast('已生成总结，可修改后存为笔记'); })
      .catch(e => { aBody.textContent = errMsg(e); });
  });
  noteBtn.addEventListener('click', () => {
    noteWrap.style.display = noteWrap.style.display === 'none' ? 'block' : 'none';
    const Ln = getLearning(tid); if (Ln.note) noteTa.value = Ln.note;
  });
  noteSave.addEventListener('click', () => { setNote(tid, noteTa.value.trim()); toast('已保存笔记 · ' + tid); });
}

function addBubble(box, role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'u' ? 'u' : 'a');
  el.innerHTML = `<span class="av">${role === 'u' ? '🧑' : '🤖'}</span>`
    + `<div class="bubble"><div class="who">${role === 'u' ? '我' : '教练'}</div><div class="body"></div></div>`;
  const body = el.querySelector('.body');
  body.textContent = text;
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  return body;
}
