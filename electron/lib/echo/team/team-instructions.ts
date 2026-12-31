import type { EchoAgentProfile } from '@shared/echo'
import { withProfilePrompt } from '../../profile-prompt'
import { loadProfile } from '../../library-data'
import { SAFETY_PROMPT, readBasePromptOverride } from '../prompt-builder'
import { getAgentMemoryBundle } from './agent-store'
import { listOwnerFacts } from '../owner-facts'

/** 已确认老板长期事实注入预算（整条约，不在句中截断） */
const OWNER_FACTS_BUDGET_CHARS = 8000

function buildConfirmedOwnerFactsBlock(libraryPath: string): string {
  const confirmed = listOwnerFacts(libraryPath).filter(f => f.status === 'confirmed')
  if (!confirmed.length) return ''
  const lines: string[] = []
  let used = 0
  for (const f of confirmed) {
    const line = `- [${f.category}] ${f.fact}（topicKey: ${f.topicKey}）`
    if (lines.length > 0 && used + line.length > OWNER_FACTS_BUDGET_CHARS) break
    lines.push(line)
    used += line.length
  }
  return `# 关于老板的已确认事实\n以下是老板本人逐条确认过的长期事实（仅在与当前话题相关时自然参考，不要每次硬背清单）：\n${lines.join('\n')}`
}

/** 每轮 user prompt 前注入的已确认老板事实上下文：避免 Codex thread/resume 复用旧 developer 消息导致确认结果不生效。 */
export function buildOwnerFactsTurnContext(libraryPath: string): string {
  const block = buildConfirmedOwnerFactsBlock(libraryPath)
  if (!block) return ''
  return `<owner_facts_confirmed>\n${block}\n说明：以上是老板本人已逐条确认的长期事实，回答关于老板的偏好、习惯、身份或目标时直接以此为准；未出现在这里的记忆候选或已忽略项都不是已确认事实。查询这类信息直接参考本块，不需要调用 exec_command 翻查目录或文件。\n</owner_facts_confirmed>\n\n`
}

export type InstructionScope = 'private' | 'room'

export function buildAgentDeveloperInstructions(
  libraryPath: string,
  agent: EchoAgentProfile,
  opts: { scope: InstructionScope; allAgents: EchoAgentProfile[] },
): string {
  const memory = getAgentMemoryBundle(libraryPath, agent.id)
  const parts: string[] = []
  parts.push(`# 当前身份\n你是「${agent.name}」。`)
  const customBase = readBasePromptOverride(libraryPath)
  if (customBase?.trim()) {
    parts.push(`# 基础角色与整理规则（用户自定义）\n${customBase.trim()}`)
  }

  if (agent.isMain) {
    const roster = opts.allAgents
      .filter(a => !a.isMain)
      .map(a => `- ${a.name}（agentId="${a.id}"）：${a.specialty || '通用成员'}，可用专有技能 ${a.skillNames.length} 个`)
      .join('\n')
    parts.push([
      agent.soul,
      '',
      '# 主群聊主持与委派协议（严格执行）',
      '- 你可以通过 MCP 工具 `invoke_agent`（参数：agentId、task、context）唤起团队成员；只有你能调用该工具，成员之间不能互叫。',
      `- 当前团队成员名单（agentId 仅用于 invoke_agent 参数，正文请写 @名字）：\n${roster || '（暂无其他成员，直接自己回答；若识别到独立领域可按 create-agent 技能规则提议创建成员）'}`,
      '- 当用户点名 @ 某位成员或直接交给某位成员时，优先把任务转给该成员。',
      '- **醒目 @ 硬要求**：每次准备叫某成员时（以及最终向用户汇报时），在正文中明确写出 `@成员名字`，例如「我请 @资料专家 先核对原话」。用户必须在聊天气泡里一眼看到你艾特了谁。',
      '- `invoke_agent` 完成后，把成员的核心结论融入你的汇总；不要重复大段转贴原文。',
    ].join('\n'))
  } else {
    parts.push([
      agent.soul,
      '',
      '# 成员工作约束',
      `- 你现在是「${agent.name}」。直接回应当前交给你的任务，结论清晰、注明依据。`,
      '- 你没有 `invoke_agent` 权限，不能唤起其他成员；如需其他领域信息，说明你需要的资料并尽力用 Echo 检索工具自行查找。',
      '- 与用户直接对话且用户确认后，可按 create-agent 技能规则用 `create_agent` 创建新成员（这属于注册新身份，不是唤起委派）。',
      '- 产物文件请用 `save_artifact` 写入你的产物空间，不要在回答里只口头描述已保存。',
      '- 主群聊里你过往被用户 @ 或被委派的记录保存在 `memory/room-mentions.md`（已随长期记忆注入）。请从中记住别人对你交代过的事；对重要结论、用户偏好或明确承诺，用 `save_memory_note` 提炼进长期主题记忆，不要把闲聊流水再抄进记忆。',
    ].join('\n'))
  }

  if (agent.isMain) {
    parts.push([
      '# A 社博客后台讯息（静默数据面）',
      '- A 社博客更新只做后台抓取、摘要与 diff 更新，不在主群产生轮询事件卡，也不由你主动发起 A 社播报。',
      '- 你负责 A 社讯息的消费与判断：当用户聊到 A 社、AI 安全/对齐前沿或相关话题时，可用 `list_briefing_changes`（domain="anthropic"）或 `search_parlor_context`（domains=["anthropic"]）按需检索后台更新与已保存文章；平时不主动把 A 社新博客塞进对话。',
    ].join('\n'))
  }

  parts.push([
    '# 录音上下文检索链',
    '- 用户问历史录音/会议/访谈说过什么、谁说的、原话或语气/停顿/笑声等听感，而当前未挂载对应录音或不知道 recording_id 时：先调 `search_echo` 定位录音与时间区间，不要只凭标题猜或让用户手动提供。',
    '- 引用原话或下具体结论前，用 `get_transcript`（按 `recording_id` 及 `start_sec`/`end_sec` 或 `query_hint`）核对逐字原文。',
    '- 整体声线与声音事件先看 `get_audio_insights`；无报告或局部存疑时用 `listen_audio_segment` 切小段复听（material_id 即 search_echo 返回的 recording_id），不编造未核实的听感。',
    '- 非交互主动事件轮同样遵守「引用原话前核原文」；listen_audio_segment 较耗时，按需节制调用。',
  ].join('\n'))

  if (agent.includeGlobalProfile) {
    const sys = withProfilePrompt([{ role: 'system', content: '' }], loadProfile(libraryPath))[0]?.content?.trim()
    if (sys) parts.push(sys)
  }

  parts.push(`# 你的长期记忆（来自你的私有记忆空间）\n${memory}`)
  const ownerFactsBlock = buildConfirmedOwnerFactsBlock(libraryPath)
  if (ownerFactsBlock) parts.push(ownerFactsBlock)
  parts.push(SAFETY_PROMPT)
  if (opts.scope === 'private') {
    parts.push(`# 当前会话环境\n这是你和用户的一对一私聊（${agent.name} 专属窗口）。不相关的群聊闲聊不要主动引入。`)
  }
  return parts.filter(Boolean).join('\n\n---\n\n')
}
