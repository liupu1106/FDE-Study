// ====== app.js · 入口：装配各模块、绑定全局事件、启动 ======
import { DOMAINS } from './data.js?v=2026091124';
import { applyTheme, getTheme, exportProgress, exportSummary, exportChatHTML, exportChatMD, importProgress, setAll, resetProgress } from './store.js?v=2026091124';
import { renderDomains, renderStats, applyHilite, setFilter, setSearch, applyFilters } from './render.js?v=2026091124';
import { renderTestDomains, initSelfTest } from './selftest.js?v=2026091124';
import { initCoach } from './coach.js?v=2026091124';
import { initSettings } from './settings.js?v=2026091124';
import { renderImpactRing } from './diagrams.js?v=2026091124';
import { openModal, closeModal, toast, showExportModal } from './ui.js?v=2026091124';
import { $, $$ } from './dom.js?v=2026091124';

/* ---------- 顶部工具栏：导出学习总结(MD) / 导出进度JSON / 导入 / 重置 / 主题 ---------- */
// 主交付物：当日苏格拉底学习总结（Markdown，可存档、可作下次起点）
$('#exportSummaryBtn').addEventListener('click', () => {
  const { name, text } = exportSummary();
  toast('已生成学习总结 ' + name);
  showExportModal(name, text, 'text/markdown');   // 可编辑/复制/重下，便于核对正确性
});

// 机器同步用：含进度 + 笔记的 JSON（导入可还原）
$('#exportJsonBtn').addEventListener('click', () => {
  const { name, text } = exportProgress();
  toast('已导出 ' + name);
  showExportModal(name, text, 'application/json');
});

// 对话导出：带样式 HTML（自包含，可直接打开/打印）与不带样式纯文本 MD 两种
$('#exportChatHtmlBtn').addEventListener('click', () => {
  const { name, text } = exportChatHTML();
  toast('已生成带样式对话 ' + name);
  showExportModal(name, text, 'text/html');
});
$('#exportChatMdBtn').addEventListener('click', () => {
  const { name, text } = exportChatMD();
  toast('已生成纯文本对话 ' + name);
  showExportModal(name, text, 'text/markdown');
});

$('#importBtn').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', e => {
  const f = e.target.files[0];
  if (!f) return;
  importProgress(f)
    .then(({ count, progress: data, learnings }) => {
      const valid = new Set(DOMAINS.flatMap(d => d.topics.map(t => t.id)));
      const cleaned = {};
      let kept = 0, dropped = 0;
      Object.entries(data).forEach(([k, v]) => {
        if (valid.has(k) && ['todo', 'mid', 'ok'].includes(v)) { cleaned[k] = v; kept++; }
        else dropped++;
      });
      setAll(cleaned, learnings || {});
      renderDomains(); renderStats();
      toast(dropped ? `已导入 ${kept} 条进度，忽略 ${dropped} 条无效` : `已导入 ${kept} 条进度与笔记`);
    })
    .catch(() => toast('导入失败：文件不是合法进度 JSON'));
  e.target.value = '';
});

$('#resetBtn').addEventListener('click', () => {
  openModal('重置全部进度？', '这会清空本机所有"已掌握/在学中"标记，且无法撤销。', [
    { t: '取消', cls: '', fn: closeModal },
    { t: '确认清空', cls: 'primary', fn: () => { resetProgress(); renderDomains(); renderStats(); closeModal(); toast('已重置'); } }
  ]);
});

$('#themeBtn').addEventListener('click', () => {
  applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
});

/* ---------- 目标切换（高亮重点域） ---------- */
$('#goalSeg').addEventListener('click', e => {
  if (!e.target.dataset.goal) return;
  $$('#goalSeg button').forEach(b => b.classList.remove('on'));
  e.target.classList.add('on');
  applyHilite();
});

/* ---------- 模式切换（自学 / 在线教练） ---------- */
$('#modeTabs').addEventListener('click', e => {
  if (!e.target.dataset.mode) return;
  $$('#modeTabs button').forEach(b => b.classList.remove('on'));
  e.target.classList.add('on');
  const m = e.target.dataset.mode;
  $('#studyPane').style.display = m === 'study' ? '' : 'none';
  $('#coachPane').style.display = m === 'coach' ? '' : 'none';
});

/* ---------- 搜索 + 状态过滤 ---------- */
$('#searchInput').addEventListener('input', e => { setSearch(e.target.value.trim().toLowerCase()); applyFilters(); });
$('#filterChips').addEventListener('click', e => {
  if (!e.target.classList.contains('chip')) return;
  $$('#filterChips .chip').forEach(c => c.classList.remove('on'));
  e.target.classList.add('on');
  setFilter(e.target.dataset.f);
  applyFilters();
});

/* ---------- 模态框遮罩点击关闭 ---------- */
$('#overlay').addEventListener('click', e => { if (e.target.id === 'overlay') closeModal(); });

/* ---------- 初始化 ---------- */
initSettings();                    // 全局模型配置（最先初始化，其它模块都依赖它）
initCoach();                       // 在线教练：绑定对话相关事件
applyTheme(getTheme());            // 主题
renderImpactRing();                // 生产影响环节点
renderDomains();                   // 八域课程地图
renderStats();                     // 进度环 + 雷达
renderTestDomains();               // 自测域按钮
initSelfTest();                    // 自测区交互
