// ====== selftest.js · 苏格拉底式自测（选域→抽题→自评→回写进度；可就题深聊） ======
import { DOMAINS } from './data.js?v=2026091381';
import { progress, save, setUIState, getConsolidate, getConsolidateItems, addConsolidate, removeConsolidate, clearConsolidate, setConsolidateReviewed } from './store.js?v=2026091381';
import { renderDomains, markStatus } from './render.js?v=2026091381';
import { tts, startSTT } from './voice.js?v=2026091381';
import { mountTestChat } from './studychat.js?v=2026091381';
import { callLLMStream, errMsg } from './coach.js?v=2026091381';
import { toast } from './ui.js?v=2026091381';
import { $, $$ } from './dom.js?v=2026091381';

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
    // 待巩固：完全不会→进队列；已掌握/在学→按 SRS 更新复习间隔
    if (r === 'todo') { addConsolidate(it.tid); toast('已加入「待巩固」：' + it.tid); }
    if (r === 'ok') setConsolidateReviewed(it.tid, true);    // SRS：已掌握→延长下次复习间隔（连续 3 次掌握自动移出）
    if (r === 'mid') setConsolidateReviewed(it.tid, false);  // 在学→保持/立即到期，尽快回看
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

  // F1/N1：AI 动态出题——复用已接好的流式调用，按当前域生成开放式自测题并插到队首
  $('#aiQuizBtn')?.addEventListener('click', () => {
    if (!isReady()) { toast('请先点右上角「⚙️ 模型设置」填好 Key'); return; }
    const d = testDomain;
    if (!d || d.id === '__consol') { toast('先选一个能力域，再让 AI 出题'); return; }
    const c = callParams();
    const topics = d.topics.map(t => `${t.id} ${t.name}`).join('；');
    const sys = '你是 FDE 考官。基于下列主题，出 2–3 道考察"能否讲清楚"的开放式自测题（要能引发讲解，不要选择题）。只输出一个 JSON 数组，例如 ["题1","题2"]，不要其他内容。';
    const qEl = $('#testQ'); const old = qEl ? qEl.textContent : '';
    if (qEl) qEl.textContent = '🤖 出题中…';
    callLLMStream({ ...c, sys, msgs: [{ role: 'user', content: '主题：' + topics }], maxTokens: 220, temperature: 0.8, onDelta: t => { if (qEl) qEl.textContent = '🤖 ' + t; } })
      .then(r => {
        const m = r.match(/\[[\s\S]*?\]/); const arr = m ? JSON.parse(m[0]) : null;
        if (!Array.isArray(arr) || !arr.length) { if (qEl) qEl.textContent = old; toast('出题失败，稍后重试'); return; }
        const added = arr.slice(0, 3).map((q, i) => ({ tid: d.topics[i % d.topics.length].id, name: d.name, q: String(q), ai: true }));
        testQueue = added.concat(testQueue);
        testIdx = 0; showTestQ();
        toast('🤖 已出 ' + added.length + ' 题，插到队首');
      })
      .catch(e => { if (qEl) qEl.textContent = old; toast(errMsg(e)); });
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

// 一键巩固复习：只刷「待巩固」里的题（跨域混合）；到期项（due<=now）优先排前
export function startConsolidateReview() {
  const ids = getConsolidate();
  if (!ids.length) { toast('没有待巩固项'); return; }
  const topics = [];
  DOMAINS.forEach(d => d.topics.forEach(t => { if (ids.includes(t.id)) topics.push(t); }));
  if (!topics.length) { clearConsolidate(); renderConsolidate(); toast('待巩固项已失效，已清空'); return; }
  const dueMap = {}; getConsolidateItems().forEach(x => { dueMap[x.tid] = x.due || 0; });
  topics.sort((a, b) => (dueMap[a.id] || 0) - (dueMap[b.id] || 0));   // 到期早的排前
  testDomain = { id: '__consol', name: '待巩固复习', topics };
  testQueue = [];
  topics.forEach(t => t.q.forEach(q => testQueue.push({ tid: t.id, name: t.name, q })));
  testQueue = testQueue.sort(() => Math.random() - 0.5);
  testIdx = 0;
  showTestQ();
  $$('#testDomains .btn').forEach(b => b.style.outline = '');
  setUIState({ selfTest: { domainId: '__consol', idx: testIdx, queue: testQueue } });
  toast('开始巩固复习：共 ' + testQueue.length + ' 题（到期优先）');
}
