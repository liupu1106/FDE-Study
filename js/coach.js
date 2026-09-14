// ====== coach.js · 在线教练（直连用户自己的大模型 API，支持流式输出） ======
// 模型配置统一由 config.js 掌管（全局共用），本模块只负责对话与流式调用。
import { toast, showExportModal } from './ui.js?v=2026091414';
import { startSTT } from './voice.js?v=2026091414';
import { appendCoach, getCoachLog, setUIState, exportCoachHTML, exportCoachMD, setCoachSummary } from './store.js?v=2026091414';
import { callParams, isReady } from './config.js?v=2026091414';
import { COACH_SYS } from './data.js?v=2026091414';
import { scheduleSynthesis } from './assess.js?v=2026091414';
import { analyze, learnerContext } from './insight.js?v=2026091414';
import { $, $$ } from './dom.js?v=2026091414';

let chatHistory = [];
let coachCtrl = null;
let coachShown = 0;                       // 已渲染的教练消息条数（分页懒加载：从末尾算）
const COACH_PAGE = 30;                    // 每次渲染/翻页的条数

/* ---------- 可复用：流式调用任意兼容端点（OpenAI / Anthropic） ---------- */
// 调用方负责传入配置与消息；onDelta(累计文本) 实时回调；出错抛异常。
export async function callLLMStream({ style, ver, key, base, model, sys, msgs, signal, onDelta, maxTokens, temperature }) {
  let url, headers, body;
  if (style === 'anthropic') {
    url = base + '/messages';
    headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': ver || '2023-06-01' };
    body = { model, max_tokens: (typeof maxTokens === 'number' ? maxTokens : 2048), system: sys, messages: msgs.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })), stream: true };
  } else {
    url = base + '/chat/completions';
    headers = { 'content-type': 'application/json', 'authorization': 'Bearer ' + key };
    const b = { model, messages: [{ role: 'system', content: sys }, ...msgs], stream: true };
    if (typeof temperature === 'number') b.temperature = temperature; else b.temperature = 0.7;
    if (typeof maxTokens === 'number') b.max_tokens = maxTokens;
    body = b;
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error('HTTP ' + res.status + ' ' + t.slice(0, 200)); }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', acc = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const s = line.trim();
      if (!s) continue;
      if (style === 'anthropic') {
        if (!s.startsWith('data:')) continue;
        const j = JSON.parse(s.slice(5).trim());
        if (j.type === 'content_block_delta' && j.delta && j.delta.text) { acc += j.delta.text; if (onDelta) onDelta(acc); }
      } else {
        if (!s.startsWith('data:')) continue;
        const d = s.slice(5).trim();
        if (d === '[DONE]' || !d) continue;
        let j;
        try { j = JSON.parse(d); } catch (_) { continue; } // 跳过非法帧，不中断整条流
        const ch = Array.isArray(j.choices) ? j.choices[0] : null;
        const c = ch ? (ch.delta ? ch.delta.content : (ch.message ? ch.message.content : null)) : null;
        if (c) { acc += c; if (onDelta) onDelta(acc); }
      }
    }
  }
  return acc;
}

// 统一友好报错（含 CORS 提示）
export function errMsg(e) {
  let m = '⚠️ 调用失败：' + e.message;
  if (/CORS|Failed to fetch|NetworkError|load failed/i.test(e.message)) m += '\n多半是浏览器跨域被拦。点开本页底部「本地代理」方案，把 Base URL 改为 http://localhost:8787。';
  return m;
}

function buildMsgEl(role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'u' ? 'u' : 'a');
  el.innerHTML = `<span class="av">${role === 'u' ? '🧑' : '🤖'}</span>`
    + `<div class="bubble"><div class="who">${role === 'u' ? '我' : 'FDE 教练'}</div><div class="body"></div></div>`;
  el.querySelector('.body').textContent = text;
  return el;
}
function pushMsg(role, text) {
  const box = $('#chat');
  const el = buildMsgEl(role, text);
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
  return el.querySelector('.body');
}

