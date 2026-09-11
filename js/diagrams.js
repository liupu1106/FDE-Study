// ====== diagrams.js · 关键机制 SVG 动态绘制 ======
import { $ } from './dom.js?v=2026091122';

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
