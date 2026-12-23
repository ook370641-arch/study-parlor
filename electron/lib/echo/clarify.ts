export type ClarifyOption = { label: string; description?: string }
export type ClarifySpec = { question: string; options: ClarifyOption[] }

const pending = new Map<string, { resolve: (ans: string) => void; cleanup: () => void }>()

export function requestClarification(callId: string, _spec: ClarifySpec, signal: AbortSignal): Promise<string> {
  if (signal.aborted) return Promise.reject(Object.assign(new Error('用户中止'), { name: 'AbortError' }))
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      pending.delete(callId)
      reject(Object.assign(new Error('用户中止'), { name: 'AbortError' }))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('等待用户回答超时（15 分钟）'))
    }, 15 * 60 * 1000)
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pending.set(callId, {
      resolve: ans => { cleanup(); pending.delete(callId); resolve(ans) },
      cleanup: () => { cleanup(); pending.delete(callId) },
    })
  })
}

export function answerClarification(callId: string, answer: string): boolean {
  const p = pending.get(callId)
  if (!p) return false
  pending.delete(callId)
  p.resolve(answer.trim() || '（用户未补充说明，请按合理默认继续）')
  return true
}

export function pendingClarifyCount(): number {
  return pending.size
}

export function isClarificationPending(callId: string): boolean {
  return pending.has(callId)
}
