import type { EchoToolDescriptor } from '@shared/echo'

export type McpToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/** 只挂 Codex 没有的 Echo 领域/记忆/产物工具；web_search/update_plan/ask_user_question/load_skill 由 Codex 原生承担。 */
export const ECHO_MCP_BASE_TOOLS: McpToolDef[] = [
  {
    name: 'get_transcript',
    description: '读取点亮灯火某段录音的逐句转写原文（带时间戳，可按关键词或秒数区间筛选）。引用录音原话前必须先读原文核对。',
    inputSchema: {
      type: 'object',
      properties: {
        recording_id: { type: 'string' },
        query_hint: { type: 'string' },
        start_sec: { type: 'number' },
        end_sec: { type: 'number' },
        max_chars: { type: 'number' },
      },
      required: ['recording_id'],
    },
  },
  {
    name: 'search_echo',
    description: '搜索点亮灯火 Echo 自有目录的录音标题/摘要、逐字稿正文（含 start_sec/end_sec 与说话人）、声学洞察（听感线索，非逐字原话）以及事件卡（含待办与结论）和长期待办（todos.json），返回 recording_id 与 material_id（两者均为素材 ID）和时间区间。关键词按空格/逗号拆分，至少命中一词，按命中关键词数优先排序。接力顺序：先 search_echo 定位 → 用 recording_id 调 get_transcript 核对逐字原话 → 听感先看 get_audio_insights，或用 material_id + start_sec/end_sec 调 listen_audio_segment 复核。query 为「全部」或 * 时按日期浏览最近录音与事件卡。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
        from_date: { type: 'string' },
        to_date: { type: 'string' },
      },
      required: ['query'],
    },
  },
  {
    name: 'tag_recording_areas',
    description: '给一段录音打上内容分区标签（主分区：工作/学习/写作/生活，加可选次要分区与一句话理由），只写素材元数据，不改用户原笔记。',
    inputSchema: {
      type: 'object',
      properties: {
        material_id: { type: 'string' },
        primary_area: { type: 'string', enum: ['工作', '学习', '写作', '生活'] },
        secondary_areas: { type: 'array', items: { type: 'string', enum: ['工作', '学习', '写作', '生活'] } },
        reason: { type: 'string' },
      },
      required: ['material_id', 'primary_area'],
    },
  },
  {
    name: 'save_event_card',
    description: '把录音或访谈整理成 Echo 事件整理卡（结论/待办/待确认/灵感），保存在点亮灯火专属目录。事件卡（category=event）必须提供 quote_refs（至少 1 条带逐字原话 quote 与可选秒数 startSec 的引用）。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        category: { type: 'string', enum: ['event', 'inspiration'] },
        recording_id: { type: 'string' },
        quote_refs: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string' }, startSec: { type: 'number' } }, required: ['quote'] } },
        topics: { type: 'array' },
      },
      required: ['title', 'summary'],
    },
  },
  {
    name: 'save_todos',
    description: '向 Echo 长期待办库新增待办（跨天的真实待办事项；当前会话的执行步骤请用 Codex 原生计划）。',
    inputSchema: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
        source_recording_id: { type: 'string' },
      },
      required: ['items'],
    },
  },
  {
    name: 'search_parlor_context',
    description: '检索学习库五域资料（笔记、苏格拉底报告、书籍导读、写作草稿、Anthropic 博客），优先返回现成 AI 摘要和片段。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        domains: { type: 'array', items: { type: 'string' } },
        limit: { type: 'number' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_parlor_items',
    description: '按 search_parlor_context 返回的 item_id 批量读取学习库笔记正文（只读）。',
    inputSchema: {
      type: 'object',
      properties: {
        item_ids: { type: 'array', items: { type: 'string' } },
        max_chars_per_item: { type: 'number' },
        offset: { type: 'number' },
      },
      required: ['item_ids'],
    },
  },
  {
    name: 'list_briefing_changes',
    description: '查询夜航简报与学习库文件的共享变更事件日志（added/modified/removed、前后摘要、批次与游标），不返回大段 diff。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        since_seq: { type: 'number' }, batch_id: { type: 'string' }, item_id: { type: 'string' }, domain: { type: 'string', enum: ['notes', 'study', 'books', 'writing', 'anthropic'] },
        change_type: { type: 'string', enum: ['added', 'modified', 'removed'] }, limit: { type: 'number' },
        order: { type: 'string', enum: ['asc', 'desc'] },
      },
    },
  },
  {
    name: 'get_briefing_diff',
    description: '按 list_briefing_changes 返回的 event_ids 或指定 item_id 查询修改前后的行级 diff（读取不可变历史快照，非当前文件）。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        event_ids: { type: 'array', items: { type: 'string' } }, item_id: { type: 'string' },
        from_hash: { type: 'string' }, to_hash: { type: 'string' }, limit: { type: 'number' }, max_chars: { type: 'number' },
      },
    },
  },
  {
    name: 'get_audio_insights',
    description: '读取录音已生成的声学洞察报告（说话人、情绪/停顿/笑声等线索），只读本地文件。recording_id 与 material_id 等价，二选一传入（即 search_echo 返回的 recording_id）。',
    inputSchema: {
      type: 'object',
      properties: {
        recording_id: { type: 'string', description: '录音 ID（即 search_echo 返回的 recording_id）；与 material_id 等价，二选一即可' },
        material_id: { type: 'string', description: '与 recording_id 等价的素材 ID，二选一即可' },
      },
    },
  },
  {
    name: 'listen_audio_segment',
    description: '按秒数区间切出录音原声片段交给阿里云百炼语音理解模型（Omni）复听，返回听感描述和参考逐字稿。只需已保存百炼 Key，与本地离线/百炼转写通道（asrProvider）无关；material_id 就是 search_echo 返回的 recording_id。',
    inputSchema: {
      type: 'object',
      properties: { material_id: { type: 'string', description: '素材 ID，即 search_echo 返回的 recording_id' }, start_sec: { type: 'number' }, end_sec: { type: 'number' }, question: { type: 'string' } },
      required: ['material_id', 'start_sec', 'end_sec'],
    },
  },
  {
    name: 'save_memory_note',
    description: '把一条值得长期记住的事实写进「你自己」的记忆空间（自动更新你的 MEMORY.md 索引与 memory/<主题>.md）。不要记录密钥或密码。',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: '简短主题名，如 writing-style 或 注意力主题（不含斜杠）' },
        fact: { type: 'string', description: '一句话事实，带日期或背景' },
      },
      required: ['topic', 'fact'],
    },
  },
  {
    name: 'save_artifact',
    description: '把一篇正式产物（报告、大纲、总结、研究笔记）写入「你自己」的产物空间 artifacts/，供用户在窗口「产物」页签直接查看。返回保存的文件名。',
    inputSchema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: '文件名（不含目录），如 11月访谈主题报告.md' },
        markdown: { type: 'string', description: '完整 Markdown 正文' },
      },
      required: ['filename', 'markdown'],
    },
  },
  {
    name: 'create_agent',
    description: '创建一个新的团队成员 Agent：落盘到点亮灯火专属目录 agents/<agentId>/ 并实时加入左侧成员列表、开通一对一私聊入口。硬约束：只能在与用户的直接对话中、且已获得用户明确同意时调用（用户当前消息直接要求创建，或用户已在 request_user_input 确认卡选择「确认创建」）；委派子任务、主动事件等非交互轮严禁调用。若工具报重名请换一个名字并先征得用户同意。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '新成员名字（1–20 字符，不能与其他成员重名，用户可用 @名字 提及）' },
        specialty: { type: 'string', description: '一句话专长与负责的独立领域' },
        soul: { type: 'string', description: '可选：人设与职责边界正文（Markdown），写清负责什么、不做什么、输出标准；不填用默认模板' },
        skillNames: { type: 'array', items: { type: 'string' }, description: '可选：要挂载的已启用 Echo 专有技能名列表（create-agent 由系统自动挂载，无需传入）' },
        avatarId: { type: 'string', enum: ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng'], description: '可选：头像 ID' },
        permissionPreset: { type: 'string', enum: ['workspace', 'readonly', 'trusted-workspace'], description: '可选：权限预设，默认 workspace' },
      },
      required: ['name', 'specialty'],
    },
  },
]

