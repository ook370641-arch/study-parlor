import { useEffect, useRef, useState } from 'react'

const AUTOSAVE_MS = 250

export type NotepadCommentDraftSnapshot = { text: string; images: string[] }
type PendingCommentSave = {
  promise: Promise<NotepadCommentDraftSnapshot>
  resolve: (snapshot: NotepadCommentDraftSnapshot) => void
}

const pendingCommentSaves = new Map<string, PendingCommentSave>()

export function getNotepadCommentSaveBarrier(commentId: string): Promise<NotepadCommentDraftSnapshot> | undefined {
  return pendingCommentSaves.get(commentId)?.promise
}

export function NotepadCommentEditor({ entryId, commentId, initialText, initialImages, onSave, onPreview }: {
  entryId: string
  commentId: string
  initialText: string
  initialImages: string[]
  onSave: (id: string, commentId: string, text: string, images?: string[]) => void
  onPreview: (image: { src: string; alt: string }) => void
}) {
  const [text, setText] = useState(initialText)
  const [images, setImages] = useState(initialImages)
  const textRef = useRef(initialText)
  const imagesRef = useRef(initialImages)
  const dirtyRef = useRef(false)
  const pendingReadsRef = useRef(0)
  const saveRequestedRef = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const saveRef = useRef<() => void>(() => {})
  const pendingSaveRef = useRef<PendingCommentSave | null>(null)

  const clearSaveTimer = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = null
  }

  const flushSave = () => {
    if (pendingReadsRef.current > 0 || !saveRequestedRef.current) return
    clearSaveTimer()
    saveRequestedRef.current = false
    const snapshot = { text: textRef.current, images: [...imagesRef.current] }
    if (dirtyRef.current) {
      dirtyRef.current = false
      onSave(entryId, commentId, snapshot.text, snapshot.images)
    }
    const pendingSave = pendingSaveRef.current
    if (pendingSave) {
      pendingSaveRef.current = null
      if (pendingCommentSaves.get(commentId) === pendingSave) pendingCommentSaves.delete(commentId)
      pendingSave.resolve(snapshot)
    }
  }

  const saveNow = () => {
    clearSaveTimer()
    saveRequestedRef.current = true
    flushSave()
  }
  saveRef.current = saveNow

  // 外点收起、切换页签或关闭面板时立即 flush；读图未完成则由读图回调继续 flush。
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (pendingReadsRef.current > 0) {
        let resolve!: (snapshot: NotepadCommentDraftSnapshot) => void
        const promise = new Promise<NotepadCommentDraftSnapshot>(resolvePromise => { resolve = resolvePromise })
        const pendingSave = { promise, resolve }
        pendingCommentSaves.set(commentId, pendingSave)
        pendingSaveRef.current = pendingSave
      }
      saveRef.current()
    }
  }, [])

  const scheduleSave = () => {
    clearSaveTimer()
    saveTimerRef.current = setTimeout(() => {
      saveRequestedRef.current = true
      flushSave()
    }, AUTOSAVE_MS)
  }

  const markDirty = () => {
    dirtyRef.current = true
    if (!saveRequestedRef.current) scheduleSave()
  }

  const finishRead = () => {
    pendingReadsRef.current = Math.max(0, pendingReadsRef.current - 1)
    if (saveRequestedRef.current) flushSave()
    else scheduleSave()
  }

  const addImages = (files: File[]) => {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      pendingReadsRef.current++
      markDirty()
      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          imagesRef.current = [...imagesRef.current, reader.result]
          if (mountedRef.current) setImages(imagesRef.current)
        }
        finishRead()
      }
      reader.onerror = finishRead
      reader.readAsDataURL(file)
    }
  }

  return (
    <div onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) saveNow()
    }}>
      <textarea
        autoFocus
        rows={3}
        data-testid={`notepad-comment-input-${entryId}`}
        value={text}
        onChange={e => {
          textRef.current = e.target.value
          setText(e.target.value)
          markDirty()
        }}
        onPaste={e => {
          const files = Array.from(e.clipboardData.items)
            .filter(item => item.type.startsWith('image/'))
            .map(item => item.getAsFile())
            .filter((file): file is File => !!file)
          if (!files.length) return
          e.preventDefault()
          addImages(files)
        }}
        placeholder="写下反馈，可粘贴图片；输入自动保存…"
        className="w-full resize-none rounded border border-parchment/20 bg-parchment/5 px-2 py-1 text-[0.85em] text-parchment outline-none placeholder:text-parchment/30 focus:border-ember/50"
      />
      {!!images.length && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {images.map((image, index) => (
            <span key={index} className="relative">
              <img
                data-testid={`notepad-comment-draft-image-${index}`}
                src={image}
                alt={`评论图片 ${index + 1}`}
                title="双击预览"
                onDoubleClick={() => onPreview({ src: image, alt: `评论图片 ${index + 1}` })}
                className="h-14 w-14 cursor-zoom-in rounded border border-parchment/20 object-cover"
              />
              <button
                type="button"
                data-testid={`notepad-comment-draft-image-remove-${index}`}
                title="移除图片"
                onClick={() => {
                  imagesRef.current = imagesRef.current.filter((_, i) => i !== index)
                  setImages(imagesRef.current)
                  markDirty()
                }}
                className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full border border-parchment/30 bg-ink text-[10px] leading-none text-parchment/80 hover:text-ember"
              >×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
