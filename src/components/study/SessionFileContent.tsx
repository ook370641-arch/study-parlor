import { useCallback, useEffect, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { MarkdownRenderer } from '@/components/md/MarkdownRenderer'
import { SVGRenderer } from '@/components/SVGRenderer'
import { useStore } from '@/store'

type Props = { dirName: string; sessionNumber: number; fileName: string; title: string; version?: number; hideHeader?: boolean }

export function stripLeadingReportMetaHeading(body: string): string {
  const frontmatterMatch = body.match(/^(\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?)/)
  const prefix = frontmatterMatch ? frontmatterMatch[0] : ''
  let rest = body.slice(prefix.length)
  const h1Match = rest.match(/^\s*#\s+[^\n]*(?:\r?\n|$)/)
  if (!h1Match) return body
  rest = rest.slice(h1Match[0].length)
  const sessionH2Match = rest.match(/^\s*##\s*(?:第\s*\d+\s*次(?:学习)?|学习记录|[\d-]+\s*学习)[^\n]*(?:\r?\n|$)/)
  if (sessionH2Match) rest = rest.slice(sessionH2Match[0].length)
  return prefix + rest.replace(/^(?:[ \t]*\r?\n)+/, '')
}

export function SessionFileContent({ dirName, sessionNumber, fileName, title, version = 0, hideHeader = false }: Props) {
  const theme = useStore(state => state.briefingTheme)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ loading: boolean; content: string | null; mimeType: string; error: string | null }>({
    loading: true, content: null, mimeType: 'text/markdown', error: null,
  })
  const retry = useCallback(() => setAttempt(value => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setState(previous => ({ ...previous, loading: true, error: null }))
    ipc.readSessionFile({ dirName, sessionNumber, fileName })
      .then(result => {
        if (!cancelled) setState({ loading: false, content: result.content, mimeType: result.mimeType ?? 'text/markdown', error: null })
      })
      .catch(error => {
        if (!cancelled) setState(previous => ({ ...previous, loading: false, error: String(error?.message ?? error ?? '读取失败') }))
      })
    return () => { cancelled = true }
  }, [dirName, sessionNumber, fileName, attempt, version])

  if (state.loading) return <div data-testid="session-file-loading" className="p-8 text-center opacity-60">正在读取记忆…</div>
  if (state.error) return <div role="alert" className="p-8 text-center"><p>{state.error}</p><button type="button" data-testid="session-file-retry" onClick={retry} className="mt-3 text-ember underline">重试</button></div>
  if (!state.content) return <div data-testid="session-file-empty" className="p-8 text-center opacity-60">这份文件没有正文。</div>
  if (fileName.endsWith('.svg')) return <SVGRenderer source={state.content} />
  if (state.mimeType.startsWith('image/')) return <img src={`data:${state.mimeType};base64,${state.content}`} alt={title} />
  const isAcademic = theme !== 'newspaper'
  return (
    <div className={`study-session-file briefing-article-body px-8 py-4 ${isAcademic ? '' : 'briefing-body-newspaper'}`}>
      <MarkdownRenderer content={hideHeader ? stripLeadingReportMetaHeading(state.content) : state.content} fileName={fileName} hideHeader={hideHeader} />
    </div>
  )
}
