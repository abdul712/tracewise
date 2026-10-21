import { GUIDE_CATEGORIES, parseGuide, type Guide } from '@shared/guides'

/** The Markdown guides in docs/guides/, bundled into the app at build time. */
const files = import.meta.glob('../../../../docs/guides/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export const GUIDES: Guide[] = Object.entries(files)
  .map(([file, raw]) => parseGuide(file, raw))
  .sort((a, b) => a.order - b.order)

export function getGuide(id: string | undefined): Guide | undefined {
  return id ? GUIDES.find((g) => g.id === id) : undefined
}

/** Guides grouped by category, in the category order of GUIDE_CATEGORIES. */
export function guidesByCategory(list: Guide[] = GUIDES): { category: string; guides: Guide[] }[] {
  const order = (c: string) => {
    const i = (GUIDE_CATEGORIES as readonly string[]).indexOf(c)
    return i < 0 ? GUIDE_CATEGORIES.length : i
  }
  const map = new Map<string, Guide[]>()
  for (const g of list) map.set(g.category, [...(map.get(g.category) ?? []), g])
  return [...map.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([category, guides]) => ({ category, guides }))
}
