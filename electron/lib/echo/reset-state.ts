export const ECHO_RESET_BUSY_MESSAGE = '正在重置点亮灯火数据，请稍后再试'

const SUPPRESS_EVENT_AFTER_RESET_MS = 3000

let currentResetEpoch = 0
let resetting = false
let lastResetFinishedAt = 0

export function beginEchoReset(): number {
  resetting = true
  currentResetEpoch += 1
  return currentResetEpoch
}

export function endEchoReset(): void {
  resetting = false
  lastResetFinishedAt = Date.now()
}

export function getEchoResetEpoch(): number {
  return currentResetEpoch
}

export function isEchoResetting(): boolean {
  return resetting
}

/** 重置期间以及刚结束后的短窗口内丢弃旧 inflight 简报/事件注入。 */
export function shouldSuppressEchoAgentEvent(): boolean {
  return resetting || (lastResetFinishedAt > 0 && Date.now() - lastResetFinishedAt < SUPPRESS_EVENT_AFTER_RESET_MS)
}
