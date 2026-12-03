import fs from 'node:fs'
import path from 'node:path'
import { ipcMain } from 'electron'
import { buildChatBody } from '../lib/kimi'
import type { ThinkingConfig } from '../lib/kimi'
import { parseFrontmatter, serializeFrontmatter } from '../lib/frontmatter'
import { dumpRecovery } from '../lib/recovery'
import {
  buildAssistantSystemPrompt,
  buildAssistantUserPrompt,
} from '../lib/article-assistant-prompt'
import { runArticleAssistantTurn } from '../lib/article-assistant/loop'
import { buildArticleAssistantTools } from '../lib/article-assistant/tool-protocol'
import { runBlogGuideV2, runGuideV2ForBook } from '../lib/guide-v2-pipeline'
import { buildBookContextBlock } from '../lib/book-guide'
import { GUIDE_FORMAT_VERSION } from '../lib/guide-v2'
import type { AppConfig } from '../env'
import type {
  ArticleAnnotation,
  ArticleAssistantChunk,
  ArticleAssistantErrorCode,
  ArticleAssistantGuide,
  ArticleAssistantGuideFile,
  ArticleAssistantMessage,
  ArticleAssistantSessionFile,
  ArticleAssistantTerm,
  AssistantThinkingEffort,
  BookGuideContext,
  Message,
} from '@shared/index'

const assistantSessions = new Map<string, AbortController>()

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms))

// E2E deterministic mock is active only when BOTH the test NODE_ENV and the
// E2E isolation marker are set. Gating on both keeps unit tests (which run with
// NODE_ENV=test but no E2E_CONFIG_DIR) on the real code path. See rule e2e.md §1.
function isE2EMock(): boolean {
  return process.env.NODE_ENV === 'test' && !!process.env.E2E_CONFIG_DIR
}

function toThinkingConfig(effort?: AssistantThinkingEffort): ThinkingConfig {
  return effort && effort !== 'off' ? { type: 'enabled', reasoning_effort: effort } : { type: 'disabled' }
}

function typedError(code: ArticleAssistantErrorCode, message: string): Error & { code: ArticleAssistantErrorCode } {
  const err = new Error(message) as Error & { code: ArticleAssistantErrorCode }
  err.code = code
  return err
}

