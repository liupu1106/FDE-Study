// ====== voice.js · 语音能力（浏览器原生 Web Speech + 可选 Whisper API） ======
// 纠错复用全局模型配置（config.js 的 callParams / isReady），由调用方注入 correctFn，
// 避免 voice.js 反向 import coach.js 造成循环依赖。
import { toast } from './ui.js?v=2026091210';
import { callParams, isReady, getSttCorrect, getSttCfg } from './config.js?v=2026091210';

// 语音识别纠错系统提示：只改同音/近音错别字与标点，保留原意与专业术语，不扩写不回答
const CORRECT_SYS = `你是语音识别纠错器。用户刚用语音输入了一段话（以中文为主，可能夹杂英文专业术语，如 FDE、MCP、API、Agent、Anthropic、部署、评估、prompt、token）。
请严格按以下规则处理：
1. 仅修正同音字、近音字、明显听写错误，以及标点/断句问题；不要改写句式、不要改变语气、不要扩写、不要回答内容里的问题。
2. 原始专业术语（含英文与缩写）一律原样保留，不要翻译、不要汉化（例如 MCP 不要改成"美c"，API 不要改成"阿皮"，FDE 不要改成"爱迪"）。
3. 如果原文已经正确，则原样返回，不要画蛇添足。
只输出修正后的文本本身，不要加任何解释或前缀。`;

// 文字转语音（朗读）
export function tts(text) {
  if (!('speechSynthesis' in window)) {
    toast('当前浏览器不支持朗读（建议 Chrome / Edge）');
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN';
  u.rate = 1;
  speechSynthesis.speak(u);
}

// 共享：语义纠错（需调用方注入 correctFn，且全局已配模型，且开关开启）
async function runCorrect(raw, correctFn) {
  if (correctFn && getSttCorrect() && isReady()) {
    toast('🎙️ 语音识别校正中…');
    try {
      const fixed = await correctFn({ ...callParams(), sys: CORRECT_SYS, msgs: [{ role: 'user', content: raw }] });
      return (fixed && fixed.trim()) ? fixed.trim() : raw;
    } catch (e) {
      toast('语音校正失败，已用原始识别结果');
      return raw;
    }
  }
  return raw;
}

// 录音状态（Whisper 路径用，支持点击再次停止）
let ws = null;

// 统一入口：根据全局配置选择引擎。
//   onResult(最终文本) 回调；btn 可选，录音期间加 .recording；correctFn 可选（语义纠错）；
//   opts: { lang, liveEl, provider, model, base } —— liveEl 用于实时显示中间字。
export function startSTT(onResult, btn, correctFn, opts = {}) {
  const sc = getSttCfg();
  const provider = opts.provider || sc.provider;
  if (provider === 'whisper' && isReady()) return startWhisper(onResult, btn, correctFn, opts, sc);
  return startBrowser(onResult, btn, correctFn, opts, sc);
}

// ===== Whisper API（真·中英混合识别，OpenAI 兼容 /v1/audio/transcriptions） =====
async function startWhisper(onResult, btn, correctFn, opts, sc) {
  if (ws) { try { ws.rec.stop(); } catch (e) {} return; }   // 再次点击 = 停止并转写
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { toast('无法访问麦克风：' + e.message); return; }

  const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm')) ? 'audio/webm' : 'audio/mp4';
  let rec;
  try { rec = new MediaRecorder(stream, { mimeType: mime }); }
  catch (e) { stream.getTracks().forEach(t => t.stop()); toast('当前浏览器不支持录音：' + e.message); return; }

  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    if (btn) btn.classList.remove('recording');
    ws = null;
    if (!chunks.length) { toast('未录到声音'); return; }
    toast('🎙️ Whisper 转写中…');
    const cp = callParams();
    const base = (sc.base || cp.base || '').replace(/\/$/, '');
    const key = cp.key;
    const model = opts.model || sc.model || 'whisper-1';
    if (!base) { toast('未配置 Whisper Base URL（在「⚙️ 模型设置 → 语音识别」里填，或沿用上方 Base）'); return; }
    const fd = new FormData();
    fd.append('file', new Blob(chunks, { type: mime }), 'audio.webm');
    fd.append('model', model);
    fd.append('response_format', 'json');
    try {
      const res = await fetch(base + '/v1/audio/transcriptions', { method: 'POST', headers: { 'authorization': 'Bearer ' + key }, body: fd });
      if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error('HTTP ' + res.status + ' ' + t.slice(0, 200)); }
      const data = await res.json();
      const raw = (data.text || '').trim();
      if (!raw) { toast('Whisper 未返回文本'); return; }
      const fixed = await runCorrect(raw, correctFn);
      onResult(fixed);
    } catch (e) {
      toast('Whisper 转写失败：' + e.message + (/CORS|Failed to fetch|load failed/i.test(e.message) ? '（多半跨域被拦，用本页「本地代理」把 Base 改为 http://localhost:8787）' : ''));
    }
  };
  rec.start();
  ws = { rec, stream };
  if (btn) btn.classList.add('recording');
  // 安全上限：最长 2 分钟自动停止
  setTimeout(() => { if (ws && ws.rec && ws.rec.state === 'recording') { try { ws.rec.stop(); } catch (e) {} } }, 120000);
}

// ===== 浏览器内置 Web Speech（免费；支持中/英切换 + 实时中间字） =====
function startBrowser(onResult, btn, correctFn, opts, sc) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('当前浏览器不支持语音输入（建议 Chrome / Edge）'); return; }
  const r = new SR();
  r.lang = opts.lang || sc.lang || 'zh-CN';
  r.interimResults = true;          // 方案3：实时中间字
  r.maxAlternatives = 1;
  r.continuous = false;
  const liveEl = opts.liveEl || null;
  let finalBuf = '';
  let finished = false;
  const stop = () => { if (btn) btn.classList.remove('recording'); if (liveEl) liveEl.classList.remove('show'); };
  const finish = async txt => {
    if (finished) return; finished = true;
    stop();
    const fixed = await runCorrect((txt || '').trim(), correctFn);
    onResult(fixed);
  };
  r.onstart = () => { if (btn) btn.classList.add('recording'); if (liveEl) { liveEl.classList.add('show'); liveEl.textContent = '聆听中…'; } };
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) finalBuf += res[0].transcript;
      else interim += res[0].transcript;
    }
    if (liveEl) liveEl.textContent = (finalBuf + interim) || '聆听中…';
  };
  r.onerror = e => { stop(); if (e.error !== 'no-speech' && e.error !== 'aborted') toast('语音识别错误：' + e.error); };
  r.onend = () => { if (finalBuf.trim()) finish(finalBuf); else stop(); };
  r.start();
}
