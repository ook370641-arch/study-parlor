import { useStore, type SettingsSectionKey } from '@/store'

const NAV_SANS_FONT = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

export type SettingsNavItemDef = { key: SettingsSectionKey; label: string; testId: string }
export type SettingsNavGroupDef = {
  id: string
  label: string
  testId?: string
  firstKey?: SettingsSectionKey
  items: SettingsNavItemDef[]
}

/** 两侧共享的全量设置目录数据（简报第二栏与 Echo 设置侧导共用同一顺序与分类）。 */
export const SETTINGS_NAV_GROUPS: SettingsNavGroupDef[] = [
  {
    id: 'general',
    label: '常规',
    testId: 'settings-primary-general',
    firstKey: 'ai',
    items: [
      { key: 'ai', label: 'AI 与搜索', testId: 'settings-general-ai' },
      { key: 'appearance', label: '界面与画作', testId: 'settings-general-appearance' },
      { key: 'library', label: '学习库与归档', testId: 'settings-general-library' },
    ],
  },
  {
    id: 'profile',
    label: '卷宗',
    items: [{ key: 'profile', label: '卷宗', testId: 'settings-primary-profile' }],
  },
  {
    id: 'extension',
    label: '扩展',
    testId: 'settings-primary-extension',
    firstKey: 'terminology',
    items: [
      { key: 'terminology', label: '我的语言', testId: 'settings-extension-terminology' },
      { key: 'paintings', label: '自选配图', testId: 'settings-extension-paintings' },
      { key: 'agent', label: '本地 Agent 打通', testId: 'settings-extension-agent' },
    ],
  },
  {
    id: 'echo',
    label: '点亮灯火',
    testId: 'settings-primary-echo',
    firstKey: 'service',
    items: [
      { key: 'service', label: '模型与语音识别', testId: 'settings-echo-sub-service' },
      { key: 'storage', label: '存储与目录', testId: 'settings-echo-sub-storage' },
    ],
  },
]

export function SettingsNav({ variant = 'briefing' }: { variant?: 'briefing' | 'echo' }) {
  const settingsSection = useStore(s => s.settingsSection)
  const setSettingsSection = useStore(s => s.setSettingsSection)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')

  const groupLabelCls = `font-sans w-full text-left bg-transparent border-none cursor-pointer text-[12px] font-normal px-2.5 mt-4 mb-1.5 transition-colors ${
    isAcademic ? 'text-parchment/45 hover:text-parchment/75' : 'text-[#6f6a62] hover:text-[#2a1f1a]'
  }`
  const activeCls = variant === 'echo'
    ? (isAcademic ? 'bg-white/10 text-[#f7ecda] font-medium' : 'bg-black/[0.06] text-[#2a1f1a] font-medium')
    : (isAcademic ? 'bg-ember/20 text-[#f2a487] font-medium' : 'bg-[#8a3a3a]/10 text-[#8a3a3a] font-medium')
  const idleCls = isAcademic
    ? 'bg-transparent text-parchment/80 hover:bg-white/[0.05] font-normal'
    : 'bg-transparent text-[#3d342c] hover:bg-black/[0.04] font-normal'

  const renderItem = (item: SettingsNavItemDef, standalone = false) => {
    const selected = settingsSection === item.key
    return (
      <button
        key={item.key}
        type="button"
        data-testid={item.testId}
        aria-current={selected ? 'page' : undefined}
        data-active={selected ? 'true' : undefined}
        onClick={() => setSettingsSection(item.key)}
        style={{ fontSize: '15px', fontFamily: NAV_SANS_FONT }}
        className={`font-sans w-full text-left px-2.5 rounded-lg flex items-center text-[15px] h-9 shrink-0 border-none cursor-pointer transition-colors ${standalone ? 'mt-1' : ''} ${selected ? activeCls : idleCls}`}
      >
        <span className="truncate">{item.label}</span>
      </button>
    )
  }

  return (
    <nav data-testid="settings-nav" aria-label="设置分类" style={{ fontFamily: NAV_SANS_FONT }} className="font-sans flex flex-col w-full px-1 pb-2 overflow-y-auto">
      {SETTINGS_NAV_GROUPS.map(group => (
        <div key={group.id} className="flex flex-col gap-0.5">
          {group.testId && group.firstKey ? (
            <button
              type="button"
              data-testid={group.testId}
              style={{ fontFamily: NAV_SANS_FONT }}
              onClick={() => setSettingsSection(group.firstKey!)}
              className={groupLabelCls}
            >
              {group.label}
            </button>
          ) : null}
          {group.items.map(item => renderItem(item, !group.testId))}
        </div>
      ))}
    </nav>
  )
}
