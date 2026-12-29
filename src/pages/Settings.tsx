import { useState } from 'react'
import { useStore } from '@/store'
import { GeneralSettings } from '@/components/settings/GeneralSettings'
import { ProfileSettings } from '@/components/settings/ProfileSettings'
import { ExtensionSettings } from '@/components/settings/ExtensionSettings'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

/** 纯设置内容区：目录树由外壳侧（Briefing 目录列 / Echo 设置侧导 / 测试并排挂载）渲染共享 SettingsNav。 */
export function Settings() {
  const showToast = useStore(s => s.showToast)
  const theme = useStore(s => s.briefingTheme)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const settingsSection = useStore(s => s.settingsSection)
  const isAcademic = theme !== 'newspaper'
  const uiSize = WRITING_UI_STYLES[writingUIFontSize]
  const [error, setError] = useState<string | null>(null)

  return (
    <div
      data-testid="settings-page"
      className={`font-sans settings-ui-font relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden h-full w-full ${isAcademic ? 'text-[#f3e7d3]' : 'bg-[#f5f2ed] text-[#1a1a1a]'}`}
      style={{ fontFamily: '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif', fontSize: uiSize, '--settings-ui-scale': Number.parseInt(uiSize, 10) / 12 } as React.CSSProperties}
    >
      {error && (
        <div data-testid="settings-error-display" className={`mx-6 mt-4 shrink-0 border rounded-md px-4 py-3 ${isAcademic ? 'bg-wine/10 border-wine/40' : 'bg-red-50 border-red-200'}`}>
          <p className={`text-sm m-0 ${isAcademic ? 'text-parchment/90' : 'text-[#1a1a1a]'}`}>{error}</p>
        </div>
      )}
      <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${isAcademic ? 'echo-embedded-settings' : ''}`}>
        <div className="mx-auto flex w-full max-w-[1040px] flex-1 min-h-0 flex-col">
          {(settingsSection === 'ai' || settingsSection === 'appearance' || settingsSection === 'library') && (
            <GeneralSettings section={settingsSection} isAcademic={isAcademic} showToast={showToast} onError={setError} />
          )}
          {settingsSection === 'profile' && <ProfileSettings />}
          {(settingsSection === 'terminology' || settingsSection === 'paintings' || settingsSection === 'agent') && (
            <ExtensionSettings section={settingsSection} />
          )}
          {(settingsSection === 'service' || settingsSection === 'storage') && (
            <EchoSettings section={settingsSection} />
          )}
        </div>
      </div>
    </div>
  )
}
