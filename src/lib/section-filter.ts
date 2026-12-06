import type { AnthropicSectionKey } from '@shared/index'

export type BlogView = 'mine' | 'all'
export type BlogSourceFilter = 'all' | 'archived' | AnthropicSectionKey
export type BlogViewFilter = { view: BlogView; source: BlogSourceFilter }

export const DEFAULT_BLOG_FILTER: BlogViewFilter = { view: 'mine', source: 'all' }

export function selectBlogView(filter: BlogViewFilter, view: BlogView): BlogViewFilter {
  return { view, source: view === 'mine' && filter.source === 'archived' ? 'all' : filter.source }
}

export function selectBlogSource(filter: BlogViewFilter, source: BlogSourceFilter): BlogViewFilter {
  return { view: source === 'archived' ? 'all' : filter.view, source }
}