export const INVOKE_AGENT_TOOL: McpToolDef = {
  name: 'invoke_agent',
  description: '【仅主助理可用】唤起一位团队成员 Agent 处理子任务并等待其完成。参数 agentId 填团队成员的 id（或精确姓名），task 写清让它做什么，context 提供必要的背景与原话引用。完成后把它的结论融入你的回答，并在你的正文里明确写出 @成员名字 让用户看到你艾特了谁。',
  inputSchema: {
    type: 'object',
    properties: {
      agentId: { type: 'string', description: '目标成员的 agentId 或精确名字' },
      task: { type: 'string', description: '要它完成的具体任务' },
      context: { type: 'string', description: '可选：需要一并交给它的背景资料或引用片段' },
    },
    required: ['agentId', 'task'],
  },
}

export function toolsForRole(role: 'main' | 'member', disabledTools: string[] = []): McpToolDef[] {
  const base = ECHO_MCP_BASE_TOOLS.filter(t => !disabledTools.includes(t.name))
  if (role === 'main' && !disabledTools.includes(INVOKE_AGENT_TOOL.name)) return [...base, INVOKE_AGENT_TOOL]
  return base
}

const TEAM_TOOL_LABELS: Record<string, string> = {
  get_transcript: '读取录音转写',
  search_echo: '搜录音与事件',
  save_event_card: '保存事件整理卡',
  save_todos: '保存待办',
  tag_recording_areas: '标记录音分区',
  search_parlor_context: '检索学习库',
  read_parlor_items: '读学习库原文',
  list_briefing_changes: '查简报与文件变更',
  get_briefing_diff: '读变更前后 diff',
  get_audio_insights: '读取声学洞察报告',
  listen_audio_segment: '复听原声片段',
  save_memory_note: '写入长期记忆',
  save_artifact: '保存 Agent 产物',
  invoke_agent: '委派团队成员',
  create_agent: '创建团队成员',
}