async function coachSend() {
  const c = callParams();                       // 全局配置（与自学模式 / 自测深聊共用）
  const text = $('#coachText').value.trim();
  if (!isReady()) { toast('请先点右上角「⚙️ 模型设置」填好 Key / Base / Model'); return; }
  if (!text) return;
  pushMsg('u', text);
  appendCoach('u', text);
  setUIState({ coachOpen: true });
  $('#coachText').value = '';
  const WINDOW = 12;                                  // A1：只发最近 N 条，避免历史无限膨胀、每轮重复烧 token
  const windowed = chatHistory.slice(-WINDOW);
  const msgs = windowed.concat([{ role: 'user', content: text }]);
  // 自适应：把学习者当前画像（进度 / 目标 / 薄弱区）注入系统提示，让教练据此调整提问
  // 画像构建失败绝不阻断对话：降级用基础系统提示继续（曾因 insight.js 的 _lcVersion 未声明抛 ReferenceError，且本处在 try 外，导致教练全程无回复）
  let sys = (c.sys || '').trim();
  try { sys += '\n\n' + learnerContext(); } catch (e) { console.warn('[coach] learnerContext 失败，降级用基础系统提示', e); }
  const aBody = pushMsg('a', '');
  coachCtrl = new AbortController();
  $('#coachStop').style.display = '';
  try {
    let prevLen = 0;  // 流式增量只追加新片段，避免每次全量覆盖导致 O(n²) 重排
    const acc = await callLLMStream({ ...c, sys, msgs, maxTokens: 1500, signal: coachCtrl.signal, onDelta: t => { aBody.textContent += (t.length > prevLen) ? t.slice(prevLen) : ''; prevLen = t.length; } });
    chatHistory = windowed.concat([{ role: 'user', content: text }, { role: 'assistant', content: acc }]);
    appendCoach('a', acc);
    // 自动评估：合并到「单次合成」——防抖后由 scheduleSynthesis 一次 LLM 同时更新雷达 + 教练点评
    scheduleSynthesis({ isCoach: true, transcript: text + '\n' + acc });
  } catch (e) {
    aBody.textContent = errMsg(e);
  } finally {
    $('#coachStop').style.display = 'none';
    coachCtrl = null;
  }
}

// 生成教练对话总结（AI）：基于完整教练对话 + 当前薄弱区，流式输出并持久化，供「导出学习总结」引用
async function coachSummarize() {
  if (!isReady()) { toast('请先点右上角「⚙️ 模型设置」填好 Key / Base / Model'); return; }
  const log = getCoachLog();
  if (!log.length) { toast('还没有教练对话可总结'); return; }
  const transcript = log.slice(-20).map(m => (m.role === 'u' ? '我' : '教练') + '：' + m.x).join('\n');   // D1：只取最近 20 条，长对话省 token
  const a = analyze();
  const weakList = a.weak.map(x => `${x.t.id} ${x.t.name}`);
  const box = $('#coachSummaryBox');
  const textEl = $('#coachSummaryText');
  if (box) box.style.display = 'block';
  const pend = $('#coachSumPending'); if (pend) pend.style.display = 'inline';
  const sys = COACH_SYS + `
请把下面这段「在线教练对话记录」整理成一份中文学习梳理，控制在 220 字内，结构如下（用标题，不要列太多条）：
## 本次覆盖的主题
（列出对话中实际涉及的 FDE 主题 id+名称；若都是泛聊则写"综合问答"）
## 学懂了
（学习者已讲清、能用的点）
## 还模糊 / 待补
（仍有混淆、答非所问、或"会了没沉淀"的点；结合其当前进度里薄弱主题：${weakList.join('、') || '无'}）
## 下一步建议
（1–2 条最该做的动作）
只输出梳理本身，不寒暄。`;
  const c = callParams();
  const old = textEl ? textEl.innerHTML : '';
  if (textEl) textEl.textContent = '生成中…';
  try {
    const acc = await callLLMStream({
      ...c, sys,
      msgs: [{ role: 'user', content: transcript }],
      maxTokens: 300,
      onDelta: t => { if (textEl) textEl.textContent = t; }
    });
    setCoachSummary(acc.trim());
    toast('已生成教练对话总结（导学习总结时会带上）');
  } catch (e) {
    if (textEl) textEl.textContent = old || '';
    toast(errMsg(e));
  } finally {
    if (pend) pend.style.display = 'none';
  }
}

