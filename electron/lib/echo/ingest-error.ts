export type IngestFailureClassifyOpts = { stage?: string; timeout?: boolean }

function rawErrorText(raw: unknown): string {
  return raw instanceof Error
    ? (raw.message || String(raw))
    : typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object' && typeof (raw as { message?: unknown }).message === 'string'
        ? (raw as { message: string }).message
        : String(raw ?? '')
}

export function classifyIngestFailure(raw: unknown, opts?: IngestFailureClassifyOpts): { message: string; detail: string } {
  const rawText = rawErrorText(raw)
  const detail = (rawText || '未知错误').slice(0, 2000)
  if (opts?.timeout || (raw && typeof raw === 'object' && (raw as { isIngestTimeout?: boolean }).isIngestTimeout)) {
    return { message: '处理超时，可点击重试', detail }
  }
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
  if (/无法解密|解密失败|密钥文件|未配置.{0,12}(?:API\s*Key|Key|密钥)/i.test(rawText)) {
    return {
      message: /无法解密|解密失败|密钥文件/.test(rawText)
        ? '百炼 API Key 无法在本机解密：请到「设置 → 点亮灯火」重新输入并保存 API Key，再点「重试」'
        : '未配置百炼 API Key：请到「设置 → 点亮灯火」语音识别卡片填写并保存 API Key，再点「重试」',
      detail,
    }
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
  const cleanFirst = rawText.split(/\r?\n/)[0]
    .replace(/sk-[A-Za-z0-9]{6,}/g, 'sk-***')
    .replace(/\b[A-Za-z0-9_-]{28,}\b/g, '[已隐藏]')
    .replace(/[a-z]:\\[^\s，。；）)]*/gi, '')
    .trim()
  const message = cleanFirst
    ? `转写失败：${cleanFirst.slice(0, 100)}${cleanFirst.length > 100 ? '…' : ''}（可点击重试）`
    : '转写失败：处理录音时发生错误，可点击重试'
  return { message, detail }
}

/** 判断是否为阶段内可自动重试的瞬时网络/限流/服务端波动错误。 */
export function isRetryableIngestError(raw: unknown, opts?: { stage?: string }): boolean {
  const text = rawErrorText(raw)
  if (!text) return false
  if (/取消|aborted?|重置中|reset epoch|epoch.*stale|百炼语音识别超时（超过/i.test(text)) return false
  // 转码阶段本地 ffmpeg 失败不自动重跑（重试无意义）
  if (opts?.stage === 'transcoding' || /ffmpeg|转码失败/i.test(text)) {
    return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|\b5\d{2}\b|network/i.test(text)
  }
  if (/401|403|InvalidApiKey|unauthorized|forbidden|鉴权|未授权|无权|密钥无效|权限|未配置.{0,12}(?:Key|密钥)|无法解密|解密失败/i.test(text)) return false
  if (/文件超过|大小上限|超过\s*\d+\s*MB|不支持的音频格式|格式不支持|已损坏/i.test(text)) return false
  // 429 若明确余额/欠费则不重试；一般 quota 额度耗尽同样不重试，仅限流重试
  if (/余额|欠费|额度不足|quota.*exceeded|insufficient.*quota/i.test(text)) return false
  if (/\b429\b|rate[ _-]?limit|too many requests/i.test(text)) return true
  if (/\b5\d{2}\b/.test(text)) return true
  if (/ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|EPIPE|UND_ERR_\w+|socket hang up/i.test(text)) return true
  if (/network|fetch failed|网络波动|网络连接失败|连接被重置/i.test(text)) return true
  if (/(?:上传|下载|上传凭证|临时凭证|查询百炼转写进度|提交百炼转写任务|请求)[^。；]{0,20}超时/i.test(text)) return true
  return false
}
