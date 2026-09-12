// ====== assess.js · 自动学习进度评估（对话驱动，雷达实时更新） ======
// 目标：不再让用户手动「填学没学完」。
// 教练对话 / 主题苏格拉底对话结束后，用已配置的大模型判断学习者对该主题的掌握度，
// 自动写进与八域课程地图同一份 progress，并触发 renderStats() 让顶部「八域能力雷达」实时更新。
// 安全策略：只升档、不降档（AI 误判最多是多记了"会"，绝不会把已会标成"不会"）。
import { DOMAINS, STATUS } from './data.js?v=2026091215';
import { callLLMStream } from './coach.js?v=2026091215';
import { callParams, isReady } from './config.js?v=2026091215';
import { progress } from './store.js?v=2026091215';
import { markStatus } from './render.js?v=2026091215';
import { toast } from './ui.js?v=2026091215';

const RANK = { todo: 1, mid: 2, ok: 3, unknown: 0 };
const ALL_TIDS = new Set(DOMAINS.flatMap(d => d.topics.map(t => t.id)));

function topicMeta(tid) {
  for (const d of DOMAINS) { const t = d.topics.find(x => x.id === tid); if (t) return { d, t }; }
  return null;
}
// 从模型输出里抠出第一个 JSON 对象（容错：模型可能带 ```json``` 或多余文字）
function extractJson(s) {
  if (!s) return null;
  const m = s.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { return null; }
}

// 节流：同一目标最小间隔，避免每条消息都烧一次 LLM
const lastAt = {};
function throttle(key, ms) {
  const now = Date.now();
  if (lastAt[key] && now - lastAt[key] < ms) return false;
  lastAt[key] = now; return true;
}

/* ---------- 主题对话评估（自学模式：已知 tid） ---------- */
export async function assessTopic(tid, transcript) {
  if (!isReady()) return;                                  // 没配模型就不评估，静默跳过
  if (!ALL_TIDS.has(tid)) return;
  if (!throttle('t:' + tid, 15000)) return;                // 每主题 15s 内最多评一次
  const m = topicMeta(tid);
  const sys = `你是 FDE 学习进度评估器。根据学习者与教练的对话，判断学习者对【${tid} ${m.t.name}】的掌握程度。
只输出一个 JSON：{"level":"ok|mid|todo|unknown"}
- ok：学习者能用自己的话讲清核心概念、无明显混淆
- mid：一知半解、需追问才接得上、或只背了术语不会用
- todo：明显不会、概念混淆、答非所问
- unknown：对话与此主题无关或信息不足，无法判断
只输出 JSON，不要其他内容。`;
  let acc = '';
  try {
    acc = await callLLMStream({ ...callParams(), sys, msgs: [{ role: 'user', content: transcript }], maxTokens: 80, temperature: 0 });
  } catch (e) { return; }
  const j = extractJson(acc);
  if (!j || !j.level || j.level === 'unknown') return;
  applyUpgrade(tid, j.level);
}

/* ---------- 教练对话评估（教练模式：先识别在聊哪个主题） ---------- */
export async function assessCoach(transcript) {
  if (!isReady()) return;
  if (!throttle('coach', 20000)) return;                   // 教练对话 20s 内最多评一次
  const list = DOMAINS.flatMap(d => d.topics.map(t => `${t.id} ${t.name}`)).join('；');
  const sys = `你是 FDE 学习进度评估器。根据学习者与教练的对话，判断学习者当前在讨论哪个 FDE 主题、以及其掌握程度。
FDE 全部主题：${list}
只输出一个 JSON：{"tid":"主题id 或 null","level":"ok|mid|todo|unknown"}
- 若对话明显围绕某个主题，给该 tid（涉及多个取最相关的）；若都不是具体主题，tid 为 null
- level：ok 能讲清 / mid 一知半解 / todo 明显不会 / unknown 无法判断
只输出 JSON，不要其他内容。`;
  let acc = '';
  try {
    acc = await callLLMStream({ ...callParams(), sys, msgs: [{ role: 'user', content: transcript }], maxTokens: 120, temperature: 0 });
  } catch (e) { return; }
  const j = extractJson(acc);
  if (!j || !j.tid || !ALL_TIDS.has(j.tid) || j.level === 'unknown') return;
  applyUpgrade(j.tid, j.level);
}

// 只升档：新等级比当前高才更新（AI 误判不会把已会标成不会，最多多记一点"会"）
function applyUpgrade(tid, lv) {
  const cur = progress[tid] || 'todo';
  if (!(lv in RANK) || RANK[lv] <= RANK[cur]) return;
  markStatus(tid, lv);                                    // 内部 save() + 更新雷达/地图徽章/进度环
  const m = topicMeta(tid);
  toast(`🤖 AI 评估：${tid} ${m.t.name} → ${STATUS[lv]}（雷达已实时更新）`);
}
