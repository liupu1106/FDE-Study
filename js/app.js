// ====== app.js · 入口：装配各模块、绑定全局事件、启动 ======
import { applyTheme, getTheme, exportSummary, exportSummaryPDF, exportChatHTML, exportChatMD, resetProgress, getUIState, setUIState, clearUIState, getCoachLog, exportSync, importSync, restoreBackup, hasBackup, backupCurrent, nextSteps, initBackendHydrate as hydrateStore, setDataListener, syncNow, startAutoSync, stopAutoSync, isAutoSync, archiveByDay, exportArchiveMD, exportArchiveJSON, exportArchiveHTML, clearLocalStudyData } from './store.js?v=2026091420';
import { renderDomains, renderStats, applyHilite, setFilter, setSearch, applyFilters, restoreOpenState } from './render.js?v=2026091420';
import { renderTestDomains, initSelfTest, restoreSelfTest, renderConsolidate, startConsolidateReview } from './selftest.js?v=2026091420';
import { initCoach, restoreCoachView } from './coach.js?v=2026091420';
import { initSettings, refreshSettings } from './settings.js?v=2026091420';
import { initBackendHydrate as hydrateConfig, callParams, isReady, getCfg, setCfg } from './config.js?v=2026091420';
import { renderImpactRing, renderConceptGraph, renderProfileVis } from './diagrams.js?v=2026091420';
import { openModal, closeModal, toast, showExportModal } from './ui.js?v=2026091420';
import { detectBackend, clearBackend, isBackendReady } from './persist-backend.js?v=2026091420';
import { refreshInsight, setAISummary, setAIPending } from './insight.js?v=2026091420';
import { runSynthesisNow, scheduleSynthesis } from './assess.js?v=2026091420';
import { whoami, login, register, logout } from './auth.js?v=2026091420';
import { $, $$ } from './dom.js?v=2026091420';

/* ---------- 实时学习反馈：AI 教练点评（与雷达评估合并为单次合成，见 assess.js） ---------- */
// 旧实现里「雷达评估」与「教练点评」各调一次 LLM；现合并为 runSynthesisNow / scheduleSynthesis，
// 一轮对话防抖后只推理一次，既更新八域雷达又填充点评区——省 token / 省延迟。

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

// 学习总结 PDF（打印稿：在打印对话框选「另存为 PDF」即可，零依赖、离线可用）
$('#exportPdfBtn').addEventListener('click', () => { exportSummaryPDF(); });


/* ---------- 同步进度：本地 ⇄ 线上（完整快照导出/导入，靠文件在两端间搬运） ---------- */
function describeStorage() {
  const host = location.host || '';
  const where = host.includes('workbuddy.host') ? '线上（workbuddy.host）'
    : (host.startsWith('localhost') || host.startsWith('127.0.0.1')) ? '本地服务器（' + host + '）'
    : (host || '未知环境');
  const backend = isBackendReady() ? '登录账户服务器磁盘（data/users/<uid>/state.json）' : '本机内存（未连接服务器，刷新可能丢失，请尽快联网同步）';
  return where + ' · 进度存于 ' + backend;
}
function fillSyncStorage() { const el = $('#syncStorage'); if (el) el.textContent = describeStorage(); }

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
      // 数据已写入（导入=覆盖）。下面刷新界面；界面刷新出错不回滚导入，单独提示，便于排查真实原因。
      let refreshErr = null;
      try {
        renderDomains(); renderStats();
        restoreSession();            // 接上导入的进度：目标/过滤/模式/展开/对话/自测
        refreshSettings();           // 刷新设置弹窗（若带入模型配置）
        refreshInsight();            // 反馈面板立即接上导入后的结果
        runSynthesisNow();           // 重新生成教练点评（雷达+点评单次合成）
      } catch (err) { refreshErr = err; }
      const note = $('#syncNote');
      if (note) { note.textContent = '已同步：进度 ' + sum.progress + ' 条 · 笔记 ' + sum.learnings + ' 条 · 对话 ' + sum.coach + ' 条' + (sum.cfg ? ' · 模型配置已带入' : ''); note.style.display = 'block'; }
      const undo = $('#syncUndo');
      if (undo) undo.style.display = hasBackup() ? 'inline-block' : 'none';
      if (refreshErr) toast('导入数据已写入，但界面刷新出错：' + (refreshErr.message || refreshErr) + '（刷新页面即可）');
      else toast('同步完成 · 已接上导入的进度继续学');
    })
    .catch(err => toast('导入失败：' + (err && err.message ? err.message : '文件不是合法的同步 JSON')));
  e.target.value = '';
});
$('#syncUndo').addEventListener('click', () => {
  if (restoreBackup()) { renderDomains(); renderStats(); restoreSession(); refreshSettings(); toast('已撤销本次导入，恢复导入前状态'); }
  else toast('没有可恢复的备份');
});

