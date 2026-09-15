// ====== assess.js · 自动学习进度评估 + 教练点评（对话驱动，雷达实时更新） ======
// 目标：不再让用户手动「填学没学完」。
// 教练对话 / 主题苏格拉底对话结束后，用已配置的大模型判断掌握度并写进八域课程地图同一份 progress，
// 同时生成一句教练点评填充「实时学习反馈」面板的 AI 点评区——这两个输出合并为「一次」LLM 调用，
// 避免每条消息既评雷达又单独生成点评造成的重复推理（省 token / 省延迟）。
// 安全策略：只升档、不降档（AI 误判最多是多记了"会"，绝不会把已会标成"不会"）。
import { DOMAINS, STATUS } from './data.js?v=2026091429';
import { callLLMStream } from './coach.js?v=2026091429';
import { callParams, isReady } from './config.js?v=2026091429';
import { progress, getCoachLog } from './store.js?v=2026091429';
import { markStatus } from './render.js?v=2026091429';
import { toast } from './ui.js?v=2026091429';
import { analyze, setAISummary, setAIPending } from './insight.js?v=2026091429';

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

// 全局转录：用于"无具体对话上下文"时的综合评估（导入 / 笔记变更 / 首屏）
function globalTranscript() {
  const cl = getCoachLog().slice(-24).map(m => (m.role === 'u' ? '我' : '教练') + '：' + m.x).join('\n');
  return cl;
}

// 只升档：新等级比当前高才更新（AI 误判不会把已会标成不会，最多多记一点"会"）
function applyUpgrade(tid, lv) {
  const cur = progress[tid] || 'todo';
  if (!(lv in RANK) || RANK[lv] <= RANK[cur]) return;
  markStatus(tid, lv);                                    // 内部 save() + 更新雷达/地图徽章/进度环
  const m = topicMeta(tid);
  toast(`🤖 AI 评估：${tid} ${m.t.name} → ${STATUS[lv]}（雷达已实时更新）`);
}

/* ---------- 单次合成：雷达 level + 一句教练点评（合并原 assess 与 AI 点评两次调用） ---------- */
async function assessProgress(opts) {
  opts = opts || {};
  const isCoach = !!opts.isCoach;
  const tid = opts.tid || null;
  const transcript = opts.transcript || globalTranscript();
  if (!transcript) return;                                // 没对话就不烧 LLM
  if (!throttle(isCoach ? 'coach' : 't:' + (tid || 'x'), 15000)) return;
  const a = analyze();
  const goodTop = a.good.slice(0, 3).map(x => `${x.t.id} ${x.t.name}`).join('、');
  const weakTop = a.weak.slice(0, 4).map(x => `${x.t.id} ${x.t.name}`).join('、');
  let topicHint;
  if (isCoach) {
    // 优化：不再每条教练轮重发全部 34 主题列表（原 ~651 token/轮）。
    // 改为只发「薄弱区(前10) + 已学(前4)」候选子集，模型优先从中选 tid；涉及其他主题仍可返回其 id（格式 xxx-yyy）。
    const cand = a.weak.slice(0, 10).concat(a.good.slice(0, 4)).map(x => `${x.t.id} ${x.t.name}`).join('、');
    topicHint = `候选主题（优先从下列选最相关 tid；都不相关填 null；若对话明确涉及其他主题也可返回其 tid 如 xxx-yyy）：${cand || '（暂无，填 null）'}`;
  } else if (tid) {
    const m = topicMeta(tid);
    topicHint = `本主题固定为 ${tid} ${m ? m.t.name : ''}，只判断该主题 level，tid 固定填 "${tid}"`;
  } else {
    topicHint = '无法定位具体主题';
  }
  const sys = `你是 FDE 学习教练兼进度评估器。根据对话判断学员掌握度，并写一句教练点评。
${topicHint}
只输出一个 JSON：{"tid":"主题id或null","level":"ok|mid|todo|unknown","note":"一句中文点评(≤45字)"}
note 写法：结合学员整体状态——已扎实[${goodTop || '暂无'}] / 薄弱[${weakTop || '暂无'}]——说清"哪里学得好、哪里待补"，像真人教练，鼓励但不灌水。
只输出 JSON，不要其他内容。`;
  let acc = '';
  try {
    acc = await callLLMStream({ ...callParams(), sys, msgs: [{ role: 'user', content: transcript }], maxTokens: 160, temperature: 0 });
  } catch (e) { return; }
  const j = extractJson(acc);
  if (!j) return;
  if (j.level && j.level !== 'unknown' && (!isCoach || j.tid)) {
    const t = isCoach ? j.tid : tid;
    if (t && ALL_TIDS.has(t)) applyUpgrade(t, j.level);   // 更新雷达（只升不降）
  }
  if (j.note) setAISummary(j.note.trim());                // 填充反馈面板 AI 点评
}

/* ---------- 防抖调度：一轮对话（多次消息）只合成一次，省 token ---------- */
let synTimer = null;
export function scheduleSynthesis(opts) {
  clearTimeout(synTimer);
  synTimer = setTimeout(() => runSynthesisNow(opts), 4000);
}
// 立即合成（手动「重新点评」/ 首屏）
export async function runSynthesisNow(opts) {
  if (!isReady()) {
    setAISummary('⚙️ 未配置模型。点「⚙️ 模型设置」填好 Key 后，这里会生成针对你进度的教练点评（哪里学得好、哪里还薄弱、下一步怎么补）。');
    return;
  }
  setAIPending(true);
  try { await assessProgress(opts); }
  catch (e) { setAISummary('（教练点评生成失败，稍后点「重新点评」重试）'); }
  finally { setAIPending(false); }
}
