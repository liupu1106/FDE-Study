// ====== render.js · 八域课程地图 / 进度环 / 雷达图 / 过滤高亮 ======
import { DOMAINS, REFS, STATUS, STAT_CLASS, GOAL_HILITE } from './data.js?v=2026091386';
import { progress, save, getUIState, setUIState } from './store.js?v=2026091386';
import { tts } from './voice.js?v=2026091386';
import { toast } from './ui.js?v=2026091386';
import { toggleTopicChat, mountTopicChat } from './studychat.js?v=2026091386';
import { $, $$ } from './dom.js?v=2026091386';

/* ---------- 过滤 / 搜索状态 ---------- */
let curFilter = 'all';
let curSearch = '';
export function setFilter(f) { curFilter = f; }
export function setSearch(s) { curSearch = s; }

/* ---------- 持久化「展开到哪」与「哪些对话开着」 ---------- */
function persistOpen() {
  const openDomains = $$('.domain.open').map(e => e.dataset.domain);
  const openTopics = $$('.topic.open').map(e => e.dataset.tid);
  const openTopicChats = $$('.topic .tchat')
    .filter(c => c.style.display !== 'none' && c.dataset.built === '1')
    .map(c => c.closest('.topic').dataset.tid);
  setUIState({ openDomains, openTopics, openTopicChats });
}
// 恢复上次展开/打开的对话（在 renderDomains 之后调用）
export function restoreOpenState(ui) {
  if (!ui) return;
  (ui.openDomains || []).forEach(id => {
    const el = document.querySelector('.domain[data-domain="' + id + '"]');
    if (el) el.classList.add('open');
  });
  (ui.openTopics || []).forEach(tid => {
    const el = document.querySelector('.topic[data-tid="' + tid + '"]');
    if (el) el.classList.add('open');
  });
  applyFilters();
  applyHilite();
  (ui.openTopicChats || []).forEach(tid => {
    const el = document.querySelector('.topic[data-tid="' + tid + '"] .tchat');
    if (el) { el.closest('.topic').classList.add('open'); toggleTopicChat(tid, el); }
  });
}

export function applyFilters() {
  $$('.domain').forEach(el => {
    const d = DOMAINS.find(x => x.id === el.dataset.domain);
    let any = false;
    $$('.topic', el).forEach(tEl => {
      const t = d.topics.find(x => x.id === tEl.dataset.tid);
      const st = progress[t.id] || 'todo';
      const matchF = curFilter === 'all' || st === curFilter;
      const matchS = !curSearch || (t.name + t.id + t.goal + (REFS[t.id] || '')).toLowerCase().includes(curSearch);
      const show = matchF && matchS;
      tEl.style.display = show ? '' : 'none';
      if (show) any = true;
    });
    el.style.display = any ? '' : 'none';
  });
}

/* ---------- 目标高亮 ---------- */
export function applyHilite() {
  const g = $('#goalSeg .on')?.dataset.goal;
  const hs = GOAL_HILITE[g] || [];
  $$('.domain').forEach(el => el.classList.toggle('hot', hs.includes(el.dataset.domain)));
}