// 🔁 一键全量同步：当前账户内存进度 ⇄ 登录账户服务器磁盘（data/users/<uid>/state.json，双向对账合并，不丢数据）
$('#syncBtn').addEventListener('click', () => {
  fillSyncStorage();
  // 同步弹窗打开时，按后端是否就绪决定「拉取云端并合并」可用状态
  const ol = $('#syncOneLine');
  const btn = $('#syncNowBtn');
  const st = $('#syncNowStatus');
  if (isBackendReady()) {
    if (ol) ol.classList.remove('disabled');
    if (btn) { btn.disabled = false; }
    if (st) { st.style.display = 'block'; st.className = 'sync-note info'; st.textContent = '本地服务器已连接（' + (location.host || '') + '），可一键双向对账合并。'; }
  } else {
    if (ol) ol.classList.add('disabled');
    if (btn) { btn.disabled = true; }
    if (st) { st.style.display = 'block'; st.className = 'sync-note warn'; st.textContent = '未检测到本地服务器（纯线上 / 直接打开文件）。此按钮不可用——请用下方「导出/导入同步文件」在设备间搬运进度。'; }
  }
  $('#syncOverlay').classList.add('show');
});
$('#syncNowBtn').addEventListener('click', async () => {
  const btn = $('#syncNowBtn');
  const st = $('#syncNowStatus');
  if (btn) { btn.disabled = true; btn.textContent = '↻ 拉取中…'; }
  if (st) { st.style.display = 'block'; st.className = 'sync-note info'; st.textContent = '正在双向对账合并…'; }
  let res;
  try { res = await syncNow(); }
  catch (e) { res = { ok: false, reason: 'error', err: String(e) }; }
  if (res && res.ok) {
    // 合并后刷新所有视图，让结果立刻可见
    renderDomains(); renderStats(); restoreSession(); refreshSettings();
    refreshInsight(); renderConceptGraph(); renderProfileVis(); renderTodayPlan();
    runSynthesisNow();
    if (st) {
      st.style.display = 'block'; st.className = 'sync-note ok';
      const c = res.counts || {};
      st.textContent = '✅ 同步完成（已双向合并并写回磁盘 ' + (res.wrote ? '成功' : '失败') + '）：进度 ' + c.progress + ' · 笔记 ' + c.learnings + ' · 对话 ' + c.coach + ' · 展开 ' + c.ui + ' · 配置 ' + c.cfg + ' 条';
    }
    toast('拉取云端并合并完成');
  } else {
    if (st) {
      st.style.display = 'block'; st.className = 'sync-note warn';
      st.textContent = res && res.reason === 'no-backend'
        ? '未检测到本地服务器，无法一键同步。请用下方「导出/导入同步文件」在设备间搬运。'
        : '同步失败：' + ((res && res.err) || '未知错误') + '。请重试或用导出/导入文件。';
    }
    toast('一键同步未执行（见提示）');
  }
  if (btn) { btn.disabled = false; btn.textContent = '↻ 拉取云端并合并'; }
});

// ↻ 统一自动同步：开启后定时拉取云端并合并（跨设备无感），替代原云端房间自动轮询
const _SA_KEY = 'fde-sync-auto';
function syncAutoOn() { return startAutoSync(30000); }
function syncAutoOff() { stopAutoSync(); }
function applySyncAutoFromCfg() {
  const el = $('#syncAuto');
  if (!el) return;
  const saved = localStorage.getItem(_SA_KEY);
  const on = saved === null ? true : saved === '1';   // 默认开（后端就绪时）
  el.checked = on && isBackendReady();
  if (el.checked) syncAutoOn();
}
$('#syncAuto')?.addEventListener('change', e => {
  if (e.target.checked) { syncAutoOn(); localStorage.setItem(_SA_KEY, '1'); toast('已开启自动拉取云端'); }
  else { syncAutoOff(); localStorage.setItem(_SA_KEY, '0'); toast('已关闭自动拉取云端'); }
});

