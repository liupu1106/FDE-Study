// ====== selftest.js · 苏格拉底式自测（选域→抽题→自评→回写进度；可就题深聊） ======
import { DOMAINS } from './data.js?v=2026091223';
import { progress, save, setUIState, getConsolidate, addConsolidate, removeConsolidate, clearConsolidate } from './store.js?v=2026091223';
import { renderDomains, markStatus } from './render.js?v=2026091223';
import { tts, startSTT } from './voice.js?v=2026091223';
import { mountTestChat } from './studychat.js?v=2026091223';
import { callLLMStream } from './coach.js?v=2026091223';
import { toast } from './ui.js?v=2026091223';
import { $, $$ } from './dom.js?v=2026091223';

let testDomain = null;
let testQueue = [];
let testIdx = 0;

// 渲染自测域按钮（点选即开始）
export function renderTestDomains() {
  const wrap = $('#testDomains');
  wrap.innerHTML = '';
  DOMAINS.forEach(d => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.dataset.domain = d.id;
    b.textContent = `${d.id} ${d.name.slice(0, 5)}…`;
    b.addEventListener('click', () => startTest(d));
    wrap.appendChild(b);
  });
}

function startTest(d, restore) {
  testDomain = d;
  if (restore && Array.isArray(restore.queue) && restore.queue.length) {
    testQueue = restore.queue;
    testIdx = Math.min(restore.idx || 0, testQueue.length - 1);
  } else {
    testQueue = [];
    d.topics.forEach(t => t.q.forEach((q, i) => testQueue.push({ tid: t.id, name: t.name, q })));
    // 待巩固主题优先排到前面（其余仍随机），做到"薄弱点优先回放"
    const cons = getConsolidate();
    const cq = [], oq = [];
    testQueue.forEach(item => (cons.includes(item.tid) ? cq : oq).push(item));
    cq.sort(() => Math.random() - 0.5); oq.sort(() => Math.random() - 0.5);
    testQueue = cq.concat(oq);
    testIdx = 0;
  }
  showTestQ();
  $$('#testDomains .btn').forEach(b => b.style.outline = b.dataset.domain === d.id ? '2px solid var(--brand)' : '');
  setUIState({ selfTest: { domainId: d.id, idx: testIdx, queue: testQueue } });
}

// 恢复上次自测进度（domainId + 抽题顺序 + 第几题）
export function restoreSelfTest(ui) {
  const st = ui && ui.selfTest;
  if (!st || !st.domainId) return;
  const d = DOMAINS.find(x => x.id === st.domainId);
  if (!d) return;
  startTest(d, { idx: st.idx, queue: st.queue });
}

function showTestQ() {
  if (testIdx >= testQueue.length) {
    $('#testQ').textContent = '🎉 本域自测题已轮完。换域或重测可再来一遍。';
    $('#testOpts').style.display = 'none';
    $('#testHint').className = 'test-hint';
    return;
  }
  const it = testQueue[testIdx];
  $('#testQ').innerHTML = `【${it.tid}】${it.q}`;
  $('#testProg').textContent = `进度 ${testIdx + 1}/${testQueue.length} · 当前主题：${it.name}`;
  $('#testOpts').style.display = 'flex';
  $('#testHint').className = 'test-hint';
}

