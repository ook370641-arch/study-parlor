export function TodoCheckbox({ checked, onChange, testId, label, isAcademic }: {
  checked: boolean
  onChange: () => void
  testId: string
  label: string
  isAcademic: boolean
}) {
  return (
    <span className="relative inline-flex shrink-0 mt-[3px] w-[15px] h-[15px]">
      <input
        type="checkbox"
        data-testid={testId}
        aria-label={label}
        checked={checked}
        onChange={onChange}
        className={`peer appearance-none m-0 w-[15px] h-[15px] rounded-[4px] border cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d97757]/50 ${
          isAcademic ? 'border-parchment/30 bg-black/25 checked:bg-[#d97757] checked:border-[#d97757]' : 'border-[#b5a898] bg-white checked:bg-[#d97757] checked:border-[#d97757]'
        }`}
      />
      <svg
        width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="#fffaf3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        className="pointer-events-none absolute left-[2.5px] top-[2.5px] opacity-0 peer-checked:opacity-100 transition-opacity"
      >
        <path d="m2 6.2 2.6 2.6L10 3.4" />
      </svg>
    </span>
  )
}