$('#resetBtn').addEventListener('click', () => {
  openModal('重置全部进度？', '这会清空本机所有"已掌握/在学中"标记。重置前已自动备份，可点「↩️ 撤销重置」恢复。', [
    { t: '取消', cls: '', fn: closeModal },
    { t: '确认清空', cls: 'primary', fn: () => {
        backupCurrent();                 // 重置前先备份（与「导入同步」一致）
        resetProgress(); clearUIState(); clearBackend();
        renderDomains(); renderStats(); closeModal();
        toast('已重置 · 进度已自动备份');
        const u = $('#resetUndo'); if (u) u.style.display = hasBackup() ? 'inline-block' : 'none';
      } }
  ]);
});
$('#resetUndo').addEventListener('click', () => {
  if (restoreBackup()) {
    renderDomains(); renderStats(); restoreSession(); refreshInsight(); renderTodayPlan();
    const u = $('#resetUndo'); if (u) u.style.display = 'none';
    toast('已撤销重置，恢复重置前状态');
  } else toast('没有可恢复的备份');
});

// 待巩固：一键开始跨域巩固复习
$('#consolStart').addEventListener('click', () => startConsolidateReview());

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
  const arch = $('#archivePane'); if (arch) arch.style.display = m === 'archive' ? '' : 'none';
  if (m === 'archive') renderArchive();
  setUIState({ mode: m, coachOpen: m === 'coach' ? (getCoachLog().length > 0) : getUIState().coachOpen });
});

/* ---------- 每日归档：按天聚合 + 批量导出 ---------- */
function renderArchive() {
  const list = $('#archiveList'); if (!list) return;
  const days = archiveByDay();
  if (!days.length) {
    list.innerHTML = '<div class="archive-empty">还没有带日期的学习内容。写笔记 / 和教练聊 / 苏格拉底对话后，这里会按天自动聚合。</div>';
    const sc = $('#archiveSelCount'); if (sc) sc.textContent = '0';
    return;
  }
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // 默认：最新一天展开，其余收起——列表清爽、点开即看，避免一屏信息过载
  list.innerHTML = days.map((d, i) => `
    <div class="archive-day${i === 0 ? ' open' : ''}">
      <div class="archive-day-head">
        <button type="button" class="archive-caret" aria-label="展开或收起">▸</button>
        <input type="checkbox" class="archive-chk" value="${d.date}" />
        <span class="archive-date">${d.title}</span>
        <span class="archive-count">${d.count} 条</span>
      </div>
      <div class="archive-detail">
        ${d.notes.length ? `<div class="ad-sub">📝 笔记 ${d.notes.length}</div>` + d.notes.map(n => `<div class="ad-item">• [${n.tid} ${esc(n.name)}] ${esc(n.text)}</div>`).join('') : ''}
        ${d.socratic.length ? `<div class="ad-sub">💬 苏格拉底对话 ${d.socratic.length}</div>` + d.socratic.map(s => `<div class="ad-item">(${s.role === 'u' ? '我' : '教练'}) [${s.tid} ${esc(s.name)}] ${esc(s.x)}</div>`).join('') : ''}
        ${d.coach.length ? `<div class="ad-sub">🤖 在线教练 ${d.coach.length}</div>` + d.coach.map(c => `<div class="ad-item">(${c.role === 'u' ? '我' : '教练'}) ${esc(c.x)}</div>`).join('') : ''}
      </div>
    </div>`).join('');
  const sc = $('#archiveSelCount'); if (sc) sc.textContent = String(days.length);
  const allChk = $('#archiveAll'); if (allChk) allChk.checked = false;
  syncArchiveToggleLabel();
}
function selectedArchiveDays() {
  const checked = $$('.archive-chk:checked');
  if (!checked.length) return [];                 // 空选 = 导出全部
  const dates = new Set(checked.map(c => c.value));
  return archiveByDay().filter(d => dates.has(d.date));
}
// 「展开全部 / 收起全部」：依据是否还有未展开的天来切换文案与状态
function syncArchiveToggleLabel() {
  const btn = $('#archiveToggleAll'); if (!btn) return;
  const days = $$('.archive-day');
  btn.textContent = days.some(d => !d.classList.contains('open')) ? '展开全部' : '收起全部';
}
$('#archiveAll')?.addEventListener('change', e => { $$('.archive-chk').forEach(c => c.checked = e.target.checked); });
$('#archiveList')?.addEventListener('change', e => {
  if (e.target.classList.contains('archive-chk')) {
    const n = $$('.archive-chk:checked').length;
    const sc = $('#archiveSelCount'); if (sc) sc.textContent = String(n);
  }
});
// 折叠交互：点箭头或日期文字切换当天展开/收起（点复选框只改选中，不折叠）
$('#archiveList')?.addEventListener('click', e => {
  const day = e.target.closest('.archive-day');
  if (!day) return;
  if (e.target.closest('.archive-caret') || e.target.classList.contains('archive-date')) {
    day.classList.toggle('open');
    syncArchiveToggleLabel();
  }
});
$('#archiveToggleAll')?.addEventListener('click', () => {
  const days = $$('.archive-day');
  const anyClosed = days.some(d => !d.classList.contains('open'));
  days.forEach(d => d.classList.toggle('open', anyClosed));
  syncArchiveToggleLabel();
});
$('#archiveExportMd')?.addEventListener('click', () => {
  const { name, text } = exportArchiveMD(selectedArchiveDays());
  showExportModal(name, text, 'text/markdown');
});
$('#archiveExportJson')?.addEventListener('click', () => {
  const { name, text } = exportArchiveJSON(selectedArchiveDays());
  showExportModal(name, text, 'application/json');
});
$('#archiveExportHtml')?.addEventListener('click', () => {
  const { name, text } = exportArchiveHTML(selectedArchiveDays());
  showExportModal(name, text, 'text/html');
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

/* ---------- C1：Esc 关闭最上层弹窗/模态（确认 / 设置 / 同步 / 导出） ---------- */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  $$('.overlay.show').forEach(o => o.classList.remove('show'));
});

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
  $('#fbAiRefresh')?.addEventListener('click', () => runSynthesisNow());   // 手动重新点评
  // 薄弱项「💬 让教练带我补」：点开在线教练并预填该主题补强提问（事件委托，innerHTML 刷新后仍有效）
  $('#fbWeak')?.addEventListener('click', e => {
    const b = e.target.closest('.fb-go');
    if (b) openCoachTopic(b.dataset.tid);
  });
  // 笔记/标记变更实时刷新确定性面板 + 今日推荐；防抖避免连点全量重渲染
  let _insTimer = null, _noteTimer = null;
  setDataListener((silent) => {
    if (_insTimer) clearTimeout(_insTimer);
    _insTimer = setTimeout(() => { refreshInsight(); renderTodayPlan(); renderProfileVis(); renderConceptGraph(); }, 150);
    // R1：标记/笔记后刷新「教练点评」，让反馈面板与最新进度一致（assess 自带 15s 节流；无对话上下文时不烧 LLM）
    // 远端自动同步(silent=true)时不触发 LLM 合成——背景轮询不该烧 token，用户手动改动仍正常点评
    if (_noteTimer) clearTimeout(_noteTimer);
    _noteTimer = setTimeout(() => { if (isReady() && !silent) runSynthesisNow(); }, 2000);
  });
  refreshInsight();                                                       // 首屏立即出结果（确定性分析，无需模型）
  renderTodayPlan();
}

