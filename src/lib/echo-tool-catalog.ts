import type { EchoToolDescriptor } from '@shared/echo'
import { CARD_TITLE_DESC, TOPIC_TITLE_DESC, TODO_TEXT_DESC, ONE_LINER_DESC, CONCLUSION_ITEM_DESC } from './echo-tool-length-spec'

export type McpToolDef = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/** 只挂 Codex 没有的 Echo 领域/记忆/产物工具；web_search/update_plan/ask_user_question/load_skill 由 Codex 原生承担。 */
export const ECHO_MCP_BASE_TOOLS: McpToolDef[] = [
  {
    name: 'get_transcript',
    description: '读取点亮灯火某段录音的逐句转写原文（带说话人与时间戳，可按关键词或秒数区间筛选）。单次结果超过 MCP 通道安全长度时自动按完整句分页，并在尾注与 structured.coverage 给出 next_start_sec 游标（传 start_sec=nextStartSec 顺序续读直至读完，绝不丢中段）；长录音追问建议用 start_sec/end_sec 按时间窗读取。引用录音原话前必须先读原文核对。',
    inputSchema: {
      type: 'object',
      properties: {
        recording_id: { type: 'string' },
        query_hint: { type: 'string', description: '可选关键词（大小写不敏感），返回命中句及前后各2句' },
        start_sec: { type: 'number', description: '可选起始秒；续读时传上次返回的 nextStartSec' },
        end_sec: { type: 'number' },
        max_chars: { type: 'number', description: '可选返回字符上限（不能超过通道安全边界，超限部分仍按 next_start_sec 游标续读）' },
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
    description: '可选：标记录音负责成员（按当前团队名单）与补充标签；不再限定工作/学习/写作/生活。只写素材元数据，不改用户原笔记。',
    inputSchema: {
      type: 'object',
      properties: {
        material_id: { type: 'string', description: '录音素材 ID' },
        primary_area: { type: 'string', description: '可选补充标签（自由文本，不再限定四分区）' },
        secondary_areas: { type: 'array', items: { type: 'string' } },
        owner_agent_id: { type: 'string', description: '可选：负责成员 id 或精确名字' },
        collaborator_ids: { type: 'array', items: { type: 'string' }, description: '可选：协作成员 id 或名字列表（最多 4 位）' },
        reason: { type: 'string' },
      },
      required: ['material_id'],
    },
  },
  {
    name: 'save_event_card',
    description: '把录音或访谈整理成一张 Echo 事件整理卡并保存（服务端自动把各 topic.todos 同步进长期待办库 todos.json、回写素材 cardIds、更新同录音重跑的同一张最新卡并通知前端刷新）。因此录音整理流程只需调用一次本工具，不要再单独调 save_todos。事件卡（category=event）必须提供 quote_refs（服务端逐条核验必须为该录音逐字稿真实原文，编造会被拒绝），录音整理务必传 recording_id 关联素材。memory_candidates 用于记「关于老板本人的稳定事实」（身份/偏好/职责边界/长期关系/阶段目标/稳定习惯），录音中有这类信息时请主动填 1–5 条，不要省略；不记单次排期 todo、项目结论、其他同事的观点偏好或一次性消遣念头；每条必须附真实原话 evidenceQuote 与 startSec，服务端核验后写为待老板确认的 pending 候选（老板在右栏确认后才生效，所以候选阶段可基于高置信推断主动提出）。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: CARD_TITLE_DESC },
        summary: { type: 'string', description: '卡片详情摘要，可写清来龙去脉、结论与分歧（与主群聊口语摘要互补）' },
        category: { type: 'string', enum: ['event', 'inspiration'] },
        recording_id: { type: 'string' },
        brief: {
          type: 'object',
          description: '可选卡片头部速览：一句话研判、核心要点、待老板拍板事项与建议下一步（按精炼规范书写，不硬截断）',
          properties: {
            oneLiner: { type: 'string', description: ONE_LINER_DESC },
            keyPoints: { type: 'array', items: { type: 'string' }, description: '最有信息量的核心要点' },
            decisionsNeeded: { type: 'array', items: { type: 'string' }, description: '需要老板关注或拍板的事（没有就不传，别硬凑）' },
            suggestedNextStep: { type: 'string', description: '建议的下一步或最值得确认的一个问题' },
          },
          required: ['oneLiner', 'keyPoints'],
        },
        quote_refs: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string', description: '逐字稿中真实出现的原文连续子串（服务端校验）' }, startSec: { type: 'number' } }, required: ['quote'] } },
        memory_candidates: {
          type: 'array',
          description: '关于老板本人的长期稳定事实候选（确认后才生效注入；每条 evidenceQuote 与 startSec 必填且经服务端原文核验）',
          items: {
            type: 'object',
            properties: {
              topicKey: { type: 'string', description: '稳定语义键，如 identity.role、pref.sleep、goal.2027' },
              category: { type: 'string', description: 'identity / preference / role / relationship / goal / habit' },
              fact: { type: 'string', description: '主语明确为老板或用户的一句话稳定事实' },
              evidenceQuote: { type: 'string', description: '逐字稿中真实存在的原话引用（服务端强制校验）' },
              startSec: { type: 'number', description: '原话大致开始秒数（服务端在附近±60s及整篇核验）' },
            },
            required: ['topicKey', 'fact', 'evidenceQuote', 'startSec'],
          },
        },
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
        ignoredSummary: { type: 'string', description: '一句话说明过滤掉的寒暄、闲聊或环境噪音' },
        draftMarkdown: { type: 'string', description: '可选：用户要求把灵感扩写成文章时使用的长文草稿，会另存到 drafts/' },
      },
      required: ['title', 'summary'],
    },
  },
  {
    name: 'update_people_glossary',
    description: [
      '修正人名/说话人身份与共享人名词表（写入点亮灯火/people.json 并同步展示层，绝不改逐字稿 transcript.json 原文与引用原文 quoteRefs）。',
      '【何时用】用户在对话里纠正人名（如「方迪不对，是方笛」）、指定某说话人是谁（如「说话人4就是我」「说话人1是明叔」）、要求记住某人及别名/人物关系（与老板的关系如「老板的技术合伙人」存 note），或用户引用了一段历史会话（消息中带 <reference_from_local_history> 引用片段）并评论指出其中名字写错时：提取片段里的错名 from 与用户评论里的正确名 to 调用本工具真正落盘。',
      '【纪律】不要只在口头答应「我记住了」，也不要只调 save_memory_note（私有笔记不会改变后续整理的人名替换与已有卡片展示）。若用户只发了引用片段、完全没说正确名字是什么，先用一句自然的话问清正确写法再调，别瞎猜替换。若未给 material_id/card_id 且当前对话上下文明确在聊最近这段录音，可合理从上下文补 material_id（用户附的引用片段若来自某条录音也可据此补 material_id）。',
      '【做什么】action="rename"：更新全局规范人名与别名（from 为说话人标签时不进全局别名、只写该录音 speakerMap），并同步更新相关事件卡展示字段、同名 .md、长期待办 todos.json 文本与主群摘要气泡可见文本；action="upsert"：向共享词表 upsert 规范名/别名/关系备注（单条用顶层 name/aliases/note，批量可用 entries 数组）；action="remove"：从词表移除指定名字或别名。action 不传时按参数推断（有 from+to 为 rename、有 name 或 entries 为 upsert、有 names 为 remove）。',
    ].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['rename', 'upsert', 'remove'], description: '可选；不传时按 from+to / name / names 推断' },
        from: { type: 'string', description: 'rename 必填：写错的旧人名，或「说话人4」这类当前录音原始说话人标签' },
        to: { type: 'string', description: 'rename 必填：正确人名/称呼；若指老板本人可传「我」' },
        name: { type: 'string', description: 'upsert 用：正确人名（remove 时也可作单值替代 names）' },
        aliases: { type: 'array', items: { type: 'string' }, description: 'upsert 选填：易听错/旧写法别名' },
        note: { type: 'string', description: 'upsert/rename 选填：与老板的关系备注短语（以老板为主体，如「老板的技术合伙人」）' },
        remember_alias: { type: 'boolean', description: 'rename 选填默认 true：是否把非说话人标签的 from 记为 to 的别名' },
        material_id: { type: 'string', description: '选填：关联录音素材 ID，给了才精准定位该录音最新卡片与说话人映射' },
        card_id: { type: 'string', description: '选填：指定事件卡 ID' },
        names: { type: 'array', items: { type: 'string' }, description: 'remove 用：要移除的名字/别名列表' },
        entries: {
          type: 'array',
          description: 'upsert 批量用：一次写入多个人名条目（单条仍优先用顶层 name/aliases/note）',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              aliases: { type: 'array', items: { type: 'string' } },
              note: { type: 'string' },
            },
            required: ['name'],
          },
        },
      },
      required: [],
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
    description: '创建一个新的团队成员 Agent：落盘到点亮灯火专属目录 agents/<agentId>/ 并实时加入左侧成员列表、开通一对一私聊入口。硬约束：只能在与用户的直接对话中、且已获得用户明确同意时调用（用户当前消息直接要求创建，或用户已在 request_user_input 确认卡选择「确认创建」）；委派子任务、主动事件等非交互轮严禁调用，非交互轮如识别到值得长期跟进的独立方向请改用 propose_agent 发非阻塞提案卡交用户事后审批。若工具报重名请换一个名字并先征得用户同意。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '新成员名字（1–20 字符，不能与其他成员重名，用户可用 @名字 提及）' },
        specialty: { type: 'string', description: '一句话专长与负责的独立领域' },
        soul: { type: 'string', description: '可选：人设与职责边界正文（Markdown），写清负责什么、不做什么、输出标准；不填用默认模板' },
        skillNames: { type: 'array', items: { type: 'string' }, description: '可选：要挂载的已启用 Echo 专有技能名列表（未传时默认挂载 parlor-notes；create-agent 由系统自动挂载，无需传入）' },
        avatarId: { type: 'string', enum: ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'], description: '可选：头像 ID' },
        permissionPreset: { type: 'string', enum: ['workspace', 'readonly', 'trusted-workspace'], description: '可选：权限预设，默认 workspace' },
      },
      required: ['name', 'specialty'],
    },
  },
]

