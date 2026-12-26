export function classifyIngestFailure(raw: unknown, opts?: { stage?: string }): { message: string; detail: string } {
  const rawText = raw instanceof Error
    ? (raw.message || String(raw))
    : typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object' && typeof (raw as { message?: unknown }).message === 'string'
        ? (raw as { message: string }).message
        : String(raw ?? '')
  const detail = (rawText || '未知错误').slice(0, 2000)
  if (/文件超过|大小超过|maxBytes|超过\s*\d+\s*(?:mb|gb)|文件大小上限/i.test(rawText)) {
    const firstLine = rawText.split(/\r?\n/)[0]
      .replace(/[a-z]:\\[^\s，。；）)]*/gi, '')
      .replace(/\s+at\s+.*$/i, '')
      .trim()
    const message = /文件超过|上限/.test(firstLine) && firstLine.length <= 160
      ? firstLine
      : '文件大小超过上限，建议压缩或切分成较短片段后再导入'
    return { message, detail }
  }
  if (/\b401\b|invalid[ _-]?api[ _-]?key|unauthorized|鉴权|未授权|密钥无效/i.test(rawText)) {
    return { message: '语音识别失败：识别服务 Key 无效或未授权（401），请到「设置 → 模型与语音识别」检查 API Key', detail }
  }
  if (/\b403\b|forbidden|权限|拒绝访问/i.test(rawText)) {
    return { message: '语音识别失败：服务拒绝访问（403），请检查服务权限或模型开通状态', detail }
  }
  if (/\b429\b|rate[ _-]?limit|too many requests|并发|余额|quota|额度不足/i.test(rawText)) {
    return { message: '语音识别失败：服务额度不足或请求过于频繁，请稍后重试或检查账户额度', detail }
  }
  if (/timeout|etimedout|超时|timed out|网络超时/i.test(rawText)) {
    return { message: '转写服务网络超时，请检查网络后点击重试', detail }
  }
  if (/ffmpeg|invalid data found|error opening|transcod|转码失败|解码失败/i.test(rawText) || opts?.stage === 'transcoding') {
    return { message: '音频转码失败：文件已损坏或格式不支持，建议重新导出为 MP3 / M4A / WAV 后重试', detail }
  }
  return { message: '转写失败：处理录音时发生错误，可点击重试；若多次失败请检查音频文件', detail }
}
