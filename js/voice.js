// ====== voice.js · 语音能力（浏览器原生 Web Speech + 可选 Whisper API） ======
// 纠错复用全局模型配置（config.js 的 callParams / isReady），由调用方注入 correctFn，
// 避免 voice.js 反向 import coach.js 造成循环依赖。
import { toast } from './ui.js?v=2026091382';
import { callParams, isReady, getSttMode, getSttCfg } from './config.js?v=2026091382';
import { localCorrect } from './correct.js?v=2026091382';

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

// 共享：语义纠错（两阶段，先本地秒回，AI 精修后台跑）
// 入参 correctFn：大模型调用（与教练同签名，但支持 maxTokens/temperature/signal）。
// 入参 onRefine：AI 精修完成后回调（用更准的结果原地替换），由调用方实现「不重复追加」。
// 返回：本地纠错结果（立即给输入框，零等待）。
function runCorrect(raw, correctFn, onRefine) {
  const local = localCorrect(raw);
  const mode = getSttMode();
  if (mode === 'off') return raw;            // 完全关闭纠错
  if (mode === 'local' || !correctFn || !isReady()) return local;  // 仅本地 / 未配模型 → 直接本地结果
  // local+ai：本地词典已修正（local !== raw）则直接用本地结果，省一次 AI 调用；
  // 仅当本地词典未命中（local === raw，说明有未知错词）才后台 AI 精修（E1 省 token）
  if (local !== raw) return local;
  // local+ai：后台 AI 精修，不阻塞
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 8000);   // 8s 熔断，超时保留本地结果
  (async () => {
    try {
      const fixed = await correctFn({
        ...callParams(),
        sys: CORRECT_SYS,
        msgs: [{ role: 'user', content: raw }],
        maxTokens: Math.min(Math.ceil(raw.length * 1.3) + 24, 400),  // 纠错输出≈同长，收紧上限加速
        temperature: 0,                                            // 确定性，少啰嗦
        signal: ctrl.signal
      });
      const out = (fixed && fixed.trim()) ? fixed.trim() : raw;
      if (out !== local && onRefine) onRefine(out);
    } catch (e) { /* 保持本地结果，不提示 */ }
    finally { clearTimeout(to); }
  })();
  return local;
}

// 录音状态（Whisper 路径用，支持点击再次停止）
let ws = null;

// 统一入口：根据全局配置选择引擎。
//   onResult(最终文本) 回调；btn 可选，录音期间加 .recording；correctFn 可选（语义纠错）；
//   opts: { lang, liveEl, provider, model, base } —— liveEl 用于实时显示中间字。
export function startSTT(onResult, btn, correctFn, opts = {}) {
  const sc = getSttCfg();
  const provider = opts.provider || sc.provider;
  if (provider === 'dashscope') return startDashscope(onResult, btn, correctFn, opts, sc); // 中文引擎走 Railway 代理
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
      const fixed = await runCorrect(raw, correctFn, opts.onRefine);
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
    const fixed = await runCorrect((txt || '').trim(), correctFn, opts.onRefine);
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

// ===== DashScope 中文引擎（经 Railway /api/asr 代理：解决浏览器 Blob 无法直传 DashScope 的问题） =====
// 浏览器录音 → base64 → POST 同源 Railway /api/asr（带上 DashScope Key + 模型）→ server 暂存音频并暴露公网 URL
// → DashScope 异步转写 → 轮询 → 返回文本。中文 CER 1.95%~3.76%、22 方言，质量远强于 whisper-1。
async function startDashscope(onResult, btn, correctFn, opts, sc) {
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
    toast('🎙️ DashScope 转写中…');
    try {
      const blob = new Blob(chunks, { type: mime });
      const b64 = await blobToBase64(blob);
      const base = (sc.base || '').replace(/\/$/, '');
      const res = await fetch(base + '/api/asr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          audio: b64,
          model: opts.model || sc.model || 'paraformer-v2',
          key: sc.key
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
      const raw = (data.text || '').trim();
      if (!raw) { toast('DashScope 未返回文本'); return; }
      const fixed = await runCorrect(raw, correctFn, opts.onRefine);
      onResult(fixed);
    } catch (e) {
      toast('DashScope 转写失败：' + e.message + (/CORS|Failed to fetch|load failed/i.test(e.message) ? '（跨域被拦，确认 ASR 代理地址就是你的 Railway server URL）' : ''));
    }
  };
  rec.start();
  ws = { rec, stream };
  if (btn) btn.classList.add('recording');
  setTimeout(() => { if (ws && ws.rec && ws.rec.state === 'recording') { try { ws.rec.stop(); } catch (e) {} } }, 120000);
}

// Blob → dataURL(base64)，用于 POST 给 ASR 代理
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('读取录音失败'));
    r.readAsDataURL(blob);
  });
}