/* ---------- 八域卡片渲染 ---------- */
export function renderDomains() {
  const openD = new Set($$('.domain.open').map(e => e.dataset.domain));
  const openT = new Set($$('.topic.open').map(e => e.dataset.tid));
  const wrap = $('#domains');
  wrap.innerHTML = '';
  DOMAINS.forEach(d => {
    const total = d.topics.length;
    const ok = d.topics.filter(t => progress[t.id] === 'ok').length;
    const mid = d.topics.filter(t => progress[t.id] === 'mid').length;
    const pct = Math.round((ok / total) * 100);
    const el = document.createElement('div');
    el.className = 'card domain';
    el.dataset.domain = d.id;
    el.innerHTML = `
      <div class="dhead">
        <div class="top">
          <span class="dcode">${d.id}</span>
          <span class="dname">${d.name}</span>
          <span class="dweight">${d.weight}%</span>
        </div>
        <div class="dmeta">${d.core ? '⭐ 核心模块 · ' : ''}${d.must ? '🔒 必考 · ' : ''}${total} 个主题</div>
        <div class="dbar"><i style="width:${pct}%"></i></div>
        <div class="dbarlabel">已掌握 ${ok}/${total} · 在学 ${mid}</div>
        <div class="src">📚 来源：${d.src}</div>
      </div>
      <div class="topics"></div>`;
    const tWrap = $('.topics', el);
    d.topics.forEach(t => {
      const st = progress[t.id] || 'todo';
      const tEl = document.createElement('div');
      tEl.className = 'topic';
      tEl.dataset.tid = t.id;
      if (openT.has(t.id)) tEl.classList.add('open');
      const refText = REFS[t.id] || '（暂无参考说明）';
      tEl.innerHTML = `
        <div class="trow">
          <span class="tid">${t.id}</span>
          <span class="tname">${t.name}</span>
          <span class="tstat ${STAT_CLASS[st]}">${STATUS[st]}</span>
          <span class="tcaret">▾</span>
        </div>
        <div class="tdetail">
          <div class="voicebar">
            <button class="btn mini" data-tts>🔊 朗读</button>
            <button class="btn mini" data-ref>📖 查说明</button>
          </div>
          <div class="refbody" style="display:none">${refText}
            <div class="refwarn">⚠️ 参考概述，深度与最新以官方文档为准（见各域来源）。</div>
          </div>
          <h4>🎯 学习目标</h4><p>${t.goal}</p>
          <h4>🧠 苏格拉底自测（自己答，别急着看答案）</h4>
          ${t.q.map((q, i) => `<div class="q"><b>问 ${i + 1}：</b>${q}</div>`).join('')}
          <h4>📚 来源</h4><p style="font-size:12px;color:var(--muted)">${d.src}</p>
          <div class="tbtns">
            <span class="tbtns-label">手动确认（一般不用点·对话会自动评估）：</span>
            <button class="btn" data-set="todo">未开始</button>
            <button class="btn" data-set="mid">在学中</button>
            <button class="btn primary" data-set="ok">已掌握</button>
          </div>
          <div class="voicebar" style="margin-top:8px">
            <button class="btn mini" data-chat>💬 AI 对话</button>
            <button class="btn mini" data-note>📝 笔记</button>
          </div>
          <div class="tchat" data-tchat style="display:none"></div>
        </div>`;
      $('.trow', tEl).addEventListener('click', () => { tEl.classList.toggle('open'); persistOpen(); });
      $('[data-ref]', tEl).addEventListener('click', e => {
        e.stopPropagation();
        const rb = $('.refbody', tEl);
        rb.style.display = rb.style.display === 'none' ? 'block' : 'none';
      });
      $('[data-tts]', tEl).addEventListener('click', e => {
        e.stopPropagation();
        tts(`${t.name}。学习目标：${t.goal}。自测题：${t.q.join(' ')}`);
      });
      $('[data-chat]', tEl).addEventListener('click', e => {
        e.stopPropagation();
        toggleTopicChat(t.id, $('.tchat', tEl));
        persistOpen();
      });
      $('[data-note]', tEl).addEventListener('click', e => {
        e.stopPropagation();
        const el = $('.tchat', tEl);
        mountTopicChat(t.id, el);                       // 构建并展开对话面板
        const nw = $('.tnote', el); if (nw) nw.style.display = 'block';  // 同时展开笔记区
      });
      $$('.tbtns .btn', tEl).forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        markStatus(t.id, b.dataset.set);
        toast(`已标记 ${t.id} → ${STATUS[b.dataset.set]}`);
      }));
      tWrap.appendChild(tEl);
    });
    $('.dhead', el).addEventListener('click', () => { el.classList.toggle('open'); persistOpen(); });
    wrap.appendChild(el);
    if (openD.has(d.id)) el.classList.add('open');
  });
  applyFilters();
  applyHilite();
}

