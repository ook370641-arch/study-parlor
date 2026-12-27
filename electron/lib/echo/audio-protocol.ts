import { protocol } from 'electron'
import fs from 'node:fs'
import { createAudioFileResponse } from './audio-file-response'

export const ECHO_AUDIO_SCHEME = 'sp-echo-audio'

export function registerEchoAudioSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ECHO_AUDIO_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
    },
  ])
}

let registered = false

export function registerEchoAudioProtocol(resolveAudioPath: (materialId: string) => string | null): void {
  if (registered) return
  registered = true
  protocol.handle(ECHO_AUDIO_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'audio') return new Response('Not Found', { status: 404 })
      const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      const filePath = resolveAudioPath(id)
      if (!filePath || !fs.existsSync(filePath)) return new Response('Not Found', { status: 404 })
      return createAudioFileResponse(filePath, request.headers.get('range'))
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
  })
}
