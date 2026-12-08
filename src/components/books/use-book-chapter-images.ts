import { useEffect, useState } from 'react'
import { ipc } from '@/lib/ipc'

/** 仅展示层解析章节本地图片；原始 Markdown 继续用于旁读、复制和持久化。 */
export function useBookChapterImages(chapter: { path: string; content: string } | null): string {
  const [resolved, setResolved] = useState(chapter?.content ?? '')

  useEffect(() => {
    if (!chapter) {
      setResolved('')
      return
    }
    let current = true
    setResolved(chapter.content)
    const images = [...chapter.content.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)]
      .map(match => ({ full: match[0], alt: match[1], src: match[2] }))
      .filter(image => !/^(?:[a-z]+:|#|\/\/)/i.test(image.src))
    if (images.length === 0) return

    void Promise.all(images.map(async image => {
      try {
        const dataUrl = await ipc.readAssetAsDataUrl(chapter.path, image.src)
        return { ...image, dataUrl }
      } catch {
        return null
      }
    })).then(results => {
      if (!current) return
      let content = chapter.content
      for (const result of results) {
        if (result) content = content.replace(result.full, `![${result.alt}](${result.dataUrl})`)
      }
      setResolved(content)
    })
    return () => { current = false }
  }, [chapter?.path, chapter?.content])

  return resolved
}
