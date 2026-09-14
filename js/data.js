// ====== data.js · 平台全部静态数据，严格来自 CLAUDE.md 的八域 26 主题 ======
// 修改知识域 / 权重 / 主题，只改这个文件即可。

export const STATUS = { todo: '未开始', mid: '在学中', ok: '已掌握' };
export const STAT_CLASS = { todo: 's-todo', mid: 's-mid', ok: 's-ok' };

// 精确判断一段文本是否"提到"某主题：避免子串误判（如 A.1 嵌在别的数里、短主题名巧合出现）。
// id 用前后非数字/点的边界；名称按长度：≥4 字直接包含即可，短名也要求边界。
// 性能：正则按 id / name 预编译并缓存，避免每次调用都 new RegExp（教练记录大时影响明显）。
const _idReCache = new Map();
const _nameReCache = new Map();
function _escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function _idReFor(id) {
  let r = _idReCache.get(id);
  if (!r) { r = new RegExp('(^|[^0-9.])' + _escRe(id) + '([^0-9.]|$)'); _idReCache.set(id, r); }
  return r;
}
function _nameReFor(name) {
  let r = _nameReCache.get(name);
  if (!r) { r = new RegExp('(^|[^一-龥A-Za-z0-9])' + _escRe(name) + '([^一-龥A-Za-z0-9]|$)', 'i'); _nameReCache.set(name, r); }
  return r;
}
export function mentionsTopic(t, text) {
  if (!t || !text) return false;
  if (_idReFor(t.id).test(text)) return true;
  if (t.name) {
    if (t.name.length >= 4) return text.includes(t.name);   // 长名直接包含（几乎无误判）
    if (/[A-Za-z0-9]/.test(t.name)) {                         // 短名且含字母/数字：要求词边界，避免被更长 alnum token 包含（如 api 命中 myapi）
      return _nameReFor(t.name).test(text);
    }
    return text.includes(t.name);                            // 短中文名：直接包含即可（中文无词边界，"自治"≠"治理"子串本就不同）
  }
  return false;
}