export const PROPOSE_AGENT_TOOL: McpToolDef = {
  name: 'propose_agent',
  description: '【仅主助理可用】发一张非阻塞的新成员提案卡到主群聊，交用户事后点「批准创建并接手」或「忽略」，不阻塞当前主回复。仅当现有成员名单都无法覆盖、且值得长期跟进独立角色时才克制提议（同一段录音最多 1 张待批提案，已被用户忽略的方向不要再提）。绝不直接在非交互轮调 create_agent。',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '建议的新成员名字（1–20 字）' },
      specialty: { type: 'string', description: '一句话专长与独立负责领域' },
      reason: { type: 'string', description: '为什么现有成员覆盖不了、为什么值得长期跟进' },
      soul: { type: 'string', description: '可选：人设与职责边界正文（Markdown）' },
      skillNames: { type: 'array', items: { type: 'string' }, description: '可选：挂载的已启用专有技能名列表' },
      avatarId: { type: 'string', enum: ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'], description: '可选：头像 ID，默认 bubu' },
      sourceMaterialId: { type: 'string', description: '可选：触发本提案的录音素材 id' },
    },
    required: ['name', 'specialty', 'reason'],
  },
}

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

/** 开灯对话唯一新增工具：只给主群 main 常驻挂载，不按完成状态动态增删（Codex 工具列表缓存 listChanged=false）。 */
export const UPDATE_ONBOARDING_TOOL: McpToolDef = {
  name: 'update_onboarding',
  description: '更新开灯对话中老板亲口确认的称呼、录音里别人对老板的称呼、你的名字、头像选择、熟人话题是否已聊，以及完成开灯。全部字段可选；老板一句话给多项信息可一次传入。userName 会写入身份档案 .profile.json.name，assistantName 会更新你的名字与 SOUL.md 身份块；开灯选头像用 avatarId 传 8 个内置玩偶 ID 之一（开灯阶段只选内置玩偶、不提供本地上传图片，avatarPath 仅为兼容保留参数，开灯对话中勿引导或主动使用）；老板确认当前头像或选默认头像传 avatarConfirmed:true；ownerAliases 写 .profile.json.aliases 并把 ownerAliasesConfirmed 置 true（传空数组 [] 表示明确跳过）；人名话题问过或老板明确跳过后传 peopleOffered:true。只有 userConfirmed、assistantConfirmed、avatarConfirmed、ownerAliasesConfirmed、peopleOffered 五项都满足时 complete:true 才会完成，否则返回 completed:false 与中文 missing 供继续自然询问。已完成后再传身份信息可改名/换头像且不回退状态。仅在用户交互对话轮调用。',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      userName: { type: 'string', description: '老板亲口确认的称呼（trim 后 1–24 字；空白不更新）' },
      assistantName: { type: 'string', description: '老板给你起的名字（trim 后 1–24 字；空白不更新）' },
      avatarId: { type: 'string', enum: ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'], description: '内置 8 款玩偶形象 ID 之一；设置后写入 agent.json、清除自定义图片头像并勾选头像里程碑' },
      avatarPath: { type: 'string', description: '兼容保留参数（本地图片路径）。开灯 onboarding 阶段不提供本地上传、请勿引导或使用；仅限完成后老板明确要求换已有本地图片时用（png/jpg/jpeg/webp/bmp，≤5MB）' },
      avatarConfirmed: { type: 'boolean', description: '老板认可当前/默认玩偶（不换内置 ID）时传 true 勾选头像里程碑' },
      ownerAliases: { type: 'array', items: { type: 'string' }, description: '录音里别人怎么称呼老板的称呼/外号（落 .profile.json.aliases），用于在录音里辨认老板本人；区别于助理平时称呼老板的 userName。用户说跟刚才一样/就这个就传 [userName]，用户明确跳过时传空数组 []' },
      peopleOffered: { type: 'boolean', description: '已问过熟人/人名话题或老板明确说跳过时传 true' },
      complete: { type: 'boolean', description: '老板确认收尾、可以开始时传 true（服务端硬校验五个里程碑）' },
    },
  },
}

