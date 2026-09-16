// ====== render.js · 八域课程地图 / 进度环 / 雷达图 / 过滤高亮 ======
import { DOMAINS, REFS, STATUS, STAT_CLASS, GOAL_HILITE } from './data.js?v=2026091602';
import { progress, save, getUIState, setUIState } from './store.js?v=2026091602';
import { $, $$ } from './dom.js?v=2026091602';

/* ---------- 过滤 / 搜索状态 ---------- */
let curFilter = 'all';
let curSearch = '';
export function setFilter(f) { curFilter = f; }
export function setSearch(s) { curSearch = s; }

/* ---------- 持久化「展开到哪」与「哪些对话开着」 ---------- */
function persistOpen() {
  const openDomains = $$('.domain.open').map(e => e.dataset.domain);
  const openTopics = $$('.topic.open').map(e => e.dataset.tid);
  setUIState({ openDomains, openTopics });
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
          <h4>🎯 学习目标</h4><p>${t.goal}</p>
          <h4>🧠 自测题（学习清单）</h4>
          ${t.q.map((q, i) => `<div class="q"><b>问 ${i + 1}：</b>${q}</div>`).join('')}
          <h4>📚 来源</h4><p style="font-size:12px;color:var(--muted)">${d.src}</p>
          <div class="tstat-line">当前掌握状态：${STATUS[st]}</div>
        </div>`;
      $('.trow', tEl).addEventListener('click', () => { tEl.classList.toggle('open'); persistOpen(); });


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
  const ring = $('#ringPct'), ringFg = $('#ringFg'), big = $('#statBig'), sub = $('#statSub');
  if (ring) ring.textContent = pct + '%';
  if (ringFg) ringFg.setAttribute('stroke-dashoffset', (2 * Math.PI * 56) * (1 - pct / 100));
  if (big) big.textContent = `${ok} / ${total} 主题已掌握`;
  if (sub) sub.textContent = `在学中 ${mid} · 未开始 ${todo}`;
  renderRadar();
}

/* ---------- 八域能力雷达图（SVG） ---------- */
export function renderRadar() {
  const svg = $('#radar');
  if (!svg) return;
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
