// ====== settings.js · 全局模型配置弹窗（工具栏「⚙️ 模型设置」/ 教练面板入口，两模式共用） ======
// 配置只在这一处维护，落地到 config.js，自学模式对话、自测深聊、在线教练都读同一份。
import { VENDORS, MODELS } from './data.js?v=2026091313';
import { getCfg, setCfg, isReady, vendorPreset, resetCfg, getSttMode, setSttMode, getSttCfg, buildConfigFile, applyConfigFile } from './config.js?v=2026091313';
import { toast } from './ui.js?v=2026091313';
import { $ } from './dom.js?v=2026091313';

function fillVendors() {
  const sel = $('#cfgVendor');
  sel.innerHTML = '';
  Object.entries(VENDORS).forEach(([k, v]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = v.label;
    sel.appendChild(o);
  });
}

function fillModels(vendor, keepModel) {
  const sel = $('#cfgModel');
  sel.innerHTML = '';
  (MODELS[vendor] || []).forEach(m => {
    const o = document.createElement('option');
    o.value = m; o.textContent = m;
    sel.appendChild(o);
  });
  const oc = document.createElement('option');
  oc.value = '__custom__'; oc.textContent = '✏️ 自定义模型…';
  sel.appendChild(oc);
  if (keepModel !== undefined) applyModelValue(keepModel);
}

function applyModelValue(model) {
  const sel = $('#cfgModel'), custom = $('#cfgModelCustom');
  const opts = Array.from(sel.options).map(o => o.value);
  if (model && opts.includes(model)) { sel.value = model; custom.style.display = 'none'; }
  else { sel.value = '__custom__'; custom.value = model || ''; custom.style.display = 'block'; }
}

// 把 config 的值同步进表单
function syncForm() {
  const c = getCfg();
  $('#cfgVendor').value = c.vendor;
  fillModels(c.vendor, c.model);
  $('#cfgBase').value = c.base || '';
  $('#cfgKey').value = c.key || '';
  $('#cfgSys').value = c.sys || '';
  const sc = $('#cfgSttMode'); if (sc) sc.value = getSttMode();
  // STT 引擎设置
  const st = getSttCfg();
  $('#cfgSttProvider').value = st.provider;
  $('#cfgSttLang').value = st.lang;
  $('#cfgSttBase').value = st.base || '';
  $('#cfgSttModel').value = st.model || 'whisper-1';
  updateSttVisibility();
}

// 根据所选引擎显示对应字段
function updateSttVisibility() {
  const whisper = $('#cfgSttProvider').value === 'whisper';
  const langRow = $('#sttLangRow'), baseRow = $('#sttBaseRow'), modelRow = $('#sttModelRow'), tip = $('#sttTip');
  langRow.style.display = whisper ? 'none' : 'flex';
  baseRow.style.display = whisper ? 'flex' : 'none';
  modelRow.style.display = whisper ? 'flex' : 'none';
  tip.textContent = whisper
    ? 'Whisper 由你的浏览器直连 OpenAI 兼容的 /v1/audio/transcriptions（真·中英混合）。Base 留空则沿用上方 Base URL；若遇 CORS，用本页底部「本地代理」把 Base 改为 http://localhost:8787。'
    : '浏览器内置免费、无需 Key；但同一时刻只支持单一语言，中/英请在此切换。开启「实时中间字」边说边显示。';
}

// 顶部按钮状态：已配置(Key/Base/Model 齐)显示绿点，否则提示未配置
function updateBadge() {
  const b = $('#settingsBtn');
  if (!b) return;
  const ready = isReady();
  b.classList.toggle('ready', ready);
  b.title = ready ? '全局模型配置（已配置）' : '全局模型配置（尚未填 Key / Base / Model）';
  const sum = $('#cfgSummary');
  if (sum) {
    const c = getCfg();
    sum.textContent = ready
      ? `当前：${c.vendor} · ${c.model} · ${c.base}（Key 已填，仅存本机）`
      : '尚未配置模型。点「⚙️ 模型设置」填 Key / Base / Model，自学模式对话、自测深聊、在线教练都会用它。';
  }
}

