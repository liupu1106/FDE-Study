// ====== diagrams.js · 关键机制 SVG 动态绘制 ======
import { $ } from './dom.js?v=2026091428';
import { DOMAINS, RELATED } from './data.js?v=2026091428';
import { progress } from './store.js?v=2026091428';

// 生产影响环节点（Discover → Frame → Build → Govern → Operate → Compound）
export function renderImpactRing() {
  const labels = ['Discover', 'Frame', 'Build', 'Govern', 'Operate', 'Compound'];
  const cx = 170, cy = 100, R = 62;
  const g = $('#ringNodes');
  if (!g) return;
  let h = '';
  labels.forEach((t, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / labels.length;
    const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
    h += `<circle cx="${x}" cy="${y}" r="20" fill="var(--brand-soft)" stroke="var(--brand)"/>`;
    h += `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="9.5">${t}</text>`;
    const nx = cx + R * Math.cos(a + Math.PI / labels.length), ny = cy + R * Math.sin(a + Math.PI / labels.length);
    h += `<line x1="${x}" y1="${y}" x2="${nx}" y2="${ny}" stroke="var(--brand)" stroke-width="1.5" marker-end="url(#ar2)" opacity=".6"/>`;
  });
  g.innerHTML = h;
}

// F3：八域能力图谱——域按圆环排布，主题作叶节点，RELATED 关系边跨节点连线；主题按进度着色
export function renderConceptGraph() {
  const g = $('#conceptGraph');
  if (!g) return;
  const W = 680, H = 420, cx = W / 2, cy = H / 2, R1 = 150;
  const domPos = {};
  DOMAINS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / DOMAINS.length;
    domPos[d.id] = { x: cx + R1 * Math.cos(a), y: cy + R1 * Math.sin(a), a };
  });
  const tPos = {};
  DOMAINS.forEach(d => {
    const dp = domPos[d.id], n = d.topics.length;
    d.topics.forEach((t, j) => {
      const ra = dp.a + Math.PI / 2 + (j - (n - 1) / 2) * 0.34, rr = 60;
      tPos[t.id] = { x: dp.x + rr * Math.cos(ra), y: dp.y + rr * Math.sin(ra) };
    });
  });
  let edges = '', nodes = '';
  RELATED.forEach(([a, b]) => {
    const pa = tPos[a], pb = tPos[b];
    if (pa && pb) edges += `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}" stroke="var(--brand)" stroke-width="1" opacity=".35"/>`;
  });
  DOMAINS.forEach(d => {
    const dp = domPos[d.id];
    nodes += `<circle cx="${dp.x.toFixed(1)}" cy="${dp.y.toFixed(1)}" r="16" fill="var(--brand)" opacity=".85"/>`;
    nodes += `<text x="${dp.x.toFixed(1)}" y="${(dp.y + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#fff">${d.id}</text>`;
    nodes += `<text x="${dp.x.toFixed(1)}" y="${(dp.y - 22).toFixed(1)}" text-anchor="middle" font-size="9" fill="var(--ink)">${d.name.slice(0, 6)}</text>`;
  });
  DOMAINS.forEach(d => d.topics.forEach(t => {
    const p = tPos[t.id], st = progress[t.id] || 'todo';
    const col = st === 'ok' ? 'var(--good)' : st === 'mid' ? 'var(--warn)' : 'var(--muted)';
    nodes += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${col}"/>`;
    nodes += `<text x="${(p.x + 6).toFixed(1)}" y="${(p.y + 3).toFixed(1)}" font-size="7.5" fill="var(--ink-soft)">${t.id}</text>`;
  }));
  g.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px">${edges}${nodes}</svg>`;
}

// N3：学习者画像可视化——八域掌握度横条（随进度实时刷新）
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
