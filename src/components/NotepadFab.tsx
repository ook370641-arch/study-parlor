// 迭代记事板全局悬浮入口与面板常驻右下角，尺寸/字号持久化逻辑不变。
import { NotepadPanel } from '@/components/NotepadPanel'
import { useStore } from '@/store'

export function NotepadFab() {
  const open = useStore((s) => s.notepadOpen)
  const setOpen = useStore((s) => s.setNotepadOpen)
  const immersive = useStore((s) => s.immersiveMode)

  return (
    <>
      <button
        data-testid="notepad-fab-button"
        type="button"
        aria-label="记事板"
        onClick={() => setOpen(!open)}
        className={`fixed bottom-5 right-5 z-30 w-10 h-10 rounded-full
                   border border-parchment/30 bg-[rgba(15,10,8,0.85)] backdrop-blur-md shadow-lg
                   flex items-center justify-center text-parchment/80
                   hover:border-ember/60 hover:text-ember ${immersive ? 'opacity-0 hover:opacity-100 transition-opacity duration-200' : 'transition-colors'}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-4 h-4"
        >
          <path d="M12 20h9"/>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
        </svg>
      </button>
      <NotepadPanel open={open} onClose={() => setOpen(false)} placement="right" />
    </>
  )
}
