import { describe, expect, it } from 'vitest'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawnCodexAppServer } from '@electron/lib/echo/team/codex-client'

it('CodexAppServerClient.close() 返回 Promise 并等待子进程退出后再 resolve', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-close-'))
  const script = path.join(home, 'idle-server.mjs')
  fs.writeFileSync(script, `
process.stdin.setEncoding('utf8');
let b='';
process.stdin.on('data', c => { b += c; let i; while((i=b.indexOf('\\n'))>=0){ const l=b.slice(0,i); b=b.slice(i+1); if(!l) continue; const m=JSON.parse(l); if(m.method==='initialize') process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{}})+'\\n'); } });
// 不监听 EOF 自动退出，模拟 fake/真实子进程需 SIGKILL 兜底
`)
  const client = await spawnCodexAppServer({
    command: process.execPath, prefixArgs: [script], args: ['app-server'],
    env: { CODEX_HOME: home }, requestTimeoutMs: 3000,
  })
  const closeResult = client.close()
  expect(closeResult).toBeInstanceOf(Promise)
  await closeResult
  // close 完成后子进程应当已经退出（不存在或信号终止），不会继续锁住 cwd
  let alive = true
  try { process.kill(client.pid!, 0) } catch { alive = false }
  expect(alive).toBe(false)
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
}, 10_000)
