// ====== app.js · 入口：装配各模块、绑定全局事件、启动 ======
import { applyTheme, getTheme, exportSummary, exportChatHTML, exportChatMD, resetProgress, getUIState, setUIState, clearUIState, getCoachLog, exportSync, importSync, restoreBackup, hasBackup, initBackendHydrate as hydrateStore, setDataListener } from './store.js?v=2026091215';
import { renderDomains, renderStats, applyHilite, setFilter, setSearch, applyFilters, restoreOpenState } from './render.js?v=2026091215';
import { renderTestDomains, initSelfTest, restoreSelfTest } from './selftest.js?v=2026091215';
import { initCoach, restoreCoachView, callLLMStream } from './coach.js?v=2026091215';
import { initSettings, refreshSettings } from './settings.js?v=2026091215';
import { initBackendHydrate as hydrateConfig, callParams, isReady } from './config.js?v=2026091215';
import { renderImpactRing } from './diagrams.js?v=2026091215';
import { openModal, closeModal, toast, showExportModal } from './ui.js?v=2026091215';
import { detectBackend, clearBackend, isBackendReady } from './persist-backend.js?v=2026091215';
import { refreshInsight, setAISummary, setAIPending, analyze } from './insight.js?v=2026091215';
import { $, $$ } from './dom.js?v=2026091215';

/* ---------- 实时学习反馈：AI 教练点评（两段式——面板秒出，后台用模型生成点评） ---------- */
let aiTimer = null;
function scheduleAICoach() { clearTimeout(aiTimer); aiTimer = setTimeout(runAICoach, 6000); }   // 防抖：连续学习动作后一次性点评
async function runAICoach() {
  if (!isReady()) { setAISummary('⚙️ 未配置模型。点「⚙️ 模型设置」填好 Key 后，这里会生成针对你进度的教练点评（哪里学得好、哪里还薄弱、下一步怎么补）。'); return; }
  setAIPending(true);
  const a = analyze();
  const goodTop = a.good.slice(0, 3).map(x => `${x.t.id} ${x.t.name}`);
  const weakTop = a.weak.slice(0, 4).map(x => `${x.t.id} ${x.t.name}（${x.kind === 'todo' ? '未开始' : x.kind === 'mid' ? '在学中' : '会了没沉淀'}）`);
  const sys = `你是 FDE 学习教练。根据学员的实时学习进度，用中文写一段不超过 130 字的教练点评：
- 说清"哪里学得好、好在哪里"（要有具体证据：笔记 / 和教练讨论 / 已掌握）
- 说清"哪里还薄弱、不好在哪里、下一步怎么补"
像真人教练，鼓励但不灌水，写一段连贯的话，不要列点。`;
  const user = `【已扎实】${goodTop.join('、') || '暂无'}
【薄弱 / 待增强】${weakTop.join('、') || '暂无'}
请给一段教练点评。`;
  try {
    const text = await callLLMStream({ ...callParams(), sys, msgs: [{ role: 'user', content: user }], maxTokens: 240, temperature: 0.4 });
    setAISummary(text.trim());
  } catch (e) { setAISummary('（教练点评生成失败，稍后点「重新点评」重试）'); }
  finally { setAIPending(false); }
}

