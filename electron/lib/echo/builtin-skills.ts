export const BUILTIN_SKILL_FILES: { name: string; content: string }[] = [
  {
    name: 'parlor-notes',
    content: [
      '---', 'name: parlor-notes', 'title: 学习笔记与资料', 'description: 检索学习笔记与主题资料（notes/repository）时的方法与引用规范', 'type: context',
      'tools: [search_parlor_context, read_parlor_items]', '---',
      '# 学习笔记与资料检索指南',
      '- 先调 `search_parlor_context` 用 2–4 个核心关键词（不要整句长问题）定位候选。',
      '- 命中后用 `read_parlor_items` 一次批量读取最相关的 2–5 篇 `item_ids`，不要一篇一篇反复读。',
      '- 引用时给出笔记标题与原文关键句；没有找到就直说「笔记库里没找到相关记录」，不要编造。',
    ].join('\n'),
  },
  {
    name: 'parlor-study',
    content: [
      '---', 'name: parlor-study', 'title: 苏格拉底学习报告', 'description: 读取苏格拉底学习报告的 progress_summary 与认知缺口', 'type: context',
      'tools: [search_parlor_context, read_parlor_items]', '---',
      '# 学习报告检索指南',
      '- 报告位于 `苏格拉底对话/<主题>/sN/学习报告.md`，检索结果优先利用现成的 `progress_summary` 和 `tags`。',
      '- 用户问「我以前学某主题卡在哪里」时，优先读 `学习报告.md` 的「认知缺口与思维盲区」和「未来发展建议」部分。',
      '- 区分「用户当时未掌握的内容」与「已经证明掌握的内容」，别把待验证包装成已掌握。',
    ].join('\n'),
  },
  {
    name: 'parlor-books',
    content: [
      '---', 'name: parlor-books', 'title: 书籍导读与章节', 'description: 检索书籍章节笔记、导读与阅读批注', 'type: context',
      'tools: [search_parlor_context, read_parlor_items]', '---',
      '# 书籍上下文指南',
      '- 书籍内容在 `books/` 目录下；检索时带上书名关键词 + 主题词（如「纳瓦尔宝典 杠杆」）。',
      '- 引用书籍观点时标注章节或笔记标题；若录音里口语说错书名（如谐音字），可用相近书名联想搜索验证。',
    ].join('\n'),
  },
  {
    name: 'parlor-writing',
    content: [
      '---', 'name: parlor-writing', 'title: 写作草稿', 'description: 查找写作目录里的文章草稿与观点表达', 'type: context',
      'tools: [search_parlor_context, read_parlor_items]', '---',
      '# 写作上下文指南',
      '- 写作草稿在 `writing/` 下；帮用户把录音里的灵感扩成文章时，先搜他是否写过同主题草稿或段落，保持他的原有观点与语气。',
      '- 引用草稿时标明草稿标题；扩写产物写入点亮灯火自己的 `drafts/`，不覆盖用户原稿。',
    ].join('\n'),
  },
  {
    name: 'parlor-anthropic',
    content: [
      '---', 'name: parlor-anthropic', 'title: Anthropic 博客上下文', 'description: 检索已保存的 Anthropic 技术博客文章与导读', 'type: context',
      'tools: [search_parlor_context, read_parlor_items]', '---',
      '# Anthropic 博客检索指南',
      '- 博客内容在 `Anthropic博客/`；适合查 Agent 架构、context engineering、tool use、eval 等方法论原文。',
      '- 远端新发现但尚未保存到本地的文章 item_id 形如 `url:<url>`，可用 `read_parlor_items` 读其快照/列表摘要；不要把列表短摘要冒充全文。',
      '- 用户问最近改了什么时，优先用 `list_briefing_changes` 再按需 `get_briefing_diff`，不要凭记忆猜变更。',
      '- 引用时给出文章标题与核心结论，不把二手转述冒充原文。',
    ].join('\n'),
  },
  {
    name: 'parlor-changes',
    content: [
      '---', 'name: parlor-changes', 'title: 简报与文件变更', 'description: 查询夜航简报与学习库文件的变更事件、增量游标和修改前后 diff', 'type: context',
      'tools: [list_briefing_changes, get_briefing_diff, search_parlor_context, read_parlor_items]', '---',
      '# 变更与 diff 查询指南',
      '- 变更数据与夜航简报共用统一摘要库 `<学习库>/.catalog.json`；快照和事件日志位于 `<学习库>/.briefing-changes/`（只读工具访问）。',
      '- 先调 `list_briefing_changes`（可按 `batch_id` 或 `since_seq` 过滤，结果含 next_cursor），再对关键条目调 `get_briefing_diff`。首轮基线只建档，不应期待有全量新增事件。',
      '- 区分 `added / modified / removed`；只有来源完整扫描确认缺席才会记录 removed。diff 带截断提示时用更小范围 event_ids 重取。',
      '- 引用时说明文章标题、变更类型与具体改动点，不把摘要变化说明当成逐字 diff。',
    ].join('\n'),
  },
  {
    name: 'daily-briefing-digest',
    content: [
      '---', 'name: daily-briefing-digest', 'title: 每日简报变化研判', 'description: 处理夜航简报轮询主动事件：核对变更与前后 diff，输出值得关注的研判与行动建议', 'type: task',
      'tools: [list_briefing_changes, get_briefing_diff, search_parlor_context, read_parlor_items, save_artifact]', '---',
      '# 每日简报变化研判流程',
      '1. 从 `<echo_agent_event>` 读取 `batchId` / `changeCount`，先调 `list_briefing_changes(batch_id=...)` 核对真实事件，不凭事件摘要猜测细节。',
      '2. 对重要变更调 `get_briefing_diff(event_ids=...)` 查看修改前后差异；需要上下文时再用 `search_parlor_context` / `read_parlor_items` 读取已有资料。',
      '3. 输出三部分：值得关注的 3–5 点（说明为什么）、与用户已有学习/写作的连接（附标题）、建议下一步（无价值噪音可明确略过）。',
      '4. 若内容较长且适合沉淀，用 `save_artifact` 保存一份简报研判笔记，并在回复里给出文件名。',
    ].join('\n'),
  },
  {
    name: 'ingest-recording',
    content: [
      '---', 'name: ingest-recording', 'title: 录音整理成事件卡', 'description: 把完整录音按话题整理为结论/待办/待确认与灵感，过滤闲聊并附原话引用', 'type: task',
      'tools: [get_transcript, get_audio_insights, listen_audio_segment, search_parlor_context, save_event_card, save_todos]', '---',
      '# 录音整理成事件卡规则',
      '1. **先读原文再下结论**：先用 `get_transcript` 分段拉取原文（每次按时间或关键词取一段），不要只看首尾几行就总结全场。',
      '2. **分类纪律**：把「已定结论」「待办（谁/做什么/何时前）」「待确认（提了没拍板）」严格分开；后面拍板的结论覆盖前面临时提议（改口），但可备注变更。',
      '3. **过滤闲聊**：点外卖、寒暄、环境对话不写入结论或待办，在 `ignoredSummary` 里用一句话交代忽略了什么。',
      '4. **原话证据**：`quote_refs` 至少 2–4 条逐字原话并附大致秒数（startSec），禁止编造引号里的句子。',
      '5. **顺手关联**：如果录音里提到一本书/概念，可调 `search_parlor_context` 找用户已有的笔记挂到话题 insights 里（可选，不强求）。',
      '6. **落盘**：调用 `save_event_card`（category="event"）保存，若有明确行动项同时调 `save_todos`；最后用简洁中文告诉用户整理出了什么、忽略了什么。',
    ].join('\n'),
  },
  {
    name: 'expand-inspiration',
    content: [
      '---', 'name: expand-inspiration', 'title: 灵感扩成文章大纲', 'description: 顺着一条灵感结合学习库笔记扩写成可继续写的文章大纲（存草稿目录）', 'type: task',
      'tools: [get_transcript, get_audio_insights, listen_audio_segment, search_parlor_context, save_event_card]', '---',
      '# 灵感扩成文章大纲规则',
      '- 先通过 `get_transcript` 拿到灵感原始口语，保留用户原本的切入点和语气线索，不要一上来改成官腔。',
      '- 调 `search_parlor_context` 找 1–3 篇相关学习笔记作为理论支撑，标明出处。',
      '- 产出结构化大纲（标题候选、核心论点、分节提纲、可引用的自己的笔记），用 `save_event_card`（category="inspiration"，draftMarkdown 传 Markdown 草稿）保存到草稿目录。',
    ].join('\n'),
  },
  {
    name: 'weekly-review',
    content: [
      '---', 'name: weekly-review', 'title: 每周回响草稿', 'description: 汇总本周录音事件卡与待办生成一页回顾草稿（手动运行）', 'type: task',
      'tools: [search_echo, save_event_card]', '---',
      '# 每周回响规则',
      '- 先调 `search_echo` 查近 7 天的录音事件与灵感（日期参数按用户本地日期，不要混用 UTC 偏移）。',
      '- 归纳三条本周反复出现的主题、已完成/未完成的待办线索，写成一篇温和克制的回顾 Markdown。',
      '- 用 `save_event_card`（category="inspiration"，draftMarkdown 存正文）保存到 `drafts/`。',
    ].join('\n'),
  },
]

export const BUILTIN_SKILL_COUNT = BUILTIN_SKILL_FILES.length
