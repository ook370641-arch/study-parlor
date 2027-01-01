import { protocol } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { getEchoDir } from './echo/storage'
import { ECHO_AVATAR_SCHEME } from '../../src/lib/echo-avatar-url'

export { ECHO_AVATAR_SCHEME, echoAvatarDisplayUrl } from '../../src/lib/echo-avatar-url'

export function resolveEchoAvatarFile(url: string, libraryPath: string): string | null {
  if (typeof url !== 'string' || !url || !libraryPath) return null
  if (url.includes('..') || url.includes('\\')) return null
  let decoded = ''
  try { decoded = decodeURIComponent(url) } catch { return null }
  if (decoded.includes('..') || decoded.includes('\\')) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== `${ECHO_AVATAR_SCHEME}:`) return null
    if (parsed.hostname.toLowerCase() !== 'local') return null
    if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return null
    const segs = parsed.pathname.split('/')
    if (segs.length !== 3 || segs[0] !== '') return null
    const agentId = segs[1]
    if (!/^[a-zA-Z0-9_-]+$/.test(agentId) || segs[2] !== 'avatar.webp') return null
    const agentsRoot = path.resolve(getEchoDir(libraryPath), 'agents')
    const abs = path.resolve(agentsRoot, agentId, 'avatar.webp')
    const rel = path.relative(agentsRoot, abs)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
    if (path.dirname(abs) !== path.resolve(agentsRoot, agentId) || path.basename(abs) !== 'avatar.webp') return null
    return abs
  } catch {
    return null
  }
}

export function handleEchoAvatarRequest(url: string, libraryPath: string): Response {
  const abs = resolveEchoAvatarFile(url, libraryPath)
  if (!abs) return new Response('Not Found', { status: 404 })
  try {
    if (!fs.statSync(abs).isFile()) return new Response('Not Found', { status: 404 })
    const buf = fs.readFileSync(abs)
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': String(buf.byteLength),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}

export function registerEchoAvatarSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ECHO_AVATAR_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: false, stream: true },
    },
  ])
}

export function registerEchoAvatarProtocol(getLibraryPath: () => string): void {
  protocol.handle(ECHO_AVATAR_SCHEME, request => handleEchoAvatarRequest(request.url, getLibraryPath()))
}