/* ---------- 📌 今日推荐：复用 store.nextSteps()，按目标+薄弱区排先学哪几个 ---------- */
function escHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function renderTodayPlan() {
  const el = $('#todayPlan'); if (!el) return;
  let steps; try { steps = nextSteps(); } catch (e) { steps = []; }
  if (!steps || !steps.length) { el.innerHTML = '<div class="fb-empty">🎉 没有待推荐项——挑一个真实场景，按生产影响环做综合演练吧。</div>'; return; }
  el.innerHTML = '<ul class="today-list">' + steps.slice(0, 6).map(s => '<li>' + escHtml(s) + '</li>').join('') + '</ul>';
}

/* ---------- 反馈薄弱项 → 在线教练：切换模式 + 预填补强提问 ---------- */
function openCoachTopic(tid) {
  const cb = document.querySelector('#modeTabs button[data-mode="coach"]');
  if (cb && !cb.classList.contains('on')) cb.click();
  const ta = $('#coachText');
  const p = `用小白能懂的话，带我把 ${tid} 这个主题讲透：先问我已经知道多少，再帮我补盲区，最后用 1–2 个追问检查我懂没懂。`;
  if (ta) { ta.value = p; ta.focus(); }
  const pane = $('#coachPane'); if (pane) pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
  toast('已切到教练，并预填「' + tid + '」的补强提问');
}

