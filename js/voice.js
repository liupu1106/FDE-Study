// ====== voice.js · 语音能力（浏览器原生 Web Speech，免费、无依赖） ======
import { toast } from './ui.js?v=2026091122';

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

// 语音转文字（识别），结果通过 onResult 回调；btn 可选，传入则录音期间加 .recording 视觉
export function startSTT(onResult, btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    toast('当前浏览器不支持语音输入（建议 Chrome / Edge）');
    return;
  }
  const r = new SR();
  r.lang = 'zh-CN';
  r.interimResults = false;
  r.maxAlternatives = 1;
  const stop = () => { if (btn) btn.classList.remove('recording'); };
  r.onstart = () => { if (btn) btn.classList.add('recording'); };
  r.onresult = e => { stop(); if (onResult) onResult(e.results[0][0].transcript); };
  r.onerror = e => { stop(); toast('语音识别错误：' + e.error); };
  r.onend = stop;
  r.start();
}