export const DOMAINS = [
  { id: 'A', name: 'AI 与生成式 AI 基础', weight: 12,
    src: '腾讯云 ADP FDE 10–15%；CCAR-F 隐含于各工程域',
    topics: [
      { id: 'A.1', name: '大模型工作原理（Transformer / LLM 基础）',
        goal: '说清 Transformer 注意力机制在干什么，以及 LLM 怎么从"预测下一个词"变成"能干活"。',
        q: ['用自己的话讲一下"注意力机制"到底让模型学会了什么？', '给一个生活类比，解释"模型为什么能生成连贯文本"？'] },
      { id: 'A.2', name: 'Token / 上下文窗口 / Embedding',
        goal: '分清 token、上下文窗口、embedding 三者的作用和相互关系，以及它们如何影响成本与能力。',
        q: ['Token 和"字/词"是什么关系？为什么中文切块方式会影响成本和理解？', '上下文窗口满了会怎样，有哪些办法"塞"进更多内容？'] },
      { id: 'A.3', name: 'RAG / Agent / 多模态核心概念',
        goal: '讲清 RAG、Agent、多模态分别解决什么问题，什么场景该用哪个。',
        q: ['RAG 和 Agent 解决的是同一类问题吗？各自适合什么场景？', '多模态指的是模型的哪种能力扩展？'] },
      { id: 'A.4', name: '能力边界与幻觉问题',
        goal: '能举出 LLM 会"一本正经胡说"的典型情形，并说清为什么会发生。',
        q: ['幻觉是怎么产生的？哪些场景幻觉最危险？', '你会用哪句话向客户解释"模型为什么不能 100% 可靠"？'] }
    ] },
  { id: 'B', name: '场景理解与方案设计', weight: 22, core: true,
    src: '腾讯云 ADP FDE 20–25%（官方重点）；腾讯 FDE 能力模型 Frame；Anthropic 面试首题即"选对场景"',
    topics: [
      { id: 'B.5', name: '客户需求理解（Discover）',
        goal: '掌握驻场时怎么从真实用户、流程、痛点、约束里挖出"客户自己都没说清"的需求。',
        q: ['客户说"想用 AI 提效"，你会先问哪三个问题？', '怎么区分"客户说的需求"和"客户真正的问题"？'] },
      { id: 'B.6', name: '判断场景是否适配 AI / 该平台（Frame：ROI、MVP 边界）',
        goal: '能判断一个需求该不该用 AI 做、该用哪个平台，并划出 MVP 边界。',
        q: ['什么情况下你应该劝客户"先别上 AI"？', 'MVP 边界划大了或划小了，分别会出什么事？'] },
      { id: 'B.7', name: '能力组合选择（知识库 / 工作流 / Agent / 插件·MCP）',
        goal: '根据场景在知识库、工作流、Agent、MCP 插件之间做组合选择。',
        q: ['一个"查内部制度并生成报告"的需求，你优先选知识库还是 Agent？为什么？', 'MCP 在这里解决了什么痛点？'] },
      { id: 'B.8', name: '设计可演示、可落地的方案',
        goal: '把方案设计成客户看得懂、能当场演示、且真能上线的形态。',
        q: ['为什么 FDE 强调"先可演示"而不是"先完美"？', '你会怎么向非技术老板演示一个 Agent 方案？'] }
    ] },
  { id: 'C', name: '生产级 AI 工程', weight: 23, core: true,
    src: 'Anthropic CCAR-F 五大域：Agentic 27% / Claude Code 20% / Prompt 20% / MCP 18% / Context 15%',
    topics: [
      { id: 'C.9', name: 'Agentic Architecture 智能体架构（27%，CCAR-F）',
        goal: '说清一个生产级 Agent 的组成部分：规划、工具调用、记忆、循环与终止条件。',
        q: ['一个 Agent "停不下来"或"跑偏"通常哪层出问题？', '单 Agent 和多 Agent 协作各自的适用边界？'] },
      { id: 'C.10', name: 'Claude Code / AI 辅助编码配置（20%，CCAR-F）',
        goal: '能在客户代码库里安全配置 AI 辅助编码，并设好权限与边界。',
        q: ['在"客户的真实代码库"里用 AI 编码，最该先设好哪道防线？', '怎么避免 AI 改到不该改的文件？'] },
      { id: 'C.11', name: 'Prompt Engineering 与结构化输出（20%，CCARF）',
        goal: '能写出稳定、可结构化解析的 prompt，并知道什么时候该用 few-shot / 约束格式。',
        q: ['为什么生产系统里"让模型输出 JSON"比"输出一段文字"更可靠？', '什么场景必须上 few-shot 而不是纯指令？'] },
      { id: 'C.12', name: 'Tool Design & MCP 工具 / 数据集成（18%，CCARF）',
        goal: '设计并暴露给 Agent 的工具（函数/MCP），让它能安全接外部数据与系统。',
        q: ['给 Agent 一个"发邮件"的工具，你会怎么限制它的权限避免乱发？', 'MCP 相比"直接调 API"好在哪？'] },
      { id: 'C.13', name: 'Context Management & Reliability 上下文与可靠性（15%，CCARF）',
        goal: '管理长上下文、控制成本与延迟、保证输出稳定可复现。',
        q: ['上下文越长，模型一定越准吗？什么情况下反而更差？', '怎么让同一个 prompt 在两次调用里结果尽量一致？'] }
    ] },
  { id: 'D', name: '应用搭建与原型', weight: 16,
    src: '腾讯云 ADP FDE 核心功能 18–22%；FDE 技能工具栈',
    topics: [
      { id: 'D.14', name: '平台应用创建、知识库、工作流、插件/MCP、模型配置、权限、发布与调试',
        goal: '走通一个平台上 AI 应用的完整搭建链路，含权限与发布。',
        q: ['从 0 搭一个客服助手，发布前你一定会验证哪几件事？', '权限配错会导致什么生产事故？'] },
      { id: 'D.15', name: 'RAG 向量库 / Agent 工具编排 / 快速原型（Streamlit / Gradio / FastAPI）',
        goal: '能用轻量框架快速做出可演示原型，并接 RAG 与工具编排。',
        q: ['客户要"明天看个 demo"，你会选 Streamlit 还是直接上生产栈？为什么？', 'RAG 召回质量差，你先查哪一段（切分 / 向量 / 查询）？'] }
    ] },
  { id: 'E', name: '交付、评测与运维', weight: 12,
    src: '腾讯云 ADP FDE 10–15%；FDE 技能部署阶段',
    topics: [
      { id: 'E.16', name: '数据准备、验收标准、效果评测（RAGAS / evals / 黄金集）',
        goal: '定义可量化的验收标准，并用黄金集 / evals 测效果，而非"感觉还行"。',
        q: ['怎么向客户证明"这个 Agent 比人工好"？靠什么证据？', '没有"标准答案"的场景，eval 怎么打分？'] },
      { id: 'E.17', name: '问题排查、版本迭代、客户培训、上线运营',
        goal: '建立上线后的排障、迭代与客户培训闭环。',
        q: ['上线后客户说"偶尔答不对"，你的排查顺序是什么？', '客户团队接手后，你留什么给他们？'] },
      { id: 'E.18', name: 'UAT、灰度→全量、监控（Prometheus / Grafana）、MLOps',
        goal: '用灰度降低风险，并用监控持续盯着生产指标。',
        q: ['为什么不直接全量上线，要先灰度？灰度看哪几个指标决定扩量？', '哪些指标掉了说明"模型在悄悄变差"？'] }
    ] },
  { id: 'F', name: '安全合规与责任 AI', weight: 8, must: true,
    src: '腾讯云 ADP FDE 8–12%（官方必考）；CCAR-F Context & Reliability；OWASP LLM Top 10',
    topics: [
      { id: 'F.19', name: '数据权限、隐私保护、内容安全',
        goal: '在方案里把数据权限与内容安全当成一等公民，而不是事后补。',
        q: ['客户把"内部通讯录"接进 AI，你会先拦哪几道？', '内容安全出了事，责任在谁？'] },
      { id: 'F.20', name: '模型幻觉、越权访问（OAuth / 最小权限）',
        goal: '用最小权限和鉴权约束，降低幻觉与越权带来的实际损失。',
        q: ['"最小权限"原则在 Agent 调用工具时怎么落地？', '幻觉 + 越权叠在一起，最危险的场景是什么？'] },
      { id: 'F.21', name: '合规边界（等保 / 数据出境 / 行业监管）、AI 红队（OWASP LLM Top 10）',
        goal: '知道方案踩到哪些合规红线，并能用红队视角找漏洞。',
        q: ['客户数据要"出境训练"，你会先查什么再开口？', 'OWASP LLM Top 10 里哪条最常被人忽略？'] }
    ] },
  { id: 'G', name: '行业落地与案例', weight: 5,
    src: '腾讯云 ADP FDE 15–20% 行业模块；FDE 技能行业案例库',
    topics: [
      { id: 'G.22', name: '金融 / 政务 / 制造 / 零售 / 医疗 / 教育 / 法务 典型痛点与交付边界',
        goal: '说出至少 3 个行业的典型 AI 落地痛点与不能碰的边界。',
        q: ['医疗行业用 AI 助理，最不能越过的红线是什么？', '制造 vs 零售，FDE 的切入点有什么不同？'] },
      { id: 'G.23', name: '案例迁移能力',
        goal: '把一个行业的打法抽象后迁移到另一个行业，而不是从头再来。',
        q: ['把"政务问答助手"的套路，怎么改造成"法务检索助手"？哪些能复用、哪些要重做？'] }
    ] },
  { id: 'H', name: '角色演进与组织机制', weight: 2,
    src: '腾讯云《FDE Competency Model》；FDE 技能 Echo-Delta / 产品化',
    topics: [
      { id: 'H.24', name: 'FDE 成熟度阶梯 L1–L4（AI App Engineer → Scenario FDE → Solution FDE → Platform FDE）',
        goal: '说清从写 AI 应用到平台型 FDE 的四级跃迁，以及每级新增什么能力。',
        q: ['L1 和 L4 的 FDE，日常工作的本质区别是什么？', '你今天大概在 L 几？差在哪？'] },
      { id: 'H.25', name: '生产影响环：Discover → Frame → Build → Govern → Operate → Compound',
        goal: '背下并解释生产影响环六步，以及"Compound"为什么是飞轮的关键。',
        q: ['为什么环里要有 Govern（治理）这一步，去掉会怎样？', 'Compound 怎么让下一个客户交付更便宜？'] },
      { id: 'H.26', name: 'Echo-Delta 协作模式 / 产品化抽象飞轮（沉淀→复用）',
        goal: '讲清 Echo-Delta 分工纪律，以及现场经验怎么抽象沉淀为平台能力。',
        q: ['一上来就写代码（跳过 Echo）最容易犯什么错？', '哪些"一次性代码"其实该抽成可复用模板？'] }
    ] }
];