export function openSettings() { syncForm(); $('#cfgOverlay').classList.add('show'); }
export function closeSettings() { $('#cfgOverlay').classList.remove('show'); }

// 导入同步文件后刷新设置弹窗表单 + 状态徽标（不重新绑定事件，避免重复监听）
export function refreshSettings() { syncForm(); updateBadge(); }

function saveForm() {
  const sel = $('#cfgModel');
  const model = sel.value === '__custom__' ? $('#cfgModelCustom').value.trim() : sel.value.trim();
  setCfg({
    vendor: $('#cfgVendor').value,
    base: $('#cfgBase').value.trim(),
    key: $('#cfgKey').value.trim(),
    model,
    sys: $('#cfgSys').value.trim(),
    sttProvider: $('#cfgSttProvider').value,
    sttLang: $('#cfgSttLang').value,
    sttBase: $('#cfgSttBase').value.trim(),
    sttModel: $('#cfgSttModel').value.trim() || 'whisper-1'
  });
  setSttMode($('#cfgSttMode').value);
  // 厂商切换后 style/ver 也要跟着走（用户可能手改了 vendor 但没触发 change）
  const p = vendorPreset($('#cfgVendor').value);
  if (p) setCfg({ style: p.style, ver: p.ver });
  updateBadge();
  toast('已保存全局模型配置（自学 / 自测 / 教练 共用）');
  closeSettings();
}

export function initSettings() {
  fillVendors();
  syncForm();
  updateBadge();

  $('#cfgVendor').addEventListener('change', () => {
    const v = $('#cfgVendor').value;
    const p = vendorPreset(v);
    if (p) setCfg(p);          // 切厂商 → 自动带出该厂商的 base / 默认模型 / 协议
    syncForm();
  });
  $('#cfgSttProvider').addEventListener('change', updateSttVisibility);
  $('#cfgModel').addEventListener('change', () => {
    $('#cfgModelCustom').style.display = $('#cfgModel').value === '__custom__' ? 'block' : 'none';
  });
  $('#cfgSave').addEventListener('click', saveForm);
  $('#cfgClose').addEventListener('click', closeSettings);
  $('#cfgReset').addEventListener('click', () => { resetCfg(); syncForm(); updateBadge(); toast('已恢复默认配置'); });
  $('#cfgOverlay').addEventListener('click', e => { if (e.target.id === 'cfgOverlay') closeSettings(); });

  // 本地文件配置：导出 / 导入
  $('#cfgExportFile').addEventListener('click', exportConfigFile);
  $('#cfgImportFile').addEventListener('click', () => $('#cfgFileInput').click());
  $('#cfgFileInput').addEventListener('change', importConfigFile);

  $('#settingsBtn').addEventListener('click', openSettings);
  const co = $('#coachOpenCfg');
  if (co) co.addEventListener('click', openSettings);
}

// 导出当前配置为本地 JSON 文件（含 API Key，提示妥善保管）
function exportConfigFile() {
  const data = buildConfigFile();
  const name = 'fde-model-config-' + new Date().toISOString().slice(0, 10) + '.json';
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(a.href);
  toast('已导出配置文件 ⚠️ 文件含 API Key，请妥善保管');
}

// 从本地 JSON 文件导入配置，校验后回填并刷新表单
function importConfigFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(String(reader.result));
      applyConfigFile(obj);
      syncForm(); updateBadge();
      toast('已导入配置：' + (getCfg().model || '未设模型'));
    } catch (err) {
      toast('导入失败：' + (err && err.message ? err.message : '文件无法解析'));
    }
    e.target.value = '';
  };
  reader.onerror = () => { toast('读取文件失败'); e.target.value = ''; };
  reader.readAsText(file);
}
