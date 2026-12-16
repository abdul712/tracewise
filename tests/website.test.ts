import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../website')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')
const pages = readdirSync(dir).filter((f) => f.endsWith('.html'))

describe('website', () => {
  it('offers no paid plans, trials or checkout links', () => {
    for (const f of pages) expect(read(f), f).not.toMatch(/buy\.tracewise\.app|data-plan|refund|free trial|per user per year/i)
    expect(read('pricing.html')).toContain('Tracewise is free.')
  })

  it('links only to pages that exist', () => {
    for (const f of pages) {
      for (const [, href] of read(f).matchAll(/href="([^"#:]+\.(?:html|css))"/g)) expect(readdirSync(dir), `${f} → ${href}`).toContain(href)
      expect(read(f), f).toMatch(/<title>[^<]+<\/title>/)
    }
  })
})