// 绑定自测区交互（在 app 初始化时调用一次）
export function initSelfTest() {
  $('#testOpts').addEventListener('click', e => {
    if (e.target.id === 'testNext') { testIdx++; showTestQ(); if (testDomain) setUIState({ selfTest: { domainId: testDomain.id, idx: testIdx, queue: testQueue } }); return; }
    if (e.target.id === 'testChatBtn') {
      const it = testQueue[testIdx];
      if (it) { mountTestChat(it.tid, it.q, $('#testChat')); toast('已打开「' + it.tid + '」的苏格拉底对话'); }
      return;
    }
    if (!e.target.dataset.r) return;
    const r = e.target.dataset.r;
    const it = testQueue[testIdx];
    markStatus(it.tid, r);
    // 待巩固：完全不会→进队列；已掌握→自动移出队列
    if (r === 'todo') { addConsolidate(it.tid); toast('已加入「待巩固」：' + it.tid); }
    if (r === 'ok' && getConsolidate().includes(it.tid)) { removeConsolidate(it.tid); toast('已移出「待巩固」：' + it.tid); }
    renderConsolidate();
    if (testDomain) setUIState({ selfTest: { domainId: testDomain.id, idx: testIdx, queue: testQueue } });
    const hint = {
      ok: '✅ 好。给客户讲一遍这个点是下一关——能讲清楚才算真会。',
      mid: '🤔 还不太会？点「💬 深聊这道题」和教练过一遍，或回到该主题详情查说明。',
      todo: '❌ 完全不会就对了——这正是该补的，已自动加入「待巩固」，下次自测优先回放它。'
    }[r];
    $('#testHint').textContent = hint;
    $('#testHint').className = 'test-hint show';
  });

  $('#testRead').addEventListener('click', () => {
    const it = testQueue[testIdx];
    if (it) tts(`自测题：${it.q}`);
  });

  let lastVoice = '';
  $('#testMic').addEventListener('click', () => {
    startSTT(
      text => { lastVoice = text; renderVoiceAnswer(text); },
      $('#testMic'), callLLMStream,
      { liveEl: $('#testLive'), onRefine: better => { lastVoice = better; renderVoiceAnswer(better); } }
    );
  });
  function renderVoiceAnswer(text) {
    $('#testHint').textContent = '🎤 你的语音作答：「' + text + '」\n（自评时参考这段话：能流畅讲清=我会了；卡壳=还不太会；开不了口=完全不会）';
    $('#testHint').className = 'test-hint show';
  }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 渲染「待巩固」队列（自测「完全不会」自动收集；可逐个移除 / 一键复习）
export function renderConsolidate() {
  const wrap = $('#consolList'); if (!wrap) return;
  const list = getConsolidate();
  const cnt = $('#consolCount'); if (cnt) cnt.textContent = String(list.length);
  const names = {};
  DOMAINS.forEach(d => d.topics.forEach(t => { names[t.id] = t.name; }));
  const start = $('#consolStart');
  if (!list.length) {
    wrap.innerHTML = '<div class="consol-empty">暂无待巩固项。自测「❌ 完全不会」的题会自动进这里，优先复习。</div>';
    if (start) start.style.display = 'none';
    return;
  }
  wrap.innerHTML = '<ul class="consol-items">' + list.map(tid =>
    '<li><span class="consol-code">' + tid + '</span> ' + esc(names[tid] || tid) +
    ' <button class="btn mini consol-rm" data-tid="' + tid + '">✓ 已会</button></li>'
  ).join('') + '</ul>';
  if (start) start.style.display = '';
  wrap.querySelectorAll('.consol-rm').forEach(b => b.addEventListener('click', () => {
    removeConsolidate(b.dataset.tid); renderConsolidate(); toast('已从待巩固移除 ' + b.dataset.tid);
  }));
}

// 一键巩固复习：只刷「待巩固」里的题（跨域混合）
export function startConsolidateReview() {
  const ids = getConsolidate();
  if (!ids.length) { toast('没有待巩固项'); return; }
  const topics = [];
  DOMAINS.forEach(d => d.topics.forEach(t => { if (ids.includes(t.id)) topics.push(t); }));
  if (!topics.length) { clearConsolidate(); renderConsolidate(); toast('待巩固项已失效，已清空'); return; }
  testDomain = { id: '__consol', name: '待巩固复习', topics };
  testQueue = [];
  topics.forEach(t => t.q.forEach(q => testQueue.push({ tid: t.id, name: t.name, q })));
  testQueue = testQueue.sort(() => Math.random() - 0.5);
  testIdx = 0;
  showTestQ();
  $$('#testDomains .btn').forEach(b => b.style.outline = '');
  setUIState({ selfTest: { domainId: '__consol', idx: testIdx, queue: testQueue } });
  toast('开始巩固复习：共 ' + testQueue.length + ' 题');
}