/* ---------- 顶部统计 + 进度环 ---------- */
export function renderStats() {
  const all = DOMAINS.flatMap(d => d.topics);
  const total = all.length;
  const ok = all.filter(t => progress[t.id] === 'ok').length;
  const mid = all.filter(t => progress[t.id] === 'mid').length;
  const todo = total - ok - mid;
  const pct = Math.round((ok / total) * 100);
  $('#ringPct').textContent = pct + '%';
  const C = 2 * Math.PI * 56;
  $('#ringFg').setAttribute('stroke-dashoffset', C * (1 - pct / 100));
  $('#statBig').textContent = `${ok} / ${total} 主题已掌握`;
  $('#statSub').textContent = `在学中 ${mid} · 未开始 ${todo}`;
  renderRadar();
}

/* ---------- 八域能力雷达图（SVG） ---------- */
export function renderRadar() {
  const svg = $('#radar');
  const cx = 150, cy = 120, R = 92;
  const n = DOMAINS.length;
  let html = '';
  [0.25, 0.5, 0.75, 1].forEach(f => {
    let pts = '';
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      pts += `${cx + R * f * Math.cos(a)},${cy + R * f * Math.sin(a)} `;
    }
    html += `<polygon points="${pts.trim()}" fill="none" stroke="var(--line)" stroke-width="1"/>`;
  });
  DOMAINS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
    html += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--line)" stroke-width="1"/>`;
    const lx = cx + (R + 18) * Math.cos(a), ly = cy + (R + 18) * Math.sin(a);
    const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
    html += `<text x="${lx}" y="${ly + 3}" font-size="10.5" fill="var(--muted)" text-anchor="${anchor}">${d.id} ${d.weight}%</text>`;
  });
  let dps = '';
  DOMAINS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const tot = d.topics.length;
    const v = tot ? (d.topics.filter(t => progress[t.id] === 'ok').length / tot) : 0;
    dps += `${cx + R * v * Math.cos(a)},${cy + R * v * Math.sin(a)} `;
  });
  // 用 fill-opacity 而非 color-mix()：后者需 Safari 16.2+/Chrome 111+，老版本会整块不显示
  html += `<polygon points="${dps.trim()}" fill="var(--radar)" fill-opacity=".28" stroke="var(--radar)" stroke-width="2"/>`;
  DOMAINS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const tot = d.topics.length;
    const v = tot ? (d.topics.filter(t => progress[t.id] === 'ok').length / tot) : 0;
    html += `<circle cx="${cx + R * v * Math.cos(a)}" cy="${cy + R * v * Math.sin(a)}" r="3" fill="var(--radar)"/>`;
  });
  svg.innerHTML = html;
  $('#radarLegend').innerHTML = DOMAINS.map(d => `<span><i style="background:var(--radar)"></i>${d.id}·${d.name.slice(0, 4)}</span>`).join('');
}

/* ---------- 就地更新某主题状态（不整页重渲，避免清掉已展开的对话面板） ---------- */
export function markStatus(tid, st) {
  progress[tid] = st;
  save();
  const tEl = document.querySelector('.topic[data-tid="' + tid + '"]');
  if (tEl) {
    const b = $('.tstat', tEl);
    if (b) { b.textContent = STATUS[st]; b.className = 'tstat ' + STAT_CLASS[st]; }
  }
  const dEl = tEl && tEl.closest('.domain');
  if (dEl) {
    const d = DOMAINS.find(x => x.id === dEl.dataset.domain);
    const total = d.topics.length;
    const ok = d.topics.filter(t => progress[t.id] === 'ok').length;
    const mid = d.topics.filter(t => progress[t.id] === 'mid').length;
    const pct = Math.round(ok / total * 100);
    const bar = $('.dbar i', dEl); if (bar) bar.style.width = pct + '%';
    const lbl = $('.dbarlabel', dEl); if (lbl) lbl.textContent = `已掌握 ${ok}/${total} · 在学 ${mid}`;
  }
  renderStats();
  applyFilters();
}
