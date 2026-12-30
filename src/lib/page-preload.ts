/** 页面级懒加载 chunk 预取（仅加载模块，不触发挂载副作用）。 */
export function preloadBriefingPage(): Promise<unknown> {
  return import('@/pages/Briefing')
}

export function preloadEchoPage(): Promise<unknown> {
  return import('@/pages/Echo')
}

export function preloadStudyPage(): Promise<unknown> {
  return import('@/pages/Study')
}