export function toolsForRole(role: 'main' | 'member', disabledTools: string[] = []): McpToolDef[] {
  const base = ECHO_MCP_BASE_TOOLS.filter(t => !disabledTools.includes(t.name))
  if (role === 'main') {
    const extras = [INVOKE_AGENT_TOOL, PROPOSE_AGENT_TOOL, UPDATE_ONBOARDING_TOOL].filter(t => !disabledTools.includes(t.name))
    return [...base, ...extras]
  }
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
  propose_agent: '提议新成员（提案卡）',
  update_people_glossary: '修正人名与说话人身份',
}

const TEAM_WRITE_TOOLS = new Set(['save_event_card', 'save_todos', 'save_memory_note', 'save_artifact', 'tag_recording_areas', 'propose_agent', 'update_people_glossary'])

export function getTeamEchoToolDescriptors(disabledTools: string[] = []): EchoToolDescriptor[] {
  return [...ECHO_MCP_BASE_TOOLS, INVOKE_AGENT_TOOL, PROPOSE_AGENT_TOOL].map(t => ({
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
  { key: 'record', title: '记录产物与复听', tools: ['get_audio_insights', 'listen_audio_segment', 'save_event_card', 'save_todos', 'tag_recording_areas', 'save_memory_note', 'save_artifact', 'update_people_glossary'] },
  { key: 'collab', title: '协作与创建', tools: ['invoke_agent', 'create_agent', 'propose_agent'] },
]

export function getEchoToolCapabilityTag(name: string): string {
  if (name === 'listen_audio_segment') return '外部模型复听'
  if (name === 'invoke_agent') return '协作委派'
  if (name === 'create_agent') return '创建成员'
  if (name === 'propose_agent') return '提案审批'
  return TEAM_WRITE_TOOLS.has(name) ? '写入' : '只读'
}