const TEAM_WRITE_TOOLS = new Set(['save_event_card', 'save_todos', 'save_memory_note', 'save_artifact', 'tag_recording_areas'])

export function getTeamEchoToolDescriptors(disabledTools: string[] = []): EchoToolDescriptor[] {
  return [...ECHO_MCP_BASE_TOOLS, INVOKE_AGENT_TOOL].map(t => ({
    name: t.name,
    label: TEAM_TOOL_LABELS[t.name] || t.name,
    description: t.description,
    risk: TEAM_WRITE_TOOLS.has(t.name) ? 'write-own' : 'read',
    parameters: t.inputSchema,
    enabled: !disabledTools.includes(t.name),
  }))
}

/** 成员级停用与团队全局停用取并集：成员定制只能更严，不能偷偷重开全局已停用工具。 */
export function resolveEffectiveDisabledTools(globalDisabled: string[] = [], agentDisabled?: string[] | null): string[] {
  const out: string[] = []
  const all = [...(Array.isArray(globalDisabled) ? globalDisabled : []), ...(Array.isArray(agentDisabled) ? agentDisabled : [])]
  for (const name of all) {
    if (typeof name === 'string' && name && !out.includes(name)) out.push(name)
  }
  return out
}

export type EchoToolGroupKey = 'retrieval' | 'record' | 'collab'

export const ECHO_TOOL_GROUPS: Array<{ key: EchoToolGroupKey; title: string; tools: string[] }> = [
  { key: 'retrieval', title: '资料检索与读取', tools: ['search_parlor_context', 'read_parlor_items', 'search_echo', 'get_transcript', 'list_briefing_changes', 'get_briefing_diff'] },
  { key: 'record', title: '记录产物与复听', tools: ['get_audio_insights', 'listen_audio_segment', 'save_event_card', 'save_todos', 'tag_recording_areas', 'save_memory_note', 'save_artifact'] },
  { key: 'collab', title: '协作与创建', tools: ['invoke_agent', 'create_agent'] },
]

export function getEchoToolCapabilityTag(name: string): string {
  if (name === 'listen_audio_segment') return '外部模型复听'
  if (name === 'invoke_agent') return '协作委派'
  if (name === 'create_agent') return '创建成员'
  return TEAM_WRITE_TOOLS.has(name) ? '写入' : '只读'
}
