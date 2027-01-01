import fs from 'node:fs'
import path from 'node:path'
import * as electron from 'electron'
import type {
  EchoOnboardingState,
  EchoOnboardingSnapshot,
  EchoOnboardingUpdateInput,
  EchoOnboardingUpdateResult,
} from '@shared/echo'
import type { Profile } from '@shared/index'
import { cleanProfileAliases, loadProfile, saveProfile } from '../library-data'
import { getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { getAgent, upsertAgent, MAIN_AGENT_ID } from './team/agent-store'

export type {
  EchoOnboardingState,
  EchoOnboardingSnapshot,
  EchoOnboardingUpdateInput,
  EchoOnboardingUpdateResult,
}

export const ECHO_ONBOARDING_OPENING_TEXT = '嗨，我醒过来了。咱们还不认识——你希望我平时怎么称呼你？也顺手给我起个名字吧。'
export const ECHO_ONBOARDING_REQUIRED_MESSAGE = '请完成 onboarding 后导入'
export const ECHO_AVATAR_BUILTIN_IDS = ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'] as const

const BUILTIN_SET = new Set<string>(ECHO_AVATAR_BUILTIN_IDS)
const AVATAR_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp'])
const MAX_AVATAR_BYTES = 5 * 1024 * 1024
const INPUT_KEYS = new Set(['userName', 'assistantName', 'avatarId', 'avatarPath', 'avatarConfirmed', 'ownerAliases', 'peopleOffered', 'complete'])
const SOUL_BLOCK_RE = /<!-- echo-identity:start -->[\s\S]*?<!-- echo-identity:end -->/

export type OnboardingDeps = {
  convertAvatar?: (sourcePath: string, destPath: string) => void
  saveProfileFn?: (libraryPath: string, profile: Profile) => void
}

type OnboardingListener = (snapshot: EchoOnboardingSnapshot, libraryPath: string) => void
const listeners = new Set<OnboardingListener>()

export function onboardingPathFor(libraryPath: string): string {
  return path.join(getEchoDir(libraryPath), 'onboarding.json')
}

export function defaultEchoOnboardingState(now = new Date().toISOString()): EchoOnboardingState {
  return {
    version: 1,
    status: 'pending',
    userConfirmed: false,
    assistantConfirmed: false,
    avatarConfirmed: false,
    ownerAliasesConfirmed: false,
    peopleOffered: false,
    startedAt: now,
  }
}

function normalizeOnboardingState(raw: Partial<EchoOnboardingState> | null, profileAliases?: string[]): EchoOnboardingState {
  const base = defaultEchoOnboardingState()
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return base
  const status = raw.status === 'completed' ? 'completed' : 'pending'
  return {
    version: 1,
    status,
    userConfirmed: raw.userConfirmed === true,
    assistantConfirmed: raw.assistantConfirmed === true,
    avatarConfirmed: raw.avatarConfirmed === true,
    ownerAliasesConfirmed: typeof raw.ownerAliasesConfirmed === 'boolean'
      ? raw.ownerAliasesConfirmed
      : status === 'completed'
        ? true
        : Array.isArray(profileAliases) && profileAliases.length > 0,
    peopleOffered: raw.peopleOffered === true,
    ...(typeof raw.openingMessageId === 'string' && raw.openingMessageId ? { openingMessageId: raw.openingMessageId } : {}),
    startedAt: typeof raw.startedAt === 'string' && raw.startedAt ? raw.startedAt : base.startedAt,
    ...(typeof raw.completedAt === 'string' && raw.completedAt ? { completedAt: raw.completedAt } : {}),
  }
}

export function readEchoOnboarding(libraryPath: string): EchoOnboardingState {
  return normalizeOnboardingState(
    readJsonSafe<Partial<EchoOnboardingState> | null>(onboardingPathFor(libraryPath), null),
    loadProfile(libraryPath).aliases,
  )
}

export function isEchoOnboardingCompleted(libraryPath: string): boolean {
  return readEchoOnboarding(libraryPath).status === 'completed'
}

export function assertOnboardingCompleted(libraryPath: string): void {
  if (!isEchoOnboardingCompleted(libraryPath)) {
    const err = new Error(ECHO_ONBOARDING_REQUIRED_MESSAGE) as Error & { code: string }
    err.code = 'ONBOARDING_REQUIRED'
    throw err
  }
}

export function getEchoOnboardingSnapshot(libraryPath: string): EchoOnboardingSnapshot {
  const state = readEchoOnboarding(libraryPath)
  const profile = loadProfile(libraryPath)
  const agent = getAgent(libraryPath, MAIN_AGENT_ID)
  return {
    state,
    userName: profile.name || '',
    assistantName: agent?.name || '主助理',
    avatarId: agent?.avatarId || 'dengdeng',
    ...(agent?.avatarPath ? { avatarPath: agent.avatarPath } : {}),
  }
}

export function onEchoOnboardingChanged(listener: OnboardingListener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function writeOnboardingState(libraryPath: string, state: EchoOnboardingState): EchoOnboardingSnapshot {
  writeJsonAtomic(onboardingPathFor(libraryPath), state)
  const snapshot = getEchoOnboardingSnapshot(libraryPath)
  for (const listener of [...listeners]) {
    try { listener(snapshot, libraryPath) } catch { /* 单个订阅者异常不影响其余窗口 */ }
  }
  return snapshot
}

export function resetEchoOnboarding(libraryPath: string): EchoOnboardingSnapshot {
  return writeOnboardingState(libraryPath, defaultEchoOnboardingState())
}

export function markEchoOnboardingOpeningMessage(libraryPath: string, messageId: string): void {
  const cur = readEchoOnboarding(libraryPath)
  if (cur.openingMessageId === messageId) return
  writeOnboardingState(libraryPath, { ...cur, openingMessageId: messageId })
}

export function buildAssistantIdentitySoulBlock(assistantName: string): string {
  return [
    '<!-- echo-identity:start -->',
    '## 我是谁（由开灯对话维护）',
    `- 我的名字：${assistantName}`,
    `- 自我称呼时使用「${assistantName}」，不用默认代号「主助理」自称。`,
    '<!-- echo-identity:end -->',
  ].join('\n')
}

export function updateSoulIdentityBlock(currentSoul: string, assistantName: string): string {
  const soul = typeof currentSoul === 'string' ? currentSoul : ''
  const block = buildAssistantIdentitySoulBlock(assistantName)
  if (SOUL_BLOCK_RE.test(soul)) return soul.replace(SOUL_BLOCK_RE, block)
  return soul.trim() ? `${block}\n\n${soul}` : `${block}\n`
}

function defaultConvertAvatarToWebp(sourcePath: string, destPath: string): void {
  type NativeImageLike = {
    isEmpty(): boolean
    getSize(): { width: number; height: number }
    crop(rect: { x: number; y: number; width: number; height: number }): NativeImageLike
    resize(opts: { width: number; height: number; quality?: 'good' | 'better' | 'best' }): NativeImageLike
    toPNG(): Buffer
  }
  const nativeImage = (electron as unknown as { nativeImage?: { createFromPath(p: string): NativeImageLike } }).nativeImage
  if (!nativeImage) throw new Error('当前运行环境不支持 nativeImage 头像处理')
  let img = nativeImage.createFromPath(sourcePath)
  if (img.isEmpty()) throw new Error('无法读取所选头像图片')
  const size = img.getSize()
  const side = Math.min(size.width, size.height)
  if (side > 0 && (size.width !== side || size.height !== side)) {
    img = img.crop({ x: Math.floor((size.width - side) / 2), y: Math.floor((size.height - side) / 2), width: side, height: side })
  }
  const png = img.resize({ width: 256, height: 256, quality: 'good' }).toPNG()
  // Electron NativeImage 无 toWebP；用已有 @napi-rs/canvas 将缩放后的 PNG 编码为 webp，懒加载避免拖慢首屏。
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createCanvas, Image } = require('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
  const canvas = createCanvas(256, 256)
  const ctx = canvas.getContext('2d')
  const image = new Image()
  image.src = png
  ctx.drawImage(image as never, 0, 0, 256, 256)
  fs.writeFileSync(destPath, canvas.toBuffer('image/webp'))
}

export function missingOnboardingLabels(state: EchoOnboardingState): string[] {
  const missing: string[] = []
  if (!state.userConfirmed) missing.push('老板称呼')
  if (!state.assistantConfirmed) missing.push('助手名字')
  if (!state.avatarConfirmed) missing.push('头像')
  if (!state.ownerAliasesConfirmed) missing.push('录音里别人怎么称呼你（或确认跳过）')
  if (!state.peopleOffered) missing.push('熟人介绍')
  return missing
}

function failResult(libraryPath: string, error: string): EchoOnboardingUpdateResult {
  const snap = getEchoOnboardingSnapshot(libraryPath)
  return { ...snap, ok: false, completed: snap.state.status === 'completed', missing: missingOnboardingLabels(snap.state), error }
}

export function applyOnboardingUpdate(
  libraryPath: string,
  input: EchoOnboardingUpdateInput,
  deps: OnboardingDeps = {},
): EchoOnboardingUpdateResult {
  const before = getEchoOnboardingSnapshot(libraryPath)
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failResult(libraryPath, '更新参数必须是对象')
  for (const k of Object.keys(input)) {
    if (!INPUT_KEYS.has(k)) return failResult(libraryPath, `不支持的参数：${k}`)
  }

  const cleanName = (value: unknown): string | undefined | null => {
    if (value === undefined || value === null) return undefined
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    if (!trimmed) return undefined
    if (trimmed.length > 24) return null
    return trimmed
  }
  const userName = cleanName(input.userName)
  if (userName === null) return failResult(libraryPath, '老板称呼须为 1–24 个字符')
  const assistantName = cleanName(input.assistantName)
  if (assistantName === null) return failResult(libraryPath, '助手名字须为 1–24 个字符')
  if ((input.userName !== undefined && typeof input.userName !== 'string') || (input.assistantName !== undefined && typeof input.assistantName !== 'string')) {
    return failResult(libraryPath, '名字参数必须是字符串')
  }

  let nextAvatarId: string | undefined
  if (typeof input.avatarId === 'string' && input.avatarId.trim()) {
    if (!BUILTIN_SET.has(input.avatarId.trim())) return failResult(libraryPath, '头像形象 ID 不在内置 8 款范围内')
    nextAvatarId = input.avatarId.trim()
  } else if (input.avatarId !== undefined && typeof input.avatarId !== 'string') {
    return failResult(libraryPath, 'avatarId 必须是字符串')
  }

  const hasOwnerAliases = input.ownerAliases !== undefined
  if (hasOwnerAliases && !Array.isArray(input.ownerAliases)) return failResult(libraryPath, 'ownerAliases 必须是字符串数组')
  const nextOwnerAliases = hasOwnerAliases ? cleanProfileAliases(input.ownerAliases) : undefined

  const customSource = typeof input.avatarPath === 'string' ? input.avatarPath.trim() : ''
  if (input.avatarPath !== undefined && typeof input.avatarPath !== 'string') return failResult(libraryPath, 'avatarPath 必须是本地图片路径')
  const avatarDir = path.join(getEchoDir(libraryPath), 'agents', MAIN_AGENT_ID)
  const finalAvatarPath = path.join(avatarDir, 'avatar.webp')
  let stagedAvatar: string | undefined
  if (customSource) {
    try {
      const st = fs.statSync(customSource)
      if (!st.isFile()) return failResult(libraryPath, '所选头像路径不是文件')
      if (!AVATAR_EXTS.has(path.extname(customSource).toLowerCase())) return failResult(libraryPath, '头像图片仅支持 png/jpg/jpeg/webp/bmp')
      if (st.size > MAX_AVATAR_BYTES) return failResult(libraryPath, '头像图片大小不能超过 5MB')
      fs.mkdirSync(avatarDir, { recursive: true })
      stagedAvatar = `${finalAvatarPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
      ;(deps.convertAvatar || defaultConvertAvatarToWebp)(customSource, stagedAvatar)
      if (!fs.existsSync(stagedAvatar)) throw new Error('头像转换未生成文件')
    } catch (err) {
      if (stagedAvatar) { try { fs.rmSync(stagedAvatar, { force: true }) } catch { /* ignore */ } }
      return failResult(libraryPath, (err as Error)?.message || '头像处理失败')
    }
  }

  try {
    const currentAgent = getAgent(libraryPath, MAIN_AGENT_ID)
    if (assistantName || nextAvatarId || customSource) {
      const mergedName = assistantName || currentAgent?.name || '主助理'
      const upsertInput: Record<string, unknown> = { id: MAIN_AGENT_ID, name: mergedName }
      if (assistantName) upsertInput.soul = updateSoulIdentityBlock(currentAgent?.soul || '', assistantName)
      if (nextAvatarId) {
        upsertInput.avatarId = nextAvatarId
        upsertInput.avatarPath = undefined
      } else if (customSource) {
        upsertInput.avatarPath = finalAvatarPath
      }
      upsertAgent(libraryPath, upsertInput as Parameters<typeof upsertAgent>[1])
    }
    if (userName || hasOwnerAliases) {
      const curProfile = loadProfile(libraryPath)
      const nextProfile: Profile = { ...curProfile }
      if (userName) nextProfile.name = userName
      if (hasOwnerAliases) nextProfile.aliases = nextOwnerAliases
      ;(deps.saveProfileFn || saveProfile)(libraryPath, nextProfile)
    }
    if (stagedAvatar) {
      fs.renameSync(stagedAvatar, finalAvatarPath)
      stagedAvatar = undefined
    }
  } catch (err) {
    if (stagedAvatar) { try { fs.rmSync(stagedAvatar, { force: true }) } catch { /* ignore */ } }
    return failResult(libraryPath, (err as Error)?.message || '保存身份失败')
  }

  const prev = before.state
  const next: EchoOnboardingState = {
    ...prev,
    userConfirmed: prev.userConfirmed || Boolean(userName),
    assistantConfirmed: prev.assistantConfirmed || Boolean(assistantName),
    avatarConfirmed: prev.avatarConfirmed || Boolean(nextAvatarId) || Boolean(customSource) || input.avatarConfirmed === true,
    ownerAliasesConfirmed: prev.ownerAliasesConfirmed || hasOwnerAliases,
    peopleOffered: prev.peopleOffered || input.peopleOffered === true,
  }
  const missing = missingOnboardingLabels(next)
  if (input.complete === true && missing.length === 0) {
    next.status = 'completed'
    if (prev.status !== 'completed' || !next.completedAt) next.completedAt = new Date().toISOString()
  }
  writeJsonAtomic(onboardingPathFor(libraryPath), next)
  const snap = getEchoOnboardingSnapshot(libraryPath)
  if (JSON.stringify(before) !== JSON.stringify(snap)) {
    for (const listener of [...listeners]) {
      try { listener(snap, libraryPath) } catch { /* 忽略单个订阅者异常 */ }
    }
  }
  return {
    ...snap,
    ok: true,
    completed: input.complete === true ? next.status === 'completed' && missing.length === 0 : snap.state.status === 'completed',
    missing,
  }
}