function coachStop() { if (coachCtrl) coachCtrl.abort(); }

// 初始化在线教练（app 启动时调用）
export function initCoach() {
  $('#coachSend').addEventListener('click', coachSend);
  $('#coachStop').addEventListener('click', coachStop);
  $('#coachText').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); coachSend(); }
  });
  // 教练面板：AI 总结 + 仅教练对话导出
  $('#coachSummarizeBtn')?.addEventListener('click', () => coachSummarize());
  $('#coachExportHtmlBtn')?.addEventListener('click', () => {
    const { name, text } = exportCoachHTML();
    toast('已生成教练对话（带样式）' + name);
    showExportModal(name, text, 'text/html');
  });
  $('#coachExportMdBtn')?.addEventListener('click', () => {
    const { name, text } = exportCoachMD();
    toast('已生成教练对话（纯文本）' + name);
    showExportModal(name, text, 'text/markdown');
  });
  let lastVoice = '';
  $('#coachMic').addEventListener('click', () => {
    startSTT(
      t => { const ta = $('#coachText'); const base = ta.value ? ta.value + ' ' : ''; ta.value = base + t; lastVoice = t; ta.focus(); },
      $('#coachMic'), callLLMStream,
      { liveEl: $('#coachLive'), onRefine: better => {
          const ta = $('#coachText');
          if (lastVoice && ta.value.endsWith(lastVoice)) ta.value = ta.value.slice(0, ta.value.length - lastVoice.length) + better;
          else ta.value = (ta.value ? ta.value + ' ' : '') + better;
          lastVoice = better; ta.focus();
      } }
    );
  });
  // 注意：教练进度不再用手动表单填写——每轮对话后由 scheduleSynthesis 自动评估并实时更新八域雷达。
  // 移动端：把顶部「自动进度 / Key 警告」两块默认折叠，对话区直接顶到最上，省得滚
  if (window.matchMedia('(max-width: 820px)').matches) {
    $$('.coach-collapsible').forEach(d => { d.open = false; });
  }
}

// 加载更早的消息（分页懒加载：在顶部「加载更早」按钮之后插入较早的一批，保持滚动位置）
function loadEarlierCoach() {
  const box = $('#chat');
  const log = getCoachLog();
  const prev = coachShown;
  coachShown = Math.min(coachShown + COACH_PAGE, log.length);
  const slice = log.slice(-coachShown).slice(0, coachShown - prev);
  const btn = box.querySelector('.coach-load-earlier');
  const oldH = box.scrollHeight;
  slice.forEach(m => {
    const el = buildMsgEl(m.role, m.x);
    if (btn) box.insertBefore(el, btn.nextSibling);
    else box.insertBefore(el, box.firstChild);
  });
  if (coachShown >= log.length && btn) btn.remove();
  else if (btn) btn.textContent = '↑ 加载更早的消息（还有 ' + (log.length - coachShown) + ' 条）';
  box.scrollTop += (box.scrollHeight - oldH);   // 顶部插入后保持视口不跳
}

// 恢复上次在线教练的可见对话（分页：先只渲染最近 30 条，上下文 chatHistory 仍按全量重建用于续聊）
export function restoreCoachView() {
  const box = $('#chat');
  if (!box) return;
  box.innerHTML = '';
  const log = getCoachLog();
  if (!log.length) return;
  chatHistory = log.map(e => ({ role: e.role === 'u' ? 'user' : 'assistant', content: e.x }));
  coachShown = Math.min(COACH_PAGE, log.length);
  log.slice(-coachShown).forEach(m => box.appendChild(buildMsgEl(m.role, m.x)));
  box.scrollTop = box.scrollHeight;
  if (log.length > coachShown) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'coach-load-earlier';
    btn.textContent = '↑ 加载更早的消息（还有 ' + (log.length - coachShown) + ' 条）';
    btn.addEventListener('click', loadEarlierCoach);
    box.insertBefore(btn, box.firstChild);
  }
}
