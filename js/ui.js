// ====== ui.js · 轻量 UI 反馈：toast + modal ======
import { $, $$ } from './dom.js?v=2026091315';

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
export function showExportModal(name, text, mime) {
  const isMd = mime === 'text/markdown';
  const overlay = $('#overlay');
  $('#mTitle').textContent = (isMd ? '学习总结预览（可编辑后复制/下载）· ' : '导出预览 · ') + name;
  $('#mText').innerHTML = `<textarea class="exp" spellcheck="false">${escapeHtml(text)}</textarea>`;
  const row = $('#mRow');
  row.innerHTML = '';
  const copy = document.createElement('button');
  copy.className = 'btn primary';
  copy.textContent = '复制全部';
  copy.onclick = () => {
    const val = $('#mText textarea').value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => toast('已复制到剪贴板')).catch(() => toast('复制失败，请手动选择'));
    } else toast('当前环境不支持复制');
  };
  const dl = document.createElement('button');
  dl.className = 'btn';
  dl.textContent = '重新下载';
  dl.onclick = () => {
    const val = $('#mText textarea').value;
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