/* ---------- 顶部工具栏：导出学习总结(MD) / 导出进度JSON / 导入 / 重置 / 主题 ---------- */
// 主交付物：当日苏格拉底学习总结（Markdown，可存档、可作下次起点）
$('#exportSummaryBtn').addEventListener('click', () => {
  const { name, text } = exportSummary();
  toast('已生成学习总结 ' + name);
  showExportModal(name, text, 'text/markdown');   // 可编辑/复制/重下，便于核对正确性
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


/* ---------- 同步进度：本地 ⇄ 线上（完整快照导出/导入，靠文件在两端间搬运） ---------- */
function describeStorage() {
  const host = location.host || '';
  const where = host.includes('workbuddy.host') ? '线上（workbuddy.host）'
    : (host.startsWith('localhost') || host.startsWith('127.0.0.1')) ? '本地服务器（' + host + '）'
    : (host || '未知环境');
  const backend = isBackendReady() ? '本地服务器磁盘（data/state.json）' : '本机浏览器 localStorage';
  return where + ' · 进度存于 ' + backend;
}
function fillSyncStorage() { const el = $('#syncStorage'); if (el) el.textContent = describeStorage(); }

$('#syncBtn').addEventListener('click', () => { fillSyncStorage(); $('#syncOverlay').classList.add('show'); });
$('#syncOverlay').addEventListener('click', e => { if (e.target.id === 'syncOverlay') $('#syncOverlay').classList.remove('show'); });
$('#syncClose').addEventListener('click', () => $('#syncOverlay').classList.remove('show'));
$('#syncExportBtn').addEventListener('click', () => {
  const { name } = exportSync();
  toast('已导出同步文件 ' + name + '（含进度/笔记/对话/配置）');
});
$('#syncImportBtn').addEventListener('click', () => $('#syncFile').click());
$('#syncFile').addEventListener('change', e => {
  const f = e.target.files[0];
  if (!f) return;
  importSync(f)
    .then(sum => {
      renderDomains(); renderStats();
      restoreSession();            // 接上导入的进度：目标/过滤/模式/展开/对话/自测
      refreshSettings();           // 刷新设置弹窗（若带入模型配置）
      refreshInsight();            // 反馈面板立即接上导入后的结果
      runAICoach();                // 重新生成教练点评
      const note = $('#syncNote');
      if (note) { note.textContent = '已同步：进度 ' + sum.progress + ' 条 · 笔记 ' + sum.learnings + ' 条 · 对话 ' + sum.coach + ' 条' + (sum.cfg ? ' · 模型配置已带入' : ''); note.style.display = 'block'; }
      const undo = $('#syncUndo');
      if (undo) undo.style.display = hasBackup() ? 'inline-block' : 'none';
      toast('同步完成 · 已接上导入的进度继续学');
    })
    .catch(() => toast('导入失败：文件不是合法的同步 JSON'));
  e.target.value = '';
});
$('#syncUndo').addEventListener('click', () => {
  if (restoreBackup()) { renderDomains(); renderStats(); restoreSession(); refreshSettings(); toast('已撤销本次导入，恢复导入前状态'); }
  else toast('没有可恢复的备份');
});

$('#resetBtn').addEventListener('click', () => {
  openModal('重置全部进度？', '这会清空本机所有"已掌握/在学中"标记，且无法撤销。', [
    { t: '取消', cls: '', fn: closeModal },
    { t: '确认清空', cls: 'primary', fn: () => { resetProgress(); clearUIState(); clearBackend(); renderDomains(); renderStats(); closeModal(); toast('已重置'); } }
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
  setUIState({ goal: e.target.dataset.goal });
});

/* ---------- 模式切换（自学 / 在线教练） ---------- */
$('#modeTabs').addEventListener('click', e => {
  if (!e.target.dataset.mode) return;
  $$('#modeTabs button').forEach(b => b.classList.remove('on'));
  e.target.classList.add('on');
  const m = e.target.dataset.mode;
  $('#studyPane').style.display = m === 'study' ? '' : 'none';
  $('#coachPane').style.display = m === 'coach' ? '' : 'none';
  setUIState({ mode: m, coachOpen: m === 'coach' ? (getCoachLog().length > 0) : getUIState().coachOpen });
});

/* ---------- 搜索 + 状态过滤 ---------- */
$('#searchInput').addEventListener('input', e => { setSearch(e.target.value.trim().toLowerCase()); applyFilters(); });
$('#filterChips').addEventListener('click', e => {
  if (!e.target.classList.contains('chip')) return;
  $$('#filterChips .chip').forEach(c => c.classList.remove('on'));
  e.target.classList.add('on');
  setFilter(e.target.dataset.f);
  applyFilters();
  setUIState({ filter: e.target.dataset.f });
});

/* ---------- 模态框遮罩点击关闭 ---------- */
$('#overlay').addEventListener('click', e => { if (e.target.id === 'overlay') closeModal(); });

/* ---------- 接上上次进度：自动恢复会话位置（在全部渲染完成后调用） ---------- */
function restoreSession() {
  const ui = getUIState();
  if (!ui || !Object.keys(ui).length) return;

  // 1) 目标段
  if (ui.goal) {
    const g = document.querySelector('#goalSeg button[data-goal="' + ui.goal + '"]');
    if (g) { $$('#goalSeg button').forEach(b => b.classList.remove('on')); g.classList.add('on'); applyHilite(); }
  }
  // 2) 状态过滤
  if (ui.filter) {
    const f = document.querySelector('#filterChips .chip[data-f="' + ui.filter + '"]');
    if (f) { $$('#filterChips .chip').forEach(b => b.classList.remove('on')); f.classList.add('on'); setFilter(ui.filter); applyFilters(); }
  }
  // 3) 模式（study / coach）
  const mode = ui.mode === 'coach' ? 'coach' : 'study';
  const mBtn = document.querySelector('#modeTabs button[data-mode="' + mode + '"]');
  if (mBtn) mBtn.click();
  // 4) 展开到的主题 / 打开的对话（续学）
  restoreOpenState(ui);
  // 5) 在线教练可见对话
  if ((mode === 'coach' || ui.coachOpen) && getCoachLog().length) restoreCoachView();
  // 6) 自测进度
  restoreSelfTest(ui);

  // 提示：接上了
  const t = ui.lastTs ? new Date(ui.lastTs) : null;
  const ts = t ? '（' + t.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + '）' : '';
  toast('已恢复上次进度' + ts + ' · 接上继续学');
}

/* ---------- 实时学习反馈面板挂载 + 重新点评按钮 ---------- */
function mountInsight() {
  $('#fbAiRefresh')?.addEventListener('click', () => runAICoach());   // 手动刷新教练点评
  setDataListener(() => { refreshInsight(); scheduleAICoach(); });     // 任一学习动作 → 实时刷新面板 + 防抖点评
  refreshInsight();                                                  // 首屏立即出结果（确定性分析，无需模型）
}

/* ---------- 初始化（异步：先探测本地服务器，有水合则覆盖内存再渲染） ---------- */
async function boot() {
  // 1) 探测本地服务器磁盘持久化（无服务器则静默退回 localStorage）
  await detectBackend();
  // 2) 用后端状态覆盖内存 + localStorage（后端优先，保证「重启服务器/电脑」不丢）
  hydrateConfig();
  hydrateStore();
  // 3) 正常装配
  initSettings();                  // 全局模型配置（最先初始化，其它模块都依赖它）
  initCoach();                     // 在线教练：绑定对话相关事件
  applyTheme(getTheme());          // 主题
  renderImpactRing();              // 生产影响环节点
  renderDomains();                 // 八域课程地图
  renderStats();                   // 进度环 + 雷达
  renderTestDomains();             // 自测域按钮
  initSelfTest();                  // 自测区交互
  restoreSession();                // 接上上次进度（自动续学）
  mountInsight();                  // 实时学习反馈面板（挂载 + 接数据变更通知）
  runAICoach();                    // 首屏生成教练点评（未配模型则给提示，不报错）
}
boot();
