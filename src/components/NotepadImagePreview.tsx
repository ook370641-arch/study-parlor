import { createPortal } from 'react-dom'

export function NotepadImagePreview({ src, alt, onClose }: {
  src: string
  alt: string
  onClose: () => void
}) {
  return createPortal(
    <div
      data-testid="notepad-image-preview"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-6"
    >
      <img
        data-testid="notepad-image-preview-image"
        src={src}
        alt={alt}
        className="max-h-full max-w-full object-contain"
      />
      <button
        type="button"
        data-testid="notepad-image-preview-close"
        aria-label="关闭图片预览"
        onClick={onClose}
        className="absolute right-5 top-5 rounded border border-parchment/30 px-2 py-1 text-parchment/70 hover:border-ember/60 hover:text-ember"
      >✕</button>
    </div>,
    document.body,
  )
}
