// ====== coach.js · 在线教练（直连用户自己的大模型 API，支持流式输出） ======
// 模型配置统一由 config.js 掌管（全局共用），本模块只负责对话与流式调用。
import { DOMAINS, STATUS } from './data.js?v=2026091211';
import { toast } from './ui.js?v=2026091211';
import { startSTT } from './voice.js?v=2026091211';
import { progress, save, appendCoach, getCoachLog, setUIState } from './store.js?v=2026091211';
import { renderStats } from './render.js?v=2026091211';
import { callParams, isReady } from './config.js?v=2026091211';
import { $, $$ } from './dom.js?v=2026091211';

let chatHistory = [];
let coachCtrl = null;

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

// 填充「边聊边记录进度」的主题下拉（与八域课程地图同一份数据）
function populateCpTopic() {
  const sel = $('#cpTopic');
  const ph = document.createElement('option');
  ph.value = ''; ph.textContent = '选择主题…';
  sel.appendChild(ph);
  DOMAINS.forEach(d => {
    const og = document.createElement('optgroup');
    og.label = `${d.id} ${d.name}`;
    d.topics.forEach(t => {
      const o = document.createElement('option');
      o.value = t.id; o.textContent = `${t.id} ${t.name}`;
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
}

function pushMsg(role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'u' ? 'u' : 'a');
  el.innerHTML = `<span class="av">${role === 'u' ? '🧑' : '🤖'}</span>`
    + `<div class="bubble"><div class="who">${role === 'u' ? '我' : 'FDE 教练'}</div><div class="body"></div></div>`;
  const body = el.querySelector('.body');
  body.textContent = text;
  $('#chat').appendChild(el);
  $('#chat').scrollTop = $('#chat').scrollHeight;
  return body;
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
  const msgs = chatHistory.slice();
  msgs.push({ role: 'user', content: text });
  const aBody = pushMsg('a', '');
  coachCtrl = new AbortController();
  $('#coachStop').style.display = '';
  try {
    const acc = await callLLMStream({ ...c, msgs, signal: coachCtrl.signal, onDelta: t => { aBody.textContent = t; } });
    chatHistory = msgs.concat([{ role: 'assistant', content: acc }]);
    appendCoach('a', acc);
  } catch (e) {
    aBody.textContent = errMsg(e);
  } finally {
    $('#coachStop').style.display = 'none';
    coachCtrl = null;
  }
}

function coachStop() { if (coachCtrl) coachCtrl.abort(); }

// 初始化在线教练（app 启动时调用）
export function initCoach() {
  populateCpTopic();                            // 「边聊边记录进度」的主题下拉仍在此处填充
  $('#coachSend').addEventListener('click', coachSend);
  $('#coachStop').addEventListener('click', coachStop);
  $('#coachText').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); coachSend(); }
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
  // 边聊边记录进度：写进与八域地图同一份 progress
  $('#cpSave').addEventListener('click', () => {
    const tid = $('#cpTopic').value;
    const st = $('#cpStatus').value;
    if (!tid) { toast('先选一个主题'); return; }
    progress[tid] = st;
    save();
    renderStats();
    toast(`已记录 ${tid} → ${STATUS[st]}`);
  });
}

// 恢复上次在线教练的可见对话（从 coachLog 重绘，并还原上下文用于续聊）
export function restoreCoachView() {
  const log = getCoachLog();
  if (!log.length) return;
  chatHistory = log.map(e => ({ role: e.role === 'u' ? 'user' : 'assistant', content: e.x }));
  const box = $('#chat');
  if (!box) return;
  box.innerHTML = '';
  log.forEach(m => pushMsg(m.role, m.x));
}
