// ====== diagrams.js · 学习者画像可视化（八域掌握度横条，随进度实时刷新） ======
import { DOMAINS } from './data.js?v=2026091432';
import { progress } from './store.js?v=2026091432';
import { $ } from './dom.js?v=2026091432';

// 学习者画像可视化——八域掌握度横条（随进度实时刷新）
export function renderProfileVis() {
  const el = $('#profileVis');
  if (!el) return;
  const bars = DOMAINS.map(d => {
    const tot = d.topics.length;
    const o = d.topics.filter(t => (progress[t.id] || 'todo') === 'ok').length;
    return { id: d.id, p: tot ? Math.round(o / tot * 100) : 0 };
  });
  el.innerHTML = '<div class="pv-bars">' + bars.map(b =>
    `<div class="pv-row"><span class="pv-lab">${b.id}</span><span class="pv-track"><i style="width:${b.p}%"></i></span><span class="pv-pct">${b.p}%</span></div>`
  ).join('') + '</div>';
}