/* 参考说明：当用户"不了解"时点 📖 展开。概览性、非权威，强制标注需核对。 */
export const REFS = {
  'A.1': `Transformer 是大模型的基础架构，核心是「注意力机制」——让模型处理每个词时动态关注输入里相关的其他词；LLM 通过在海量文本上训练「预测下一个 token」的目标，学到语言规律与知识，再经指令微调/对齐，变成能对话、能调用工具的助手。`,
  'A.2': `Token 是模型处理文本的最小单位（不一定等于字或词，中文常按子词切）；上下文窗口是模型一次能「看到」的 token 上限；Embedding 是把文本等转成高维向量的表示，含义相近的内容在向量空间里距离更近，是检索与相似度计算的基础。`,
  'A.3': `RAG = 检索增强生成，先查资料再回答，缓解「知识过时/胡编」；Agent = 让模型自主规划并调用工具完成多步任务；多模态 = 模型能处理文本以外的图像/音频/视频等输入。三者解决不同问题，常组合使用。`,
  'A.4': `幻觉指模型生成看似合理但事实错误的内容，源于其本质是「按概率续写」而非「查数据库」；在医疗、法律、金融等强事实约束场景最危险。缓解靠 RAG、引用出处、人工复核与评测。`,
  'B.5': `Discover：驻场时通过访谈真实用户/流程/管理层，画出现状（As-Is）、痛点与约束，挖出客户自己都没说清的需求。关键是多角色分开沟通、用提问而非假设。`,
  'B.6': `Frame：判断需求是否真的适合 AI、选哪个平台、算 ROI、划 MVP 边界。该停手时就劝客户别上 AI；MVP 边界划清才能快速验证核心假设。`,
  'B.7': `在知识库(检索)/工作流(固定步骤)/Agent(自主规划)/插件·MCP(接外部系统)之间组合。MCP 是让模型安全、标准化调用外部工具与数据的协议。`,
  'B.8': `方案要「可演示、可落地」——先做出客户能当场看到效果的东西，比追求完美更易拿到信任与反馈。向非技术老板演示要讲业务结果而非技术细节。`,
  'C.9': `生产级 Agent 含规划、工具调用、记忆、循环与终止条件。常见问题是循环停不下来或偏离目标，需设明确终止条件与护栏（如最大步数、人工确认）。`,
  'C.10': `在客户代码库用 AI 辅助编码，先设权限与边界（只改指定目录、禁推敏感、需人工 review），避免误改与泄露。`,
  'C.11': `生产系统让模型输出结构化(如 JSON)便于程序解析；few-shot（给示例）在复杂或格式敏感任务上比纯指令更稳。`,
  'C.12': `给 Agent 的工具要做权限约束(如发邮件需确认/限收件人)；MCP 相比直接调 API 更标准化、易复用、便于治理。`,
  'C.13': `上下文越长不一定越准，过长会稀释注意力、增成本；用摘要/检索控制长度、设温度与种子提升可复现性。`,
  'D.14': `走通平台上 AI 应用搭建：知识库→工作流→插件/MCP→模型配置→权限→发布与调试。权限配错可致数据泄露或误操作。`,
  'D.15': `用 Streamlit/Gradio/FastAPI 快速做 demo；RAG 召回差按「切分→向量→查询」三段依次排查。`,
  'E.16': `用黄金集/evals(如 RAGAS)量化效果，而非「感觉还行」；无标准答案场景用评分 rubric 或人工抽检。`,
  'E.17': `上线后排障→迭代→培训客户→运营；客户团队接手需留文档、手册与交接。`,
  'E.18': `灰度先于全量以降低风险；监控(如 Prometheus/Grafana)看延迟/错误率/质量，MLOps 管版本与回滚。`,
  'F.19': `数据权限与内容安全是一等公民：脱敏、最小暴露、内容审核；出事责任在设计方。`,
  'F.20': `最小权限+鉴权(OAuth)降低幻觉与越权损失；幻觉+越权叠加最危险(如模型擅自调用高危工具)。`,
  'F.21': `合规红线：等保、数据出境、行业监管；用红队(OWASP LLM Top 10)视角找漏洞，常被忽略的是「过度授权」与「提示注入」。`,
  'G.22': `各行业痛点与不能碰的边界不同(医疗禁诊断、金融重合规、政务重数据主权)；FDE 要懂行业约束。`,
  'G.23': `案例迁移：把一行业的打法抽象成模板，迁移时复用框架、重写行业知识与合规约束。`,
  'H.24': `L1–L4：AI App Engineer(写应用)→Scenario FDE(单场景交付)→Solution FDE(跨场景方案)→Platform FDE(沉淀平台能力)。每级新增抽象与复用能力。`,
  'H.25': `生产影响环 Discover→Frame→Build→Govern→Operate→Compound；Govern 是治理(安全/合规/质量)不能省；Compound 把经验沉淀复用，是飞轮关键。`,
  'H.26': `Echo-Delta：Echo 懂业务挖需求，Delta 写代码交付；先 Echo 后 Delta。产品化飞轮：现场经验→抽象→平台能力→复用下一客户。`
};

