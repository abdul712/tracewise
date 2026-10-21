import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PLANS, REFUND_DAYS } from '../src/shared/editions'

const dir = join(__dirname, '../website')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')
const pages = readdirSync(dir).filter((f) => f.endsWith('.html'))

describe('website', () => {
  it('shows the same prices as the app', () => {
    const html = read('pricing.html')
    for (const [plan, { price, note }] of Object.entries(PLANS)) {
      expect(html, plan).toContain(`data-plan="${plan}">${price}<`)
      expect(html, plan).toContain(note)
    }
  })

  it('shows the same refund window as the app', () => {
    for (const f of pages) for (const [, days] of read(f).matchAll(/data-refund-days>(\d+)</g)) expect(Number(days), f).toBe(REFUND_DAYS)
    expect(read('refunds.html')).toContain('data-refund-days')
  })

  it('links only to pages that exist', () => {
    for (const f of pages) {
      for (const [, href] of read(f).matchAll(/href="([^"#:]+\.(?:html|css))"/g)) expect(readdirSync(dir), `${f} → ${href}`).toContain(href)
      expect(read(f), f).toMatch(/<title>[^<]+<\/title>/)
    }
  })
})
