import { net, protocol } from 'electron'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export const ECHO_AUDIO_SCHEME = 'sp-echo-audio'

export function registerEchoAudioSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ECHO_AUDIO_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])
}

let registered = false

export function registerEchoAudioProtocol(resolveAudioPath: (materialId: string) => string | null): void {
  if (registered) return
  registered = true
  protocol.handle(ECHO_AUDIO_SCHEME, (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'audio') return new Response('Not Found', { status: 404 })
      const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      const filePath = resolveAudioPath(id)
      if (!filePath || !fs.existsSync(filePath)) return new Response('Not Found', { status: 404 })
      const headers = new Headers()
      const range = request.headers.get('range')
      if (range) headers.set('range', range)
      return net.fetch(pathToFileURL(filePath).toString(), { headers })
    } catch {
      return new Response('Bad Request', { status: 400 })
    }
  })
}
