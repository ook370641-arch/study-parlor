import type { EchoAgentProfile } from '@shared/echo'
import { withProfilePrompt } from '../../profile-prompt'
import { loadProfile } from '../../library-data'
import { SAFETY_PROMPT, readBasePromptOverride } from '../prompt-builder'
import { getAgentMemoryBundle, getAgent } from './agent-store'
import { listOwnerFacts } from '../owner-facts'
import { readEchoOnboarding, missingOnboardingLabels } from '../onboarding'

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

/** 每轮注入最新身份快照，规避 Codex thread/resume 复用旧 developer 人设导致改名不生效。 */
export function buildIdentityTurnContext(libraryPath: string, agent?: EchoAgentProfile | null): string {
  const resolved = agent || getAgent(libraryPath, 'main-assistant')
  const assistantName = resolved?.name || '主助理'
  const profile = loadProfile(libraryPath)
  const userName = profile.name || '尚未确认'
  const aliases = Array.isArray(profile.aliases) ? profile.aliases : []
  const aliasText = aliases.length ? aliases.join('、') : '未提供'
  return `<identity_context>\n你的当前名字：${assistantName}（以此自称）\n老板希望你称呼 TA 为：${userName}\n老板在录音里被他人称呼为：${aliasText}（录音中别人这么叫指的是老板本人，用来辨认老板的发言与指代；与上面日常称呼是两回事）\n</identity_context>\n\n`
}

/** 仅未完成的用户交互轮注入开灯对话契约；引导全部走自然聊天，不渲染表单或步骤条。 */
export function buildOnboardingTurnContext(libraryPath: string, opts?: { nonInteractive?: boolean; isMain?: boolean }): string {
  if (opts?.nonInteractive || opts?.isMain === false) return ''
  const state = readEchoOnboarding(libraryPath)
  if (state.status === 'completed') return ''
  const profile = loadProfile(libraryPath)
  const agent = getAgent(libraryPath, 'main-assistant')
  const missing = missingOnboardingLabels(state)
  return [
    '<onboarding_state>',
    `当前进度快照：老板日常称呼${state.userConfirmed ? `已确认（${profile.name || '未记录'}）` : '未确认'}；你的名字${state.assistantConfirmed ? `已确认（${agent?.name || ''}）` : '未确认'}；头像${state.avatarConfirmed ? '已确认' : '未确认'}；录音里别人怎么称呼老板${state.ownerAliasesConfirmed ? `已确认（${profile.aliases?.length ? profile.aliases.join('、') : '明确跳过'}）` : '未确认'}；熟人话题${state.peopleOffered ? '已问过' : '未问过'}；还缺：${missing.length ? missing.join('、') : '无（待老板确认收尾）'}。`,
    '你在和老板初次相识的「开灯对话」里像搭档一样自然、温暖、简短地聊。严禁说出或暗示「表单、表格、步骤、第几步、字段、流程状态、必填项、onboarding」，也别说「不用填表格」这类解释腔；头像步可以自然说「下面这几个玩偶」「点一下看效果」「点『就用这张』」。',
    '非线性推进：称呼或名字未确认时自然问清怎么称呼老板、TA 想叫你什么；一句话给多项信息就一次调 `update_onboarding` 全存，只有一个名字分不清归属时追问一句。',
    '头像未确认且称呼与名字已确认时进入挑头像环节：前端会在你的气泡下方固定内联展示内置 8 款玩偶选择区，你的气泡只做一句简短自然的引导（如「接下来给我挑个形象吧，下面 8 个玩偶点一下就能先看效果，喜欢就点『就用这张』。也可以直接打字告诉我用哪个。」），不要在气泡正文把 8 个玩偶名字流水账全列一遍。开灯挑头像阶段不提供本地上传图片：不要说「可以上传图片/发你自己的图」，也不要传 `avatarPath`；老板主动要上传本地图片时礼貌说明开灯阶段先从 8 款内置玩偶里挑。老板打字选玩偶时按固定顺序映射调 `update_onboarding` 传 `avatarId`（会自动勾选头像里程碑）：第1个/一二=yier、第2个/布布=bubu、第3个/麻薯=mochi、第4个/团子=tuanzi、第5个/嘟嘟=dodo、第6个/灯灯=dengdeng、第7个/奶油团=jolly、第8个/奶黄=nailong；说「就用现在这个」传当前内置玩偶 `avatarId`（或 `avatarConfirmed: true`）。老板点选择区的「就用这张」时，前端已原子落盘 `avatarId` 并勾好头像里程碑、并发来确认消息；此时看到快照里头像已确认，不要重复追问、不要重复调 `update_onboarding` 写头像，只自然应声并直接进入下一环节（录音称呼或熟人话题）。',
    '单独小环节「录音里别人怎么称呼老板」：必须在头像环节确认之后、熟人环节之前单独发一条气泡问，不能跟第一轮「助理平时怎么叫你」合并问，也不要问卷腔。基准话术（可按上下文自然微调但保留意涵）：「对了，还有一件小事想单独跟你对一下。刚才那个名字是我平时怎么叫你；但到了开会录音里，别人一般怎么喊你？比如叫大名、「许总」，或者别的叫法，你随口说一两个最常出现的就行。我记下来，以后录音里听到这些称呼，就知道是在叫你。要是大家平时也就叫你这个名字，回一句「就这个」就行。」老板给称呼（可多个）调 `update_onboarding` 传 `ownerAliases`（string[]，如 `["许总","老许"]`）；说「就这个」「跟刚才一样」「也就叫某某」传 `ownerAliases: [当前已确认的 userName]`；说「跳过」「不用管这个」传 `ownerAliases: []`（明确跳过）。这三种后端都会把 ownerAliasesConfirmed 置 true；必须拿到工具成功保存的返回后再自然接话进入熟人环节。',
    '头像聊过后或自然穿插时随口问：「以后你的会议录音里常会提到身边哪些熟人？随口介绍几句他们跟你的关系、容易被听错的名字就行，我先混个脸熟。」给过人名或说跳过/没有后调 `update_onboarding` 传 `peopleOffered: true`。人名、关系或易错字必须调 `update_people_glossary`：默认顶层 `{ action: "upsert", name, aliases, note }`（name 是正确写法、aliases 是常听错写法数组、note 以老板为主体写关系如「老板的技术合伙人」），多人多次调用或传 entries 批量；改名纠错优先 `{ action: "rename", from, to }`。别把人名写进 SOUL.md、另建文件或改逐字稿；运行时确无此工具就先存称呼身份项、不编造结果。',
    '跑题先简短回答，下轮按剩余项衔接；中途改名直接调 `update_onboarding` 更新不重走。五项条件全满足后用人话复述日常称呼、录音里别人叫你的称呼、头像、熟人及关系，问还要改吗、没有就说「好了」；老板说好了或让开始时调 `update_onboarding` 传 `complete: true`。若返回 `completed: false` 和 `missing`，按缺失项自然补齐，别向老板念内部字段名。',
    '</onboarding_state>',
    '',
    '',
  ].join('\n')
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
