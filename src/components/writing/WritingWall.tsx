import { useMemo, useState, type ReactNode } from 'react'
import type { BriefingTheme, WritingRoot, WritingTreeNode } from '@shared/index'
import { AlbumWall } from '@/components/album-wall/AlbumWall'
import { AlbumGroupSection } from '@/components/album-wall/AlbumGroupSection'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { buildWritingPinnedFiles, buildWritingWallGroups, type WritingWallGroup, type WritingWallSort } from '@/lib/writing-wall'
import { displayWritingName } from '@/lib/writing-tree-utils'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { PinnedSection } from '@/components/PinnedSection'
import { PinToggleButton } from '@/components/PinToggleButton'
import { canPinWritingPath } from '@/lib/content-pins'
import { PinnedWritingFileDnd } from './PinnedWritingFileDnd'

const COVER_COLORS = ['#956243', '#516b62', '#80617e', '#8b794a', '#536b87', '#8a554f']

function coverColor(filePath: string): string {
  const hash = [...filePath].reduce((total, char) => total + char.charCodeAt(0), 0)
  return COVER_COLORS[hash % COVER_COLORS.length]
}

function groupFileCount(group: WritingWallGroup): number {
  return group.files.length + group.children.reduce((total, child) => total + groupFileCount(child), 0)
}

