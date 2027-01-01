import type { EchoToolDescriptor } from '@shared/echo'
import { CARD_TITLE_DESC, TOPIC_TITLE_DESC, TODO_TEXT_DESC, ONE_LINER_DESC, CONCLUSION_ITEM_DESC } from '../../../src/lib/echo-tool-length-spec'

type RawTool = Omit<EchoToolDescriptor, 'enabled'>

const RAW_TOOLS: RawTool[] = [
  {
    name: 'ask_user_question', label: '向你提问确认', risk: 'read',
    description: '当用户指令缺少关键信息（如「帮我整理一下」但有多个候选录音素材）或需要在多个方向中由用户拍板时，调用本工具向用户展示可点击的选项澄清卡片并暂停等待回答。用户回答会作为工具结果返回给你再继续。能合理推断时直接回答，不要滥用。',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '要问用户的简短清晰问题' },
        options: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, description: { type: 'string' } }, required: ['label'] }, description: '2-4 个候选选项' },
      },
      required: ['question'],
    },
  },
  {
    name: 'get_transcript', label: '读取录音转写', risk: 'read',
    description: '读取某段已转写录音的逐句原文（带说话人与时间戳）。超过 MCP 通道安全长度时按完整句分页并在尾注与 coverage 给出 next_start_sec，传 start_sec=nextStartSec 顺序续读可读完，不丢中段；长录音追问建议用 start_sec/end_sec 时间窗。回答录音事实前必须先读原文核对。',
    parameters: {
      type: 'object',
      properties: {
        recording_id: { type: 'string', description: '素材（录音）ID' },
        query_hint: { type: 'string', description: '可选关键词（大小写不敏感），返回命中句及前后各2句' },
        start_sec: { type: 'number', description: '可选起始秒；续读时传上次返回的 nextStartSec' },
        end_sec: { type: 'number', description: '可选结束秒（时间窗过滤）' },
        max_chars: { type: 'number', description: '可选返回字符上限（不超过通道安全边界，超限部分用 next_start_sec 续读）' },
      },
      required: ['recording_id'],
    },
  },
  {
    name: 'get_audio_insights', label: '读取声学洞察报告', risk: 'read',
    description: '读取指定录音素材已生成的「声学洞察报告」（语气、情绪变化、犹豫停顿、笑声掌声、说话人声线特征与背景环境音），纯本地读取、毫秒级返回且无额外模型费用。当用户询问录音中的语气、情绪、现场氛围、说话状态或潜台词时先调用此工具；若报告尚未生成，不要编造，改用 listen_audio_segment 切听目标时间段。',
    parameters: {
      type: 'object',
      required: ['material_id'],
      properties: {
        material_id: { type: 'string', description: '素材 ID，即 search_echo 返回的 recording_id' },
      },
    },
  },
  {
    name: 'listen_audio_segment', label: '复听原声片段', risk: 'read',
    description: '直接聆听录音素材在指定秒数区间内的原始音频，由语音理解模型回答关于语气、情绪、犹豫、停顿、笑声或环境声的具体问题。用于验证逐字稿无法体现的细节（如「他这段是不是在讽刺」「12分半那段为什么突然沉默」）。单次最多处理 600 秒，为保证响应速度建议每次切 30–180 秒的重点片段。',
    parameters: {
      type: 'object',
      required: ['material_id', 'start_sec', 'end_sec'],
      properties: {
        material_id: { type: 'string', description: '素材 ID，即 search_echo 返回的 recording_id' },
        start_sec: { type: 'number', description: '开始秒数，≥0' },
        end_sec: { type: 'number', description: '结束秒数，需大于 start_sec；单次最多 600 秒' },
        question: { type: 'string', description: '希望语音模型重点听出什么的问题；留空则做通用声学分析' },
      },
    },
  },
  {
    name: 'search_echo', label: '搜录音与事件', risk: 'read',
    description: '搜索点亮灯火 Echo 自有目录的录音标题/摘要、逐字稿正文（含 start_sec/end_sec 与说话人）、声学洞察（听感线索，非逐字原话）以及事件卡（含待办与结论）和长期待办（todos.json），返回 recording_id 与 material_id（两者均为素材 ID）和时间区间。关键词按空格/逗号拆分，至少命中一词，按命中关键词数优先排序。接力顺序：先 search_echo 定位 → 用 recording_id 调 get_transcript 核对逐字原话 → 听感先看 get_audio_insights，或用 material_id + start_sec/end_sec 调 listen_audio_segment 复核。query 为「全部」或 * 时按日期浏览最近录音与事件卡。',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, from_date: { type: 'string' }, to_date: { type: 'string' }, limit: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'save_event_card', label: '保存事件整理卡', risk: 'write-own',
    description: '把整理好的会议/日常话题卡、结论、待确认或灵感保存到点亮灯火专属目录 cards/。整理会议/事件卡时 quote_refs 至少给 1 条逐字原话引用，防止编造。',
    parameters: {
      type: 'object',
      properties: {
        recording_id: { type: 'string' },
        title: { type: 'string', description: CARD_TITLE_DESC },
        summary: { type: 'string' },
        category: { type: 'string', enum: ['event', 'inspiration'] },
        topics: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: TOPIC_TITLE_DESC },
              startSec: { type: 'number' },
              endSec: { type: 'number' },
              status: { type: 'string', enum: ['needs_user', 'in_progress', 'done', 'daily_echo'] },
              ownerAgentId: { type: 'string' },
              ownerName: { type: 'string' },
              collaboratorIds: { type: 'array', items: { type: 'string' } },
              collaboratorNames: { type: 'array', items: { type: 'string' } },
              conclusions: { type: 'array', items: { type: 'string', description: CONCLUSION_ITEM_DESC } },
              pending: { type: 'array', items: { type: 'string' } },
              todos: { type: 'array', items: { type: 'object', properties: { text: { type: 'string', description: TODO_TEXT_DESC }, due: { type: 'string' }, owner: { type: 'string' } }, required: ['text'] } },
            },
            required: ['title'],
          },
        },
        todos: { type: 'array', items: { type: 'object', properties: { text: { type: 'string', description: TODO_TEXT_DESC }, due: { type: 'string' }, owner: { type: 'string' } }, required: ['text'] } },
        quote_refs: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string' }, startSec: { type: 'number' } }, required: ['quote'] } },
        brief: {
          type: 'object',
          properties: {
            oneLiner: { type: 'string', description: ONE_LINER_DESC }, keyPoints: { type: 'array', items: { type: 'string' } },
            decisionsNeeded: { type: 'array', items: { type: 'string' } }, suggestedNextStep: { type: 'string' },
          },
          required: ['oneLiner', 'keyPoints'],
        },
        memory_candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topicKey: { type: 'string' }, category: { type: 'string' }, fact: { type: 'string' },
              evidenceQuote: { type: 'string' }, startSec: { type: 'number' },
            },
            required: ['topicKey', 'fact', 'evidenceQuote', 'startSec'],
          },
        },
        ignoredSummary: { type: 'string', description: '一句话说明忽略了哪些闲聊噪音' },
        draftMarkdown: { type: 'string', description: '可选：长文/灵感扩写草稿，会另存到 drafts/' },
      },
      required: ['title', 'summary', 'category'],
    },
  },
  {
    name: 'save_todos', label: '保存待办', risk: 'write-own',
    description: '把讨论出的明确行动项保存到点亮灯火待办清单 todos.json，方便随时勾选完成。',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { type: 'object', properties: { text: { type: 'string' }, remind_at: { type: 'string' } }, required: ['text'] },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'update_plan', label: '更新任务清单', risk: 'read',
    description: '当任务需要 3 步及以上推进（例如检索多份资料再综合成稿）时，建立或更新当前会话的执行计划清单，实时显示在输入框上方。开始某步时标 in_progress，做完立即改 completed；简单一问一答不要调用。',
    parameters: {
      type: 'object',
      properties: {
        explanation: { type: 'string', description: '可选：计划调整原因一句话' },
        plan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              step: { type: 'string', description: '简短可执行的步骤' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
            required: ['step', 'status'],
          },
          description: '完整最新步骤列表（每次全量替换）',
        },
      },
      required: ['plan'],
    },
  },
  {
    name: 'search_parlor_context', label: '检索学习库', risk: 'read',
    description: '跨夜航简报已有上下文检索（学习笔记与资料、苏格拉底报告、书籍笔记、写作草稿、Anthropic 博客）。只返回标题+摘要+命中片段+itemId；找到需要的条目后用 read_parlor_items 批量读正文。',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, domains: { type: 'array', items: { type: 'string' } }, limit: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'read_parlor_items', label: '读学习库原文', risk: 'read',
    description: '按 search_parlor_context 返回的 item_id 批量读取学习库笔记正文（一次最多 8 篇，别逐个往返调用）。只读，绝不修改原文件。',
    parameters: {
      type: 'object',
      properties: { item_ids: { type: 'array', items: { type: 'string' } }, max_chars_per_item: { type: 'number' }, offset: { type: 'number' } },
      required: ['item_ids'],
    },
  },
  {
    name: 'list_briefing_changes', label: '查简报与文件变更', risk: 'read',
    description: '查询跨模块共享变更日志（新增/修改/移除、批次、前后摘要与游标）。支持 since_seq 增量读取；只读。',
    parameters: {
      type: 'object',
      properties: {
        since_seq: { type: 'number' }, batch_id: { type: 'string' }, item_id: { type: 'string' },
        domain: { type: 'string', enum: ['notes', 'study', 'books', 'writing', 'anthropic'], description: '可选来源域过滤；anthropic 为后台静默更新，不在主群主动广播' },
        change_type: { type: 'string', enum: ['added', 'modified', 'removed'] }, limit: { type: 'number' },
        order: { type: 'string', enum: ['asc', 'desc'] },
      },
    },
  },
  {
    name: 'tag_recording_areas', label: '标记录音内容分区', risk: 'write-own',
    description: '可选：标记录音负责成员（按当前团队名单）与补充标签；不再限定工作/学习/写作/生活。只写素材标签与负责人字段，不修改原笔记。',
    parameters: {
      type: 'object',
      properties: {
        material_id: { type: 'string', description: '录音素材 ID' },
        primary_area: { type: 'string', description: '可选补充标签（自由文本，不再限定四分区）' },
        secondary_areas: { type: 'array', items: { type: 'string' }, description: '可选补充标签（0–2 个自由文本）' },
        owner_agent_id: { type: 'string', description: '可选：负责成员 id 或精确名字（按当前团队成员名单匹配）' },
        collaborator_ids: { type: 'array', items: { type: 'string' }, description: '可选：协作成员 id 或名字列表（最多 4 位）' },
        reason: { type: 'string', description: '一句话说明标签依据' },
      },
      required: ['material_id'],
    },
  },
  {
    name: 'get_briefing_diff', label: '读变更前后 diff', risk: 'read',
    description: '根据变更事件 event_ids 或 item_id 读取修改前后的行级 diff（来自不可变快照）；支持 max_chars 控制长度。只读。',
    parameters: {
      type: 'object',
      properties: {
        event_ids: { type: 'array', items: { type: 'string' } }, item_id: { type: 'string' },
        from_hash: { type: 'string' }, to_hash: { type: 'string' }, limit: { type: 'number' }, max_chars: { type: 'number' },
      },
    },
  },
  {
    name: 'load_skill', label: '加载技能', risk: 'read',
    description: '当任务匹配某个上下文技能或整理模板技能时，调用本工具按需读取该技能的完整 SKILL.md 操作说明（不要在未读技能规则时直接套用模板）。',
    parameters: { type: 'object', properties: { skill_name: { type: 'string', description: '技能英文名（name 字段）' } }, required: ['skill_name'] },
  },
  {
    name: 'web_search', label: '联网搜索', risk: 'read',
    description: '用 Tavily 搜索外部最新信息（书讯、术语解释等）。录音原话和学习库能回答时优先用内部资料。',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
]

export const ECHO_TOOL_NAMES = RAW_TOOLS.map(t => t.name)
/** Skill frontmatter 可声明的工具集合：兼容旧执行工具 + Team MCP 自包含的记忆/产物/委派工具。 */
export const SKILL_TOOL_NAMES = Array.from(new Set([...ECHO_TOOL_NAMES, 'save_memory_note', 'save_artifact', 'invoke_agent', 'create_agent', 'propose_agent']))

export function getEchoToolDescriptors(disabledTools: string[] = []): EchoToolDescriptor[] {
  return RAW_TOOLS.map(t => ({ ...t, enabled: !disabledTools.includes(t.name) }))
}

export function buildLlmToolDefs(disabledTools: string[] = []) {
  return getEchoToolDescriptors(disabledTools)
    .filter(t => t.enabled)
    .map(t => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } }))
}
