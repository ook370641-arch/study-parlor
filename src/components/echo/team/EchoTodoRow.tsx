import type { EchoEventCard, EchoTodo, EchoTopic } from '@shared/echo'
import { useEchoStore } from '@/store/echo'
import { getTodoDueLabel as dueLabelOf } from '@/lib/echo-digest-helpers'
import { buildTodoQuoteText } from '@/lib/echo-asset-helpers'
import { getEchoAssetColors } from './echo-asset-theme'
import { TodoCheckbox } from './EchoTodoCheckbox'
import { EchoQuoteRefButton } from './EchoQuoteRefButton'

/** Muse 式待办轻行：勾选框 + 单行截断文字（带 title tooltip）+ 单行 due/owner 小字 + 右侧纯图标引用按钮。 */
export function EchoTodoRow({
  todo, isAcademic, topic, card, materialTitle, onOpen, selected,
  rowTestId, toggleTestId, openTestId, quoteTestId, containerClassName,
}: {
  todo: EchoTodo
  isAcademic: boolean
  topic?: EchoTopic
  card?: EchoEventCard
  materialTitle?: string
  onOpen?: () => void
  selected?: boolean
  rowTestId?: string
  toggleTestId?: string
  openTestId?: string
  sourceTestId?: string
  quoteTestId?: string
  containerClassName?: string
}) {
  const toggleTodo = useEchoStore(s => s.toggleTodo)
  const colors = getEchoAssetColors(isAcademic)
  const due = dueLabelOf(todo)
  const metaLine = [due ? `截止：${due}` : '', todo.owner ? `负责人：${todo.owner}` : ''].filter(Boolean).join(' · ')

  return (
    <li
      data-testid={rowTestId}
      className={`flex items-start gap-2.5 px-2 py-2 rounded-[10px] list-none ${selected ? colors.selectedRow : colors.hoverRow} ${containerClassName || ''}`}
    >
      <span onClick={e => e.stopPropagation()} className="shrink-0 inline-flex mt-[1px]">
        <TodoCheckbox
          checked={todo.done}
          testId={toggleTestId || `echo-todo-toggle-${todo.id}`}
          label={`勾选待办 ${todo.text}`}
          isAcademic={isAcademic}
          onChange={() => { void toggleTodo(todo.id, !todo.done) }}
        />
      </span>
      {onOpen ? (
        <button
          type="button"
          data-testid={openTestId}
          title={todo.text}
          onClick={e => { e.stopPropagation(); onOpen() }}
          className="flex-1 min-w-0 text-left bg-transparent border-none p-0 cursor-pointer"
        >
          <span className={`block w-full truncate text-[12.5px] leading-[1.5] ${todo.done ? `line-through font-normal ${colors.subText}` : `${colors.titleCls} font-medium`}`}>{todo.text}</span>
          {metaLine && <span className={`mt-0.5 block w-full truncate text-[11px] leading-[1.45] font-normal ${colors.subText}`}>{metaLine}</span>}
        </button>
      ) : (
        <div className="flex-1 min-w-0" title={todo.text}>
          <span className={`block w-full truncate text-[12.5px] leading-[1.5] ${todo.done ? `line-through ${colors.subText}` : `${colors.titleCls} font-medium`}`}>{todo.text}</span>
          {metaLine && <span className={`mt-0.5 block w-full truncate text-[11px] leading-[1.45] ${colors.subText}`}>{metaLine}</span>}
        </div>
      )}
      <span onClick={e => e.stopPropagation()} className="shrink-0 inline-flex">
        <EchoQuoteRefButton
          text={buildTodoQuoteText(todo, { card, topic, materialTitle })}
          isAcademic={isAcademic}
          testId={quoteTestId}
        />
      </span>
    </li>
  )
}