/* ---------- 账户网关：未登录先弹登录层，已登录才启动应用 ---------- */
function showAuthOverlay() {
  const ov = $('#authOverlay'); if (!ov) return;
  ov.classList.add('show');
  setAuthMode('login');
}
function hideAuthOverlay() {
  const ov = $('#authOverlay'); if (ov) ov.classList.remove('show');
}
function setAuthMode(mode) {
  const isLogin = mode === 'login';
  $('#authTabLogin')?.classList.toggle('on', isLogin);
  $('#authTabRegister')?.classList.toggle('on', !isLogin);
  const submit = $('#authSubmit'); if (submit) submit.textContent = isLogin ? '登录' : '注册并进入';
  const hint = $('#authHint'); if (hint) hint.textContent = isLogin ? '用你的用户名和密码登录' : '设置用户名（≥3 位）和密码（≥6 位），将创建一份独立的学习档案';
  const err = $('#authErr'); if (err) err.textContent = '';
  const m = $('#authMode'); if (m) m.value = mode;
}
$('#authTabLogin')?.addEventListener('click', () => setAuthMode('login'));
$('#authTabRegister')?.addEventListener('click', () => setAuthMode('register'));
$('#authMode') && ($('#authMode').value = 'login');
$('#authSubmit')?.addEventListener('click', async () => {
  const u = ($('#authUser')?.value || '').trim();
  const p = $('#authPass')?.value || '';
  const mode = $('#authMode')?.value || 'login';
  const err = $('#authErr');
  const btn = $('#authSubmit');
  if (btn) { btn.disabled = true; btn.textContent = '处理中…'; }
  try {
    if (mode === 'register') await register(u, p); else await login(u, p);
    hideAuthOverlay();
    await startApp();              // 登录/注册成功后加载对应用户状态并启动
  } catch (e) {
    if (err) err.textContent = (e && e.message) || '操作失败';
  } finally {
    if (btn) { btn.disabled = false; setAuthMode(mode); }
  }
});
$('#authPass')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('#authSubmit')?.click(); });

// 顶部账户盒：显示当前用户名 + 登出
function showUserBox(username) {
  const box = $('#userBox');
  if (!box) return;
  box.style.display = '';
  const name = $('#userName'); if (name) name.textContent = username || '我';
}
$('#userLogout')?.addEventListener('click', async () => {
  await logout();
  clearLocalStudyData();           // 清本机浏览器学习数据，避免串号
  location.reload();               // 重新走网关，回到登录层
});

/* ---------- 初始化（异步：先探测本地服务器，有水合则覆盖内存再渲染） ---------- */
async function startApp() {
  // 1) 先画首屏骨架（立即可见，不依赖后端数据）—— 缩短「白屏」感知
  initSettings();                  // 全局模型配置
  initCoach();                     // 在线教练：绑定对话相关事件
  applyTheme(getTheme());          // 主题
  renderImpactRing();              // 生产影响环节点
  renderDomains();                 // 八域课程地图（空数据骨架，先出）
  renderStats();                   // 进度环 + 雷达（空数据骨架，先出）
  renderTestDomains();             // 自测域按钮
  initSelfTest();                  // 自测区交互
  // 2) 非阻塞拉后端状态：whoami 已唤醒容器，短超时通常秒回；失败后台兜底重试（冷启动）
  hydrateFromBackend();
}

// 从后端拉状态并水合（非阻塞：先画骨架，数据回来再填充，彻底消除登录后白屏十几秒）
async function hydrateFromBackend(attempt = 0) {
  const st = await detectBackend(attempt === 0 ? 3000 : 8000, false);
  if (!st) {
    if (attempt < 2) { setTimeout(() => hydrateFromBackend(attempt + 1), 300); return; }
    toast('未能连接服务器，显示本地缓存；稍后自动重试');
    return;
  }
  applySyncAutoFromCfg();          // 后端就绪则默认开启「每 30 秒自动拉取云端并合并」
  hydrateConfig();
  hydrateStore();
  renderDomains();                 // 用真实数据重渲染
  renderStats();
  restoreSession();                // 接上上次进度（自动续学）
  renderConsolidate();             // 待巩固队列
  // 重活（学习画像全量扫描 / 八域图谱）推迟到空闲帧，不阻塞首屏
  const _idle = (window.requestIdleCallback ? (cb) => window.requestIdleCallback(cb, { timeout: 1500 }) : (cb) => setTimeout(cb, 16));
  _idle(() => { try { mountInsight(); } catch (e) {} });         // 实时学习反馈面板（含全量分析）
  _idle(() => { try { renderConceptGraph(); } catch (e) {} });   // 八域能力图谱
}

async function boot() {
  // 先判会话：未登录只弹登录层，不启动应用（避免无账户就能读写全局状态）
  let me = null;
  try { me = await whoami(); } catch (e) { me = null; }
  if (!me) { showAuthOverlay(); return; }
  showUserBox(me.username);
  await startApp();              // whoami 已唤醒容器，内部 detectBackend 短超时秒回
}
boot();