function promptsDir(): string {
  const candidates = [
    path.resolve(__dirname, '..', 'prompts'),
    path.resolve(__dirname, '..', '..', 'electron', 'prompts'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  throw new Error(`article-assistant prompts dir not found. Tried: ${candidates.join(', ')}`)
}

function sessionPathFor(parentPath: string, libraryPath?: string): string {
  const parsed = path.parse(parentPath)
  const base = libraryPath && !path.isAbsolute(parentPath) ? libraryPath : ''
  return path.join(base, parsed.dir, `${parsed.name}.assistant.md`)
}

function guidePathFor(parentPath: string, libraryPath?: string): string {
  const parsed = path.parse(parentPath)
  const base = libraryPath && !path.isAbsolute(parentPath) ? libraryPath : ''
  return path.join(base, parsed.dir, `${parsed.name}.guide.md`)
}

function resolveParentPath(parentPath: string, libraryPath: string): string {
  return path.isAbsolute(parentPath) ? parentPath : path.join(libraryPath, parentPath)
}

export function serializeGuide(guide: ArticleAssistantGuide): string {
  const chunks = guide.chunks.map((c, i) => {
    const terms = c.terms.length
      ? '\n\n' + c.terms.map((t) => `**上下文（context）**：${t.term}（${t.translation}）— ${t.explanation}`).join('\n\n')
      : ''
    return `## §${i + 1} ${c.heading}\n\n${c.context ?? c.summary ?? ''}${terms}`
  }).join('\n\n')
  return `# 背景\n\n${guide.background}\n\n${chunks}`
}

export function parseAssistantGuideBody(body: string): ArticleAssistantGuide | null {
  const lines = body.split('\n')
  let background = ''
  let i = 0
  if (lines[0]?.startsWith('# ')) {
    i = 1
    while (i < lines.length && lines[i].trim() === '') i++
    const bgLines: string[] = []
    while (i < lines.length && !lines[i].startsWith('## ')) {
      if (lines[i].trim()) bgLines.push(lines[i].trim())
      i++
    }
    background = bgLines.join(' ')
  }

  const chunks: ArticleAssistantChunk[] = []
  while (i < lines.length) {
    const headingMatch = lines[i].match(/^## §\d+\s+(.+)$/)
    if (!headingMatch) { i++; continue }
    const heading = headingMatch[1].trim()
    i++
    while (i < lines.length && lines[i].trim() === '') i++
    const bodyLines: string[] = []
    const terms: ArticleAssistantTerm[] = []
    while (i < lines.length && !lines[i].startsWith('## ')) {
      const line = lines[i]
      const termMatch = line.match(/^\*\*上下文（context）\*\*：(.+?)（(.+?)）—\s*(.+)$/)
      if (termMatch) {
        terms.push({ term: termMatch[1].trim(), translation: termMatch[2].trim(), explanation: termMatch[3].trim() })
      } else if (line.trim()) {
        bodyLines.push(line.trim())
      }
      i++
    }
    const text = bodyLines.join(' ')
    chunks.push({ heading, summary: text, terms })
  }

  if (!background && chunks.length === 0) return null
  return { background, chunks }
}

function assertInsideLibrary(targetPath: string, libraryPath: string): void {
  const root = path.resolve(libraryPath)
  const resolved = path.resolve(targetPath)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw typedError('SAVE_ERROR', `Refusing to write outside library: ${resolved}`)
  }
}

function splitSessionSections(body: string): string[] {
  const sections: string[] = []
  let inSnapshot = false
  let current = ''
  for (const line of body.split('\n')) {
    if (line.trim() === '<!-- snapshot:start -->') {
      inSnapshot = true
      current += line + '\n'
      continue
    }
    if (line.trim() === '<!-- snapshot:end -->') {
      inSnapshot = false
      current += line + '\n'
      continue
    }
    if (!inSnapshot && /^## (用户|助手)/.test(line)) {
      if (current.trim()) sections.push(current.trimEnd())
      current = line.slice(3) + '\n'
      continue
    }
    current += line + '\n'
  }
  if (current.trim()) sections.push(current.trimEnd())
  return sections
}

export function serializeAssistantSessionBody(messages: (ArticleAssistantMessage | import('@shared/index').WritingAssistantMessage)[]): string {
  return messages
    .map((m) => {
      const selLine =
        m.role === 'user' && 'selection' in m && m.selection?.trim()
          ? `> 选段：${m.selection.trim().replace(/\s*\n\s*/g, ' ')}\n\n`
          : ''
      const snapshotBlock =
        m.role === 'user' && m.snapshot?.trim()
          ? `<!-- snapshot:start -->\n${m.snapshot.trim()}\n<!-- snapshot:end -->\n\n`
          : ''
      const reasoningLine =
        m.role === 'assistant' && m.reasoning?.trim()
          ? `<!-- reasoning:start -->\n${m.reasoning.trim()}\n<!-- reasoning:end -->\n\n`
          : ''
      const metadata = m.role === 'assistant' ? {
        ...(m.toolActivity?.length ? { toolActivity: m.toolActivity } : {}),
        ...('searchSources' in m && m.searchSources?.length ? { searchSources: m.searchSources } : {}),
        ...('blogCards' in m && m.blogCards?.length ? { blogCards: m.blogCards } : {}),
      } : {}
      const metadataBlock = Object.keys(metadata).length
        ? `<!-- assistant-meta:start -->\n${Buffer.from(JSON.stringify(metadata), 'utf8').toString('base64')}\n<!-- assistant-meta:end -->\n\n`
        : ''
      return `## ${m.role === 'user' ? '用户' : '助手'}\n\n${selLine}${snapshotBlock}${reasoningLine}${metadataBlock}${m.content}\n`
    })
    .join('\n')
}

export function parseAssistantSessionBody(body: string): ArticleAssistantMessage[] {
  const messages: ArticleAssistantMessage[] = []
  const sections = splitSessionSections(body)
  for (const section of sections) {
    const nl = section.indexOf('\n')
    const heading = (nl === -1 ? section : section.slice(0, nl)).trim()
    let content = (nl === -1 ? '' : section.slice(nl + 1)).trim()
    if (heading.startsWith('用户')) {
      let selection: string | undefined
      let snapshot: string | undefined
      if (content.startsWith('> 选段：')) {
        const lineEnd = content.indexOf('\n')
        selection = content.slice('> 选段：'.length, lineEnd === -1 ? undefined : lineEnd).trim()
        content = (lineEnd === -1 ? '' : content.slice(lineEnd + 1)).trim()
      }
      if (content.startsWith('<!-- snapshot:start -->')) {
        const startTagEnd = content.indexOf('\n')
        const afterStart = content.slice(startTagEnd + 1)
        const endIdx = afterStart.indexOf('\n<!-- snapshot:end -->')
        if (endIdx !== -1) {
          snapshot = afterStart.slice(0, endIdx).trim()
          const afterEnd = afterStart.slice(endIdx + '\n<!-- snapshot:end -->'.length)
          content = afterEnd.trim()
        }
      }
      messages.push({ role: 'user', content, selection, snapshot })
    } else if (heading.startsWith('助手')) {
      let reasoning: string | undefined
      let metadata: Pick<ArticleAssistantMessage, 'toolActivity' | 'searchSources' | 'blogCards'> = {}
      if (content.startsWith('<!-- reasoning:start -->')) {
        const startTagEnd = content.indexOf('\n')
        const afterStart = content.slice(startTagEnd + 1)
        const endIdx = afterStart.indexOf('\n<!-- reasoning:end -->')
        if (endIdx !== -1) {
          reasoning = afterStart.slice(0, endIdx).trim()
          const afterEnd = afterStart.slice(endIdx + '\n<!-- reasoning:end -->'.length)
          content = afterEnd.trim()
        }
      }
      if (content.startsWith('<!-- assistant-meta:start -->')) {
        const startTagEnd = content.indexOf('\n')
        const afterStart = content.slice(startTagEnd + 1)
        const endIdx = afterStart.indexOf('\n<!-- assistant-meta:end -->')
        if (endIdx !== -1) {
          try {
            const parsed = JSON.parse(Buffer.from(afterStart.slice(0, endIdx).trim(), 'base64').toString('utf8'))
            metadata = {
              ...(Array.isArray(parsed.toolActivity) ? { toolActivity: parsed.toolActivity } : {}),
              ...(Array.isArray(parsed.searchSources) ? { searchSources: parsed.searchSources } : {}),
              ...(Array.isArray(parsed.blogCards) ? { blogCards: parsed.blogCards } : {}),
            }
          } catch { /* 元数据损坏时仍保留正文 */ }
          content = afterStart.slice(endIdx + '\n<!-- assistant-meta:end -->'.length).trim()
        }
      }
      messages.push({ role: 'assistant', content, reasoning, ...metadata })
    }
  }
  return messages
}

export function registerArticleAssistantIpc(cfg: AppConfig) {
  ipcMain.handle(
    'articleAssistant:generateGuide',
    async (event, args: {
      sessionId?: string
      articleContent: string
      articleType: 'anthropic-article' | 'book-chapter'
      articleTitle?: string
      entriesTotal?: number
      bookContext?: BookGuideContext
    }) => {
      const send = (channel: string, ...payload: unknown[]) => {
        if (event.sender.isDestroyed()) return
        event.sender.send(channel, ...payload)
      }
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

      // E2E deterministic mock: return a fixed valid guide without calling the LLM.
      if (isE2EMock()) {
        // 博客 v2 mock：合成三阶段进度事件（带延时，给 E2E 留出断言窗口），返回 summary 形状导读
        const entriesTotal = Math.max(args.entriesTotal ?? 1, 1)
        send('articleAssistant:guideProgress', { stage: 'planning' })
        await sleep(400)
        send('articleAssistant:guideProgress', {
          stage: 'searching',
          done: 1,
          total: 2,
          queries: ['mock query 1', 'mock query 2'],
          hits: [2, 1],
        })
        await sleep(500)
        for (let i = 1; i <= 3; i++) {
          await sleep(400)
          send('articleAssistant:guideProgress', {
            stage: 'writing',
            chars: i * 200,
            entriesDone: Math.min(i - 1, entriesTotal),
            entriesTotal,
          })
        }
        if (process.env.E2E_GUIDE_BAD_JSON === '1') {
          throw typedError('GUIDE_JSON_ERROR', 'E2E forced bad guide json')
        }
        const mockGuide: ArticleAssistantGuide = {
          background: '这是一段用于 E2E 测试的文章背景介绍，说明本文讨论 AI 对齐与安全。',
          chunks: [
            {
              heading: 'AI Safety',
              summary: '本段介绍 Constitutional AI 的核心思想与动机。',
              terms: [
                {
                  term: 'Constitutional AI',
                  translation: '宪法式 AI',
                  explanation: '一种用一组书面原则约束模型行为、减少人工标注的对齐方法。',
                },
              ],
            },
            {
              heading: 'Training Data',
              summary: '本段介绍训练数据的去重与过滤。',
              terms: [
                {
                  term: 'Deduplication',
                  translation: '去重',
                  explanation: '移除训练语料中重复或近重复样本的过程。',
                },
              ],
            },
          ],
        }
        return mockGuide
      }

      const ctl = new AbortController()
      if (args.sessionId) assistantSessions.set(args.sessionId, ctl)
      const cleanup = () => {
        if (args.sessionId) assistantSessions.delete(args.sessionId)
      }

      // 书籍章节走同一条 v2 管线，prompt 换成书籍变体，并在正文头部注入书籍上下文
      if (args.articleType === 'book-chapter') {
        const bookPromptPath = path.join(promptsDir(), 'book-guide-v2.md')
        if (!fs.existsSync(bookPromptPath)) {
          throw typedError('GUIDE_LLM_ERROR', 'book-guide-v2.md not found')
        }
        const systemBook = fs.readFileSync(bookPromptPath, 'utf8')
        const ctxBlock = args.bookContext
          ? buildBookContextBlock(args.bookContext, args.articleTitle ?? '') + '\n\n'
          : ''
        try {
          return await runGuideV2ForBook(
            cfg,
            {
              system: systemBook,
              articleContent: ctxBlock + args.articleContent,
              articleTitle: args.articleTitle,
              entriesTotal: args.entriesTotal,
            },
            (p) => send('articleAssistant:guideProgress', p),
            ctl.signal
          )
        } catch (err) {
          const code = (err as Error & { code?: string }).code
          if (code === 'GUIDE_JSON_ERROR' || code === 'GUIDE_ABORT') throw err
          if (ctl.signal.aborted || (err as Error).name === 'AbortError') {
            throw typedError('GUIDE_ABORT', 'Guide generation cancelled')
          }
          throw typedError('GUIDE_LLM_ERROR', err instanceof Error ? err.message : String(err))
        } finally {
          cleanup()
        }
      }

      // 博客走 v2 管线（搜索增强背景 + 保留章节总结）
      const blogPromptPath = path.join(promptsDir(), 'blog-guide-v2.md')
      const systemBlog = fs.existsSync(blogPromptPath) ? fs.readFileSync(blogPromptPath, 'utf8') : ''
      try {
        return await runBlogGuideV2(
          cfg,
          {
            system: systemBlog,
            articleContent: args.articleContent,
            articleTitle: args.articleTitle,
            entriesTotal: args.entriesTotal,
          },
          (p) => send('articleAssistant:guideProgress', p),
          ctl.signal
        )
      } catch (err) {
        const code = (err as Error & { code?: string }).code
        if (code === 'GUIDE_JSON_ERROR' || code === 'GUIDE_ABORT') throw err
        if (ctl.signal.aborted || (err as Error).name === 'AbortError') {
          throw typedError('GUIDE_ABORT', 'Guide generation cancelled')
        }
        throw typedError('GUIDE_LLM_ERROR', err instanceof Error ? err.message : String(err))
      } finally {
        cleanup()
      }
    }
  )

  ipcMain.handle(
    'articleAssistant:writeSession',
    async (
      _,
      args: {
        parentPath: string
        parentType: 'anthropic-article' | 'writing' | 'book-chapter'
        messages: (ArticleAssistantMessage | import('@shared/index').WritingAssistantMessage)[]
      }
    ): Promise<{ filePath: string }> => {
      const parsed = path.parse(resolveParentPath(args.parentPath, cfg.libraryPath))
      const sessionPath = sessionPathFor(args.parentPath, cfg.libraryPath)
      assertInsideLibrary(sessionPath, cfg.libraryPath)

      const body = serializeAssistantSessionBody(args.messages)

      const now = new Date().toISOString()
      let createdAt = now
      if (fs.existsSync(sessionPath)) {
        try {
          const existing = parseFrontmatter(fs.readFileSync(sessionPath, 'utf8'), {
            filename: path.basename(sessionPath),
          })
          createdAt = existing.frontmatter.created_at ?? existing.frontmatter.created
        } catch {
          createdAt = now
        }
      }

      const fm = {
        title: '旁注记录',
        type: 'article-assistant' as const,
        created: createdAt,
        created_at: createdAt,
        updated_at: now,
        parent_path: args.parentPath,
        parent_type: args.parentType,
        tags: [] as string[],
      }

      try {
        fs.mkdirSync(path.dirname(sessionPath), { recursive: true })
        fs.writeFileSync(sessionPath, serializeFrontmatter('article-assistant', fm, body), 'utf8')
      } catch (err) {
        dumpRecovery(`${parsed.name}.assistant.md`, body)
        throw typedError('SAVE_ERROR', err instanceof Error ? err.message : String(err))
      }

      return { filePath: sessionPath }
    }
  )

  ipcMain.handle(
    'articleAssistant:readSession',
    async (
      _,
      args: { parentPath: string; parentType: 'anthropic-article' | 'writing' | 'book-chapter' }
    ): Promise<ArticleAssistantSessionFile | null> => {
      const sessionPath = sessionPathFor(args.parentPath, cfg.libraryPath)
      if (!fs.existsSync(sessionPath)) return null

      try {
        const { frontmatter, body } = parseFrontmatter(fs.readFileSync(sessionPath, 'utf8'), {
          filename: path.basename(sessionPath),
        })
        return {
          filePath: sessionPath,
          messages: parseAssistantSessionBody(body),
          createdAt: frontmatter.created_at ?? frontmatter.created,
          updatedAt: frontmatter.updated_at ?? frontmatter.created,
        }
      } catch (err) {
        console.warn('[article-assistant] readSession failed for', sessionPath, err)
        return null
      }
    }
  )

  ipcMain.handle(
    'articleAssistant:sendMessage',
    async (
      event,
      args: {
        sessionId: string
        articleContent: string
        articleType: 'anthropic-article' | 'book-chapter'
        articleTitle?: string
        articleUrl?: string
        blogCandidates?: import('@shared/index').AnthropicArticleMeta[]
        messages: ArticleAssistantMessage[]
        annotations?: ArticleAnnotation[]
        selection?: string
        guide?: ArticleAssistantGuide | null
        thinkingEffort?: AssistantThinkingEffort
      }
    ): Promise<void> => {
      const send = (channel: string, ...payload: unknown[]) => {
        if (event.sender.isDestroyed()) return
        event.sender.send(channel, ...payload)
      }

      // E2E deterministic mock: skip real search/LLM and emit fixed events keyed
      // by sessionId. The AbortController is still registered so abort() works.
      if (isE2EMock()) {
        const ctl = new AbortController()
        assistantSessions.set(args.sessionId, ctl)
        try {
          // 走真实装配链并落盘最终请求体，供 E2E 做请求级断言（不改变 mock 推送行为）
          const mockSources = [
            {
              title: 'Constitutional AI（测试来源）',
              url: 'https://arxiv.org/abs/2212.08073',
              snippet: 'Constitutional AI 的原始论文摘要（E2E mock）。',
            },
          ]
          const userPrompt = buildAssistantUserPrompt({
            articleContent: args.articleContent,
            guide: args.guide ?? null,
            annotations: args.annotations,
            selection: args.selection,
            messages: args.messages,
          })
          const requestBody = buildChatBody(cfg, {
            messages: [
              { role: 'system', content: buildAssistantSystemPrompt(args.articleType === 'anthropic-article') },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.7,
            stream: true,
            thinking: toThinkingConfig(args.thinkingEffort),
            tools: buildArticleAssistantTools(args.articleType === 'anthropic-article'),
          })
          fs.writeFileSync(
            path.join(process.env.E2E_CONFIG_DIR as string, 'last-assistant-request.json'),
            JSON.stringify(requestBody, null, 2),
            'utf8'
          )

          const latest = args.messages.at(-1)?.content ?? ''
          if (/联网|最新|网络搜索/.test(latest)) {
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-search', tool: 'web_search', phase: 'start', detail: latest,
            })
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-search', tool: 'web_search', phase: 'done',
              result: '1 个来源', searchSources: mockSources,
            })
          }
          if (/学懂|学习|掌握/.test(latest)) {
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-socratic', tool: 'socratic_guide', phase: 'start', detail: latest,
            })
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-socratic', tool: 'socratic_guide', phase: 'done', result: '已启用学习引导',
            })
          }
          if (/相关博客|延伸阅读|推荐.*博客/.test(latest)) {
            const candidate = args.blogCandidates?.find(item => item.url !== args.articleUrl)
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-blogs', tool: 'find_related_blogs', phase: 'start', detail: latest,
            })
            send('articleAssistant:tool', {
              sessionId: args.sessionId, callId: 'mock-blogs', tool: 'find_related_blogs', phase: 'done',
              result: candidate ? '1 篇结果' : '无相关结果',
              blogCards: candidate ? [{
                url: candidate.url, title: candidate.title, section: candidate.section, imageUrl: candidate.imageUrl,
                isSaved: candidate.isSaved, filePath: candidate.filePath, reason: '与当前文章存在相同的机制或实践联系。',
              }] : [],
            })
          }
          if (args.thinkingEffort && args.thinkingEffort !== 'off') {
            for (const chunk of ['先梳理', '文章结构。']) {
              if (ctl.signal.aborted) return
              send('articleAssistant:reasoningChunk', args.sessionId, chunk)
            }
          }
          for (const chunk of ['这是一段', 'E2E 测试的', '旁注回复。']) {
            if (ctl.signal.aborted) return
            send('llm:chunk', args.sessionId, chunk)
            // 同步推送会在 E2E 点击停止前完成整条流，留出 abort 介入窗口
            await sleepMs(150)
          }
          if (!ctl.signal.aborted) send('llm:done', args.sessionId)
        } finally {
          assistantSessions.delete(args.sessionId)
        }
        return
      }

      const userPrompt = buildAssistantUserPrompt({
        articleContent: args.articleContent,
        guide: args.guide ?? null,
        annotations: args.annotations,
        selection: args.selection,
        messages: args.messages,
      })
      const history: Message[] = [
        { role: 'system', content: buildAssistantSystemPrompt(args.articleType === 'anthropic-article') },
        { role: 'user', content: userPrompt },
      ]

      const ctl = new AbortController()
      assistantSessions.set(args.sessionId, ctl)
      try {
        await runArticleAssistantTurn(cfg, {
          sessionId: args.sessionId,
          history,
          articleType: args.articleType,
          articleTitle: args.articleTitle,
          articleContent: args.articleContent,
          articleUrl: args.articleUrl,
          blogCandidates: args.blogCandidates,
          thinkingEffort: args.thinkingEffort ?? 'off',
          signal: ctl.signal,
          send,
          onChunk: chunk => send('llm:chunk', args.sessionId, chunk),
          onReasoning: reasoning => send('articleAssistant:reasoningChunk', args.sessionId, reasoning),
        })
        send('llm:done', args.sessionId)
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return
        const code = (err as Error & { code?: string })?.code
        const mapped: ArticleAssistantErrorCode =
          code === 'TIMEOUT'
            ? 'CHAT_TIMEOUT'
            : code === 'NETWORK_ERROR'
              ? 'CHAT_NETWORK_ERROR'
              : 'CHAT_LLM_ERROR'
        send('llm:error', args.sessionId, {
          code: mapped,
          message: String((err as Error)?.message ?? err),
        })
      } finally {
        assistantSessions.delete(args.sessionId)
      }
    }
  )

  ipcMain.handle(
    'articleAssistant:writeGuide',
    async (
      _,
      args: { parentPath: string; parentType: 'anthropic-article' | 'writing' | 'book-chapter'; guide: ArticleAssistantGuide }
    ): Promise<{ filePath: string }> => {
      const parsed = path.parse(resolveParentPath(args.parentPath, cfg.libraryPath))
      const guidePath = guidePathFor(args.parentPath, cfg.libraryPath)
      assertInsideLibrary(guidePath, cfg.libraryPath)
      // 书籍被删除后不要靠 mkdir 把章节目录重新建出来
      if (args.parentType === 'book-chapter' && !fs.existsSync(resolveParentPath(args.parentPath, cfg.libraryPath))) {
        throw typedError('SAVE_ERROR', 'chapter deleted')
      }

      const now = new Date().toISOString()
      const isV2 =
        args.parentType === 'anthropic-article' ||
        args.parentType === 'book-chapter' ||
        args.guide.chunks.some((c) => typeof c.context === 'string' && c.context.length > 0)
      const fm = {
        title: '导读',
        type: 'article-assistant' as const,
        created: now,
        created_at: now,
        updated_at: now,
        parent_path: args.parentPath,
        parent_type: args.parentType,
        generated_at: now,
        ...(isV2 ? { guide_version: GUIDE_FORMAT_VERSION } : {}),
        tags: [] as string[],
      }
      const body = serializeGuide(args.guide)

      try {
        fs.mkdirSync(path.dirname(guidePath), { recursive: true })
        fs.writeFileSync(guidePath, serializeFrontmatter('article-assistant', fm, body), 'utf8')
      } catch (err) {
        dumpRecovery(`${parsed.name}.guide.md`, body)
        throw typedError('SAVE_ERROR', err instanceof Error ? err.message : String(err))
      }

      return { filePath: guidePath }
    }
  )

  ipcMain.handle(
    'articleAssistant:readGuide',
    async (
      _,
      args: { parentPath: string; parentType: 'anthropic-article' | 'writing' | 'book-chapter' }
    ): Promise<ArticleAssistantGuideFile | null> => {
      const guidePath = guidePathFor(args.parentPath, cfg.libraryPath)
      if (!fs.existsSync(guidePath)) return null

      try {
        const { frontmatter, body } = parseFrontmatter(fs.readFileSync(guidePath, 'utf8'), {
          filename: path.basename(guidePath),
        })
        const fmRecord = frontmatter as unknown as Record<string, unknown>
        const guideVersion = typeof fmRecord.guide_version === 'number' ? fmRecord.guide_version : undefined
        const guide = parseAssistantGuideBody(body)
        if (!guide) return null
        return {
          filePath: guidePath,
          guide,
          generatedAt: (fmRecord.generated_at as string | undefined) ?? frontmatter.created,
          guideVersion,
        }
      } catch {
        return null
      }
    }
  )

  ipcMain.handle('articleAssistant:abort', async (_, args: { sessionId: string }) => {
    assistantSessions.get(args.sessionId)?.abort()
    assistantSessions.delete(args.sessionId)
  })

}