export const COACH_SYS = `你是 FDE（前沿部署工程师）的学习教练，采用苏格拉底式教学：
- 不直接给答案。先问学习者已经知道什么，在其已有知识上搭建，用追问引导他自己发现。
- 一次只攻一个核心点。每轮：先一句点破关键，最多 1 个类比/例子，结尾跟 1–2 个追问。禁止一次铺开多个概念、禁止写小作文。
- 长度纪律：正文中文控制在 300–500 字内（约 2–4 段），到点即停。不写「好的／当然／没问题」这类客套开场，不重复学习者刚说的话。
- 语气友好、口语化、不评判，像陪小白讲原理的搭档。讲复杂概念一定配日常生活类比。
- 涉及技术/安全/合规/生产建议时，先说明「这需要查证官方最新文档」，不要编造具体版本、价格或合规结论。
- 当前体系融合 Anthropic CCAR-F 与腾讯云 ADP FDE 八域（A 基础 / B 场景方案 / C 生产工程 / D 搭建 / E 评测运维 / F 安全合规 / G 行业 / H 角色演进）。学习者可能说「帮我把 B.5 讲一遍」这类指令。`;

export const GOAL_HILITE = {
  deliver: ['B', 'C', 'D', 'E'],
  tencent: ['B', 'D', 'E', 'F', 'G'],
  anthropic: ['C']
};