export function WritingWall({ root, theme = 'academic' }: { root: WritingRoot; theme?: BriefingTheme }) {
  const tree = useStore(state => state.writingTree)
  const writingOrder = useStore(state => state.writingOrder)
  const contentPins = useStore(state => state.contentPins)
  const selectWritingFile = useStore(state => state.selectWritingFile)
  const loadWritingTree = useStore(state => state.loadWritingTree)
  const showToast = useStore(state => state.showToast)
  const writingUISize = useStore(state => state.writingUIFontSize)
  const [sortByRoot, setSortByRoot] = useState<Record<WritingRoot, WritingWallSort>>({ writing: 'default', repository: 'default' })
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [pendingDelete, setPendingDelete] = useState<WritingTreeNode | null>(null)
  const [deleting, setDeleting] = useState(false)
  const sort = sortByRoot[root]
  const groups = useMemo(() => buildWritingWallGroups(tree?.[root] ?? [], sort, writingOrder, contentPins), [tree, root, sort, writingOrder, contentPins])
  const pinnedFiles = useMemo(() => buildWritingPinnedFiles(tree?.[root] ?? [], sort, writingOrder, contentPins), [tree, root, sort, writingOrder, contentPins])
  const uiSize = WRITING_UI_STYLES[writingUISize]
  const isAcademic = theme !== 'newspaper'
  const label = root === 'writing' ? '文章' : '仓库'

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    try {
      const result = await ipc.writingDelete({ path: pendingDelete.path })
      if (!result.ok) {
        showToast(result.message)
        return
      }
      useStore.getState().writingDeleted(pendingDelete.path)
      setPendingDelete(null)
      await loadWritingTree()
    } finally {
      setDeleting(false)
    }
  }

  const renderFile = (file: WritingTreeNode, pinnedView = false) => {
    const title = displayWritingName(file)
    const extension = file.name.includes('.') ? file.name.split('.').pop()?.toUpperCase() : ''
    const origin = file.path.split('/').slice(1, -1).pop() || '未分组'
    const row = (
      <div key={file.path} data-testid={`writing-wall-row-${file.path}`} className={`group/file flex min-w-0 min-h-[4.5em] items-center gap-2 border-b px-2 py-2 ${isAcademic ? 'border-parchment/10 hover:bg-parchment/[0.025]' : 'border-[#1a1a1a]/10 hover:bg-[#1a1a1a]/[0.025]'}`}>
        <button type="button" data-testid={`writing-wall-open-${file.path}`} onClick={() => { void selectWritingFile(file.path) }} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {(file.coverUrl || extension !== 'MD') && (
            <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-parchment/10 text-[0.75em] text-white/65" style={{ background: `linear-gradient(135deg, ${coverColor(file.path)}99, ${coverColor(file.path)}22 58%, #1a120d)` }}>
              {extension === 'MD' ? label : extension}
              {file.coverUrl && <img src={file.coverUrl} alt={`${file.name} 封面`} className="absolute inset-0 h-full w-full object-cover" />}
            </span>
          )}
          <span className="min-w-0">
            <span title={title} className={`block truncate font-serif text-[1em] ${isAcademic ? 'text-parchment/90' : 'text-[#1a1a1a]'}`}>{title}</span>
            <span className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${isAcademic ? 'text-[#c9b69c]' : 'text-[#5c5046]'}`}>
              {pinnedView && <span>{origin}</span>}
              <span data-testid={`writing-wall-word-count-${file.path}`}>{typeof file.wordCount === 'number' ? `${file.wordCount.toLocaleString('zh-CN')} 字` : extension}</span>
              <span data-testid={`writing-wall-mtime-${file.path}`}>{file.mtimeMs ? new Date(file.mtimeMs).toLocaleDateString('zh-CN') : '—'}</span>
            </span>
          </span>
        </button>
        {canPinWritingPath(file.path) && <PinToggleButton
          testId={`pin-writing-wall-${file.path}`}
          title={title}
          pinned={contentPins.writingFiles.includes(file.path)}
          onToggle={() => { void useStore.getState().toggleContentPin('writingFiles', file.path) }}
          className="opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100 aria-pressed:opacity-100"
        />}
        <button type="button" data-testid={`writing-wall-delete-${file.path}`} title="删除文章" aria-label={`删除${title}`} onClick={() => setPendingDelete(file)} className="w-7 shrink-0 text-[0.9em] text-red-400/45 opacity-0 hover:text-red-400 group-hover/file:opacity-100 group-focus-within/file:opacity-100">🗑</button>
      </div>
    )
    return pinnedView ? <PinnedWritingFileDnd key={file.path} file={file} orderedFiles={pinnedFiles}>{row}</PinnedWritingFileDnd> : row
  }

  const renderGroup = (group: WritingWallGroup, depth = 0): ReactNode => {
    const defaultCollapsed = depth > 0
    const isCollapsed = collapsed[group.key] ?? defaultCollapsed
    const topLevel = depth === 0
    return (
      <div
        key={group.key}
        data-testid={`writing-wall-group-${group.key}`}
        data-depth={depth}
        className={`overflow-hidden border ${topLevel ? 'rounded-xl shadow-sm' : 'rounded-lg'} ${isAcademic
          ? topLevel ? 'border-parchment/15 bg-parchment/[0.035] shadow-black/10' : 'border-parchment/10 bg-black/10'
          : topLevel ? 'border-[#1a1a1a]/15 bg-white/25 shadow-black/5' : 'border-[#1a1a1a]/10 bg-[#1a1a1a]/[0.025]'}`}
      >
        <AlbumGroupSection
          groupKey={group.key}
          testIdPrefix={`writing-wall-${root}`}
          label={group.label}
          count={groupFileCount(group)}
          collapsed={isCollapsed}
          onToggle={() => setCollapsed(current => ({ ...current, [group.key]: !(current[group.key] ?? defaultCollapsed) }))}
          headerClassName={`${topLevel ? 'px-4 py-3 text-[1.05em]' : 'px-3 py-2.5 text-[0.92em]'} ${isAcademic
            ? topLevel ? 'bg-parchment/[0.035] text-parchment/90 [&>span]:bg-parchment/[0.07]' : 'text-parchment/80 [&>span]:bg-parchment/[0.05]'
            : topLevel ? 'bg-[#1a1a1a]/[0.035] text-[#1a1a1a]/90 [&>span]:bg-[#1a1a1a]/[0.06]' : 'text-[#1a1a1a]/80 [&>span]:bg-[#1a1a1a]/[0.04]'} [&>span]:rounded-full [&>span]:px-2 [&>span]:py-0.5 [&>span]:text-xs [&>span]:opacity-100 ${isAcademic ? '[&>span]:text-[#c9b69c]' : '[&>span]:text-[#5c5046]'}`}
        >
          {group.files.length > 0 && (
            <div data-testid={`writing-wall-list-${group.key}`} data-order={group.files.map(file => file.path).join(',')} className={`m-3 mt-0 grid grid-cols-1 gap-x-5 overflow-hidden rounded-md border xl:grid-cols-2 ${isAcademic ? 'border-parchment/10 bg-[#160f0c]/20' : 'border-[#1a1a1a]/10 bg-white/20'}`}>
              {group.files.map(file => renderFile(file))}
            </div>
          )}
          {group.children.length > 0 && (
            <div className="space-y-3 px-3 pb-3">
              {group.children.map(child => renderGroup(child, depth + 1))}
            </div>
          )}
        </AlbumGroupSection>
      </div>
    )
  }

  return (
    <AlbumWall
      domain={root}
      testId={`writing-wall-${root}`}
      style={{ fontSize: uiSize }}
      className={isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}
      toolbar={
        <div data-testid={`writing-wall-toolbar-${root}`} className="flex items-center gap-2 pb-5 pt-10">
          <h1 className="font-serif text-[1.1em] font-normal">{label}专辑墙</h1>
          <h2 className="sr-only">{label}分组</h2>
          <span className={`text-xs ${isAcademic ? 'text-[#c9b69c]' : 'text-[#5c5046]'}`}>{groups.reduce((total, group) => total + groupFileCount(group), 0) + pinnedFiles.length} 篇</span>
          <span className="flex-1" />
          <select
            data-testid={`writing-wall-sort-${root}`}
            aria-label="排序专辑"
            value={sort}
            onChange={event => setSortByRoot(current => ({ ...current, [root]: event.target.value as WritingWallSort }))}
            className={`rounded border px-1.5 py-1 text-xs ${isAcademic ? 'border-parchment/20 bg-[#2a1f1a] text-parchment/85' : 'border-[#c9c3b8] bg-[#f5f2ed] text-[#2a1f1a]'}`}
          >
            <option value="default">默认顺序</option>
            <option value="modified">最近修改</option>
            <option value="words">按字数</option>
          </select>
        </div>
      }
    >
      {tree === null ? (
        <div className="flex h-[calc(100%-3rem)] items-center justify-center text-[1em] opacity-40">正在整理专辑…</div>
      ) : groups.length === 0 && pinnedFiles.length === 0 ? (
        <div data-testid={`writing-wall-empty-${root}`} className="flex h-[calc(100%-3rem)] items-center justify-center px-6 text-center text-[1em] opacity-40">
          {root === 'writing' ? '还没有文章，点左侧 ＋ 新建第一篇' : '仓库还空着，点左侧导入或新建'}
        </div>
      ) : (
        <div>
          <PinnedSection scope="writingFiles" count={pinnedFiles.length}>
            <div data-testid="writing-pinned-file-list" className="grid grid-cols-1 gap-x-5 xl:grid-cols-2">{pinnedFiles.map(file => renderFile(file, true))}</div>
          </PinnedSection>
        <div className="space-y-7">
          {groups.map(group => renderGroup(group))}
        </div>
        </div>
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除"
        icon="trash"
        confirmLabel={deleting ? '删除中…' : '删除'}
        confirmVariant="danger"
        onCancel={() => { if (!deleting) setPendingDelete(null) }}
        onConfirm={() => { void confirmDelete() }}
      >
        <p>确定删除《{pendingDelete ? displayWritingName(pendingDelete) : ''}》？文件将被永久删除，无法恢复。</p>
      </ConfirmDialog>
    </AlbumWall>
  )
}
