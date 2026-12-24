import path from 'node:path'
import { assertInsideEchoDir, getEchoDir } from '../storage'

export const MAIN_AGENT_ID = 'main-assistant'
export const MAIN_ROOM_ID = 'main'
export const MAIN_ROOM_KEY = 'room'
export const privateScopeKey = (agentId: string) => `private:${agentId}`
export const MAIN_PRIVATE_THREAD_ID = 'private-main-assistant'
export const roomThreadIdFor = (agentId: string) => `room-${agentId}`
export const privateThreadIdFor = (agentId: string) => `private-${agentId}`

const SAFE_AGENT_ID = /^[a-zA-Z0-9-]{3,64}$/

export function assertSafeAgentId(agentId: string): string {
  if (!SAFE_AGENT_ID.test(agentId)) throw new Error(`非法 Agent ID：${agentId}`)
  return agentId
}

export function getAgentsRoot(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'agents'))
}

export function getAgentPaths(libraryPath: string, agentId: string) {
  assertSafeAgentId(agentId)
  const dir = assertInsideEchoDir(libraryPath, path.join(getAgentsRoot(libraryPath), agentId))
  return {
    dir,
    metaPath: path.join(dir, 'agent.json'),
    soulPath: path.join(dir, 'SOUL.md'),
    memoryIndexPath: path.join(dir, 'MEMORY.md'),
    memoryDir: path.join(dir, 'memory'),
    workspaceDir: path.join(dir, 'workspace'),
    artifactsDir: path.join(dir, 'artifacts'),
  }
}

export function assertInsideAgentSpace(libraryPath: string, agentId: string, target: string): string {
  const base = getAgentPaths(libraryPath, agentId).dir
  const resolved = path.resolve(target)
  if (resolved !== base && !resolved.startsWith(base + path.sep)) throw new Error('禁止访问其他 Agent 的空间')
  return assertInsideEchoDir(libraryPath, resolved)
}

export function getTeamThreadsDir(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'team-threads'))
}

export function getTeamThreadPath(libraryPath: string, threadId: string): string {
  if (!/^[a-zA-Z0-9-]{3,80}$/.test(threadId)) throw new Error(`非法 Team 线程 ID：${threadId}`)
  return path.join(getTeamThreadsDir(libraryPath), `${threadId}.json`)
}

export function getRoomItemsPath(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'rooms', 'main-items.json'))
}

export function getRoomMetaPath(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'rooms', 'main.json'))
}