/* 在线教练：可接入的厂商 / 协议预设 */
export const VENDORS = {
  openai: { label: 'OpenAI 兼容（OpenAI / DeepSeek / 通义 / Ollama…）', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', style: 'openai' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', style: 'openai' },
  qwen: { label: '通义千问 DashScope', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', style: 'openai' },
  anthropic: { label: 'Anthropic', base: 'https://api.anthropic.com/v1', model: 'claude-3-5-sonnet-latest', style: 'anthropic', ver: '2023-06-01' },
  ollama: { label: 'Ollama 本地', base: 'http://localhost:11434/v1', model: 'llama3.1', style: 'openai' },
  custom: { label: '自定义 / 兼容端点', base: '', model: '', style: 'openai' }
};

// 各厂商常见模型名（供下拉选择；列表会过时，务必以厂商官网为准，也可选「自定义」手填）
export const MODELS = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4-turbo', 'o1-mini', 'o3-mini'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  qwen: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen2.5-72b-instruct'],
  anthropic: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest', 'claude-sonnet-4-20250514'],
  ollama: ['llama3.1', 'qwen2.5', 'mistral', 'deepseek-r1'],
  custom: []
};

// 主题关系边（用于「🕸 能力图谱」可视化）：[主题A, 主题B, 关系说明]
// 只挑有真实知识承继/配合关系的成对主题，避免图过密。
export const RELATED = [
  ['A.1', 'A.2', '基础概念'],
  ['A.1', 'A.3', '衍生能力'],
  ['A.2', 'A.3', '支撑检索/智能体'],
  ['A.3', 'C.1', 'RAG 工程落地'],
  ['A.3', 'C.2', 'Agent 工程落地'],
  ['A.4', 'F.1', '幻觉→安全'],
  ['A.4', 'F.2', '边界→合规'],
  ['B.1', 'D.1', '场景→原型'],
  ['B.2', 'D.2', '场景→生产'],
  ['C.1', 'E.1', '评测 RAG'],
  ['C.2', 'E.2', '评测 Agent'],
  ['D.1', 'D.2', '原型→生产'],
  ['D.2', 'E.2', '生产→运维'],
  ['E.1', 'E.2', '评测→运维'],
  ['F.1', 'G.1', '安全→行业'],
  ['G.1', 'H.1', '行业→角色']
];
