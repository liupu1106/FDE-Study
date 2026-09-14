// ====== voice.js · 文字转语音（朗读 / TTS） ======
// 浏览器原生 SpeechSynthesis，无需后端、无 Key、无跨域问题。
// 说明：「语音识别（STT）/ 语音纠错」能力已于 2026-09-14 移除——含 /api/asr 代理、DashScope 转写、
// 麦克风录音、本地术语纠错词典，以简化架构并消除长连接被代理掐断（connection closed）的问题。
// 朗读（🔊 读题 / 朗读）作为纯输出能力保留。
import { toast } from './ui.js?v=2026091418';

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
