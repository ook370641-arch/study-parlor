import { SurfaceBackground } from './SurfaceBackground'

/** 夜航简报与点亮灯火共用的唯一学术透画暗化层；任何页面不再单独叠第二层全屏黑罩。 */
export const ACADEMIC_STAGE_OVERLAY_CLASS = 'bg-[#0c0806]/[0.72]'

export function AcademicStageBackdrop({
  surface = 'briefing', overlayTestId,
}: { surface?: 'briefing'; overlayTestId?: string }) {
  return (
    <>
      <SurfaceBackground surface={surface} />
      <div
        data-testid={overlayTestId}
        className={`fixed inset-0 z-[1] ${ACADEMIC_STAGE_OVERLAY_CLASS} pointer-events-none`}
        aria-hidden="true"
      />
    </>
  )
}
