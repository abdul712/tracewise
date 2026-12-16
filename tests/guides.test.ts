import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDE_CATEGORIES, parseGuide, renderInline, renderMarkdown, searchGuides } from '../src/shared/guides'

const root = join(__dirname, '..')
const dir = join(root, 'docs/guides')
const guides = readdirSync(dir)
  .filter((f) => f.endsWith('.md'))
  .map((f) => parseGuide(f, readFileSync(join(dir, f), 'utf8')))
const ids = new Set(guides.map((g) => g.id))
const src = (p: string) => readFileSync(join(root, 'src/renderer/src', p), 'utf8')

describe('guide parsing and rendering', () => {
  it('parses front matter with Windows (CRLF) line endings', () => {
    const g = parseGuide('docs/guides/07-video.md', '---\r\ntitle: Video\r\ncategory: Reviewing\r\nsummary: Watch it\r\n---\r\n# Video\r\n\r\n## Timeline\r\nText')
    expect(g.title).toBe('Video')
    expect(g.summary).toBe('Watch it')
    expect(g.headings.map((h) => h.text)).toEqual(['Timeline'])
    expect(g.body).not.toContain('\r')
  })

  it('reads front matter and strips the number prefix from the id', () => {
    const g = parseGuide('docs/guides/07-video.md', '---\ntitle: Video\ncategory: Reviewing\norder: 7\nsummary: Watch it\ntopics: video, clip\n---\n# Video\n\n## Timeline\nText')
    expect(g).toMatchObject({ id: 'video', title: 'Video', category: 'Reviewing', order: 7, summary: 'Watch it', topics: ['video', 'clip'] })
    expect(g.headings).toEqual([{ id: 'timeline', text: 'Timeline', level: 2 }])
    expect(g.body.startsWith('# Video')).toBe(true)
  })

  it('escapes HTML and only allows safe link schemes', () => {
    expect(renderInline('<img src=x onerror=alert(1)>')).not.toContain('<img')
    expect(renderInline('[x](javascript:alert)')).toBe('<a href="#">x</a>')
    expect(renderInline('[x](guide:defects)')).toBe('<a href="guide:defects">x</a>')
    expect(renderInline('[x](https://a.b)')).toBe('<a href="https://a.b" data-external="1">x</a>')
  })

  it('renders keys, code, callouts, lists and tables', () => {
    expect(renderInline('[[Ctrl+K]]')).toBe('<span class="keys"><kbd>Ctrl</kbd><span class="kplus">+</span><kbd>K</kbd></span>')
    expect(renderInline('`a **b**`')).toBe('<code>a **b**</code>')
    const html = renderMarkdown('> **Tip:** Do it\n\n1. One\n   more\n2. Two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```bash\nnpm i <x>\n```')
    expect(html).toContain('<div class="callout tip"><strong>Tip:</strong> Do it</div>')
    expect(html).toContain('<ol><li>One more</li><li>Two</li></ol>')
    expect(html).toContain('<thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody>')
    expect(html).toContain('<pre data-lang="bash"><code>npm i &lt;x&gt;</code></pre>')
  })

  it('ranks title matches first and requires every word', () => {
    const titles = searchGuides(guides, 'replay').map((g) => g.title)
    expect(titles[0]).toMatch(/replay/i)
    expect(searchGuides(guides, 'jira zzzz')).toEqual([])
  })
})

describe('guide content', () => {
  it('has unique ids, known categories, titles and summaries', () => {
    expect(guides.length).toBeGreaterThanOrEqual(20)
    expect(ids.size).toBe(guides.length)
    for (const g of guides) {
      expect(GUIDE_CATEGORIES, g.id).toContain(g.category)
      expect(g.summary, g.id).not.toBe('')
      expect(g.title, g.id).not.toBe(g.id)
    }
  })

  it('links only to guides, screens and settings sections that exist', () => {
    const sections = new Set([...src('screens/Settings.tsx').matchAll(/\{ id: '(\w+)', label:/g)].map((m) => m[1]))
    const routes = /^\/(sessions|defects|reports|suites|help(\/[\w-]+)?)?$/
    for (const g of guides) {
      for (const [, href] of g.body.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (href.startsWith('guide:')) expect(ids, `${g.id} → ${href}`).toContain(href.slice(6))
        else if (href.startsWith('#/settings/')) expect(sections, `${g.id} → ${href}`).toContain(href.slice(11))
        else if (href.startsWith('#/')) expect(href.slice(1), g.id).toMatch(routes)
        else expect(href, g.id).toMatch(/^(https:|mailto:)/)
      }
    }
  })

  it('every contextual help button opens an existing guide', () => {
    const files = ['screens/Home.tsx', 'screens/Sessions.tsx', 'screens/Session.tsx', 'screens/Defects.tsx', 'screens/Suites.tsx', 'screens/Reports.tsx', 'screens/Settings.tsx', 'screens/Help.tsx', 'components/Tour.tsx']
    const refs = files.flatMap((f) => {
      const code = src(f)
      // Values of the TAB_GUIDE and SECTION_GUIDE maps.
      const maps = [...code.matchAll(/const \w+_GUIDE[^{]*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/: '([\w-]+)'/g)].map((x) => x[1]))
      return [...[...code.matchAll(/help="([\w-]+)"/g)].map((m) => m[1]), ...[...code.matchAll(/\/help\/([\w-]+)/g)].map((m) => m[1]), ...maps]
    })
    const guideRefs = refs
    expect(guideRefs.length).toBeGreaterThan(20)
    for (const r of guideRefs) expect(ids, r).toContain(r)
  })
})
