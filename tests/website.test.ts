import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../website')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')
const pages = readdirSync(dir).filter((f) => f.endsWith('.html'))

describe('website', () => {
  it('offers no pricing, paid plans, trials or checkout links', () => {
    for (const f of pages) expect(read(f), f).not.toMatch(/pricing|buy\.tracewise\.app|data-plan|refund|free trial|per user per year|sales@/i)
    expect(read('index.html')).toContain('Every feature is included')
  })

  it('links only to pages that exist', () => {
    for (const f of pages) {
      for (const [, href] of read(f).matchAll(/href="([^"#:]+\.(?:html|css))"/g)) expect(readdirSync(dir), `${f} → ${href}`).toContain(href)
      for (const [, src] of read(f).matchAll(/(?:src|href|content)="(assets\/[^"]+)"/g)) expect(existsSync(join(dir, src)), `${f} → ${src}`).toBe(true)
      expect(read(f), f).toMatch(/<title>[^<]+<\/title>/)
    }
  })
})
