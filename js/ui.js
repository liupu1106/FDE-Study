// ====== ui.js · 轻量 UI 反馈：toast + modal ======
import { $, $$ } from './dom.js?v=2026091382';

let toastT;
export function toast(m) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 1800);
}

// btns: [{t:'按钮文字', cls:'primary'|'', fn:()=>{}}]
export function openModal(title, text, btns) {
  $('#mTitle').textContent = title;
  $('#mText').textContent = text;
  const row = $('#mRow');
  row.innerHTML = '';
  (btns || []).forEach(b => {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls || '');
    el.textContent = b.t;
    el.onclick = b.fn;
    row.appendChild(el);
  });
  $('#overlay').classList.add('show');
}
export function closeModal() { $('#overlay').classList.remove('show'); }

// 导出预览：即使沙箱拦截下载，也能直接看到内容并编辑/复制/重下，便于验证正确性
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
// 用于 iframe srcdoc 属性：先把 & 转义，再转义引号与尖括号，避免属性提前闭合
function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function showExportModal(name, text, mime) {
  const isMd = mime === 'text/markdown';
  const isHtml = mime === 'text/html';
  const overlay = $('#overlay');
  overlay._exportText = text;          // 存原文，HTML 模式无 textarea 也能复制/重下
  overlay._exportName = name;
  $('#mTitle').textContent = (isMd ? '学习总结预览（可编辑后复制/下载）· '
    : isHtml ? '样式预览（下载 .html 即可离线打开查看）· '
    : '导出预览 · ') + name;
  if (isHtml) {
    $('#mText').innerHTML = `<iframe class="exp-html" title="导出预览" srcdoc="${escapeAttr(text)}"></iframe>`;
  } else {
    $('#mText').innerHTML = `<textarea class="exp" spellcheck="false">${escapeHtml(text)}</textarea>`;
  }
  const row = $('#mRow');
  row.innerHTML = '';
  const getVal = () => isHtml ? overlay._exportText : ($('#mText textarea') ? $('#mText textarea').value : '');
  const copy = document.createElement('button');
  copy.className = 'btn primary';
  copy.textContent = '复制全部';
  copy.onclick = () => {
    const val = getVal();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => toast('已复制到剪贴板')).catch(() => toast('复制失败，请手动选择'));
    } else toast('当前环境不支持复制');
  };
  const dl = document.createElement('button');
  dl.className = 'btn';
  dl.textContent = '重新下载';
  dl.onclick = () => {
    const val = getVal();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([val], { type: mime || 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  const close = document.createElement('button');
  close.className = 'btn';
  close.textContent = '关闭';
  close.onclick = closeModal;
  row.append(copy, dl, close);
  overlay.classList.add('show');
}
