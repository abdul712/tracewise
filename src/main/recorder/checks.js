// Injected with the capture script. Visual anomaly and performance checks,
// called by the recorder after page loads and actions.
;(() => {
  if (window.__twChecks) return
  const perf = { lcp: 0, cls: 0 }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) perf.lcp = Math.max(perf.lcp, e.renderTime || e.loadTime || e.startTime)
    }).observe({ type: 'largest-contentful-paint', buffered: true })
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) perf.cls += e.value
    }).observe({ type: 'layout-shift', buffered: true })
  } catch (_) {
    /* older engines */
  }

  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
  }
  const path = (el) => {
    if (el.id) return `#${el.id}`
    const attr = ['data-testid', 'data-test', 'name'].find((a) => el.getAttribute(a))
    if (attr) return `${el.tagName.toLowerCase()}[${attr}="${el.getAttribute(attr)}"]`
    const cls = [...el.classList].slice(0, 2).join('.')
    return el.tagName.toLowerCase() + (cls ? `.${cls}` : '')
  }

  window.__twChecks = () => {
    const issues = []
    const push = (rule, text, el) => issues.length < 25 && issues.push({ rule, text, selector: el ? path(el) : undefined })

    // Broken images
    for (const img of document.images) {
      if (img.complete && img.naturalWidth === 0 && img.currentSrc && visible(img)) push('broken-image', `Image failed to load: ${img.currentSrc.slice(0, 160)}`, img)
    }
    // Same image used for different items in a list (e.g. every product shows one photo)
    const groups = new Map()
    for (const img of document.images) {
      if (!visible(img) || !img.alt) continue
      const key = img.currentSrc
      if (!groups.has(key)) groups.set(key, new Set())
      groups.get(key).add(img.alt.trim())
    }
    for (const [src, alts] of groups) {
      if (alts.size >= 3) push('mismatched-images', `${alts.size} different items share one image (${src.split('/').pop()})`)
    }
    // Horizontal overflow
    if (document.documentElement.scrollWidth > window.innerWidth + 8) push('horizontal-overflow', `Page is ${document.documentElement.scrollWidth - window.innerWidth}px wider than the window`)
    // Overlapping controls
    const controls = [...document.querySelectorAll('a,button,input,select,textarea,[role=button]')].filter(visible).slice(0, 250)
    const rects = controls.map((el) => el.getBoundingClientRect())
    let overlaps = 0
    for (let i = 0; i < controls.length && overlaps < 5; i++) {
      for (let j = i + 1; j < controls.length && overlaps < 5; j++) {
        if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue
        const a = rects[i]
        const b = rects[j]
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (w <= 0 || h <= 0) continue
        const smaller = Math.min(a.width * a.height, b.width * b.height)
        if ((w * h) / smaller > 0.35) {
          overlaps++
          push('overlap', `Controls overlap: ${path(controls[i])} and ${path(controls[j])}`, controls[i])
        }
      }
    }
    // Controls pushed off screen
    for (let i = 0; i < controls.length; i++) {
      const r = rects[i]
      if (r.right < 0 || r.left > document.documentElement.scrollWidth) push('offscreen', `Control is outside the page: ${path(controls[i])}`, controls[i])
    }
    // Clipped text
    let clipped = 0
    for (const el of document.querySelectorAll('button,a,label,h1,h2,h3,td,th')) {
      if (clipped >= 3 || !visible(el)) continue
      const cs = getComputedStyle(el)
      if (cs.overflow === 'hidden' && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2) {
        clipped++
        push('clipped-text', `Text is cut off: "${(el.innerText || '').trim().slice(0, 40)}"`, el)
      }
    }
    return issues
  }

  window.__twPerf = () => {
    const nav = performance.getEntriesByType('navigation')[0]
    return {
      load: nav ? Math.round(nav.loadEventEnd || nav.domContentLoadedEventEnd) : 0,
      lcp: Math.round(perf.lcp),
      cls: Math.round(perf.cls * 1000) / 1000,
      url: location.href,
    }
  }
})()
