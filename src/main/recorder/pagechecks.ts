import type { Settings } from '@shared/types'
import axeSource from 'axe-core/axe.min.js?raw'
import type { DriverHost } from './drivers/types'

type Evaluate = (expression: string) => Promise<unknown>

const AXE_RUN = `(async () => {
  if (!window.axe) return []
  const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
  return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, count: v.nodes.length, target: (v.nodes[0] && v.nodes[0].target.join(' ')) || '' }))
})()`

/**
 * Visual anomaly, accessibility (axe-core) and performance (Web Vitals) checks,
 * shared by every driver that can evaluate script in the page.
 */
export class PageChecks {
  private timer: NodeJS.Timeout | null = null
  private reported = new Set<string>()
  private a11yDone = new Set<string>()
  private perfDone = new Set<string>()
  stopped = false
  paused = false

  constructor(
    private host: DriverHost,
    private settings: Settings,
  ) {}

  schedule(evaluate: Evaluate, url: () => string, delay = 1200) {
    const c = this.settings.capture
    if (!c.visualChecks && !c.a11yChecks && !c.perfChecks) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run(evaluate, url()), delay)
  }

  cancel() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
  }

  async run(evaluate: Evaluate, href: string) {
    if (this.stopped || this.paused || !href) return
    const c = this.settings.capture
    let path = ''
    try {
      path = new URL(href).pathname
    } catch {
      return
    }
    try {
      if (c.visualChecks) {
        const issues = ((await evaluate('window.__twChecks ? window.__twChecks() : []')) ?? []) as { rule: string; text: string; selector?: string }[]
        for (const i of issues) {
          const key = `v:${path}:${i.rule}:${i.text}`
          if (this.reported.has(key)) continue
          this.reported.add(key)
          this.host.event({ kind: 'visual', level: 'warning', text: i.text, data: { rule: i.rule, selector: i.selector, url: href }, isFailure: true })
        }
      }
      if (c.perfChecks && !this.perfDone.has(path)) {
        const p = (await evaluate('window.__twPerf ? window.__twPerf() : null')) as { load: number; lcp: number; cls: number } | null
        if (p && p.load > 0) {
          this.perfDone.add(path)
          const flags: [string, number, number, string][] = [
            ['LCP', p.lcp, 2500, `Largest contentful paint ${(p.lcp / 1000).toFixed(1)} s on ${path}`],
            ['Load', p.load, 5000, `Page load ${(p.load / 1000).toFixed(1)} s on ${path}`],
            ['CLS', p.cls, 0.1, `Layout shift score ${p.cls} on ${path}`],
          ]
          for (const [metric, value, limit, text] of flags) {
            if (value > limit) this.host.event({ kind: 'perf', level: 'warning', text, data: { metric, value, url: href }, isFailure: false })
          }
        }
      }
      if (c.a11yChecks && !this.a11yDone.has(path)) {
        this.a11yDone.add(path)
        await evaluate(axeSource)
        const violations = ((await evaluate(AXE_RUN)) ?? []) as { id: string; impact: string; help: string; count: number; target?: string }[]
        for (const v of violations) {
          if (!['serious', 'critical'].includes(v.impact)) continue
          this.host.event({
            kind: 'a11y',
            level: 'warning',
            text: `Accessibility (${v.impact}): ${v.help} — ${v.count} element${v.count === 1 ? '' : 's'} on ${path}`,
            data: { rule: v.id, impact: v.impact, selector: v.target, url: href },
            isFailure: false,
          })
        }
      }
    } catch {
      /* the page navigated during the check */
    }
  }
}
