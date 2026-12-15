// Injected into every page of the recorded browser (Playwright addInitScript).
// Plain JavaScript on purpose: it is shipped to the page verbatim.
// Emits user actions with semantic locators through the exposed binding window.__twEmit.
;(() => {
  if (window.__twInstalled) return
  window.__twInstalled = true

  const config = window.__twConfig || {}
  const TEST_ID_ATTRS = config.testIdAttributes || ['data-testid', 'data-test', 'data-test-id', 'data-cy', 'data-qa']
  const state = { assertMode: false, paused: false }
  const lastValues = new WeakMap()

  const emit = (payload) => {
    if (state.paused || typeof window.__twEmit !== 'function') return
    try {
      // A JSON string works with both Playwright bindings and raw CDP Runtime.addBinding.
      window.__twEmit(JSON.stringify(payload))
    } catch (_) {
      /* the binding can disappear while the page unloads */
    }
  }

  // ---------- accessibility helpers ----------
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const cssEscape = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\$&'))

  const TEXT_INPUTS = new Set(['text', 'email', 'tel', 'url', 'search', 'number', 'password', 'date', 'datetime-local', 'month', 'time', 'week', ''])

  function inputType(el) {
    return (el.getAttribute('type') || 'text').toLowerCase()
  }

  function isTextEntry(el) {
    if (el.isContentEditable) return true
    if (el.tagName === 'TEXTAREA') return true
    return el.tagName === 'INPUT' && TEXT_INPUTS.has(inputType(el))
  }

  function implicitRole(el) {
    const explicit = el.getAttribute('role')
    if (explicit) return explicit.split(' ')[0]
    const tag = el.tagName
    switch (tag) {
      case 'A':
      case 'AREA':
        return el.hasAttribute('href') ? 'link' : null
      case 'BUTTON':
        return 'button'
      case 'SUMMARY':
        return null
      case 'SELECT':
        return el.multiple || el.size > 1 ? 'listbox' : 'combobox'
      case 'TEXTAREA':
        return 'textbox'
      case 'OPTION':
        return 'option'
      case 'IMG':
        return el.getAttribute('alt') === '' ? 'presentation' : 'img'
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6':
        return 'heading'
      case 'LI':
        return 'listitem'
      case 'NAV':
        return 'navigation'
      case 'DIALOG':
        return 'dialog'
      case 'INPUT': {
        const t = inputType(el)
        if (['button', 'submit', 'reset', 'image'].includes(t)) return 'button'
        if (t === 'checkbox') return 'checkbox'
        if (t === 'radio') return 'radio'
        if (t === 'range') return 'slider'
        if (t === 'number') return 'spinbutton'
        if (t === 'search') return el.hasAttribute('list') ? 'combobox' : 'searchbox'
        if (['text', 'email', 'tel', 'url', ''].includes(t)) return el.hasAttribute('list') ? 'combobox' : 'textbox'
        return null
      }
      default:
        return null
    }
  }

  function labelText(el) {
    const parts = []
    if (el.labels && el.labels.length) for (const l of el.labels) parts.push(norm(l.innerText || l.textContent))
    return norm(parts.join(' '))
  }

  function accessibleName(el) {
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const text = by
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((n) => norm(n.innerText || n.textContent))
        .join(' ')
      if (norm(text)) return norm(text)
    }
    const aria = el.getAttribute('aria-label')
    if (norm(aria)) return norm(aria)
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      const t = inputType(el)
      if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(t)) return norm(el.value) || (t === 'submit' ? 'Submit' : t === 'reset' ? 'Reset' : '')
      if (el.tagName === 'INPUT' && t === 'image') return norm(el.getAttribute('alt'))
      const label = labelText(el)
      if (label) return label
      return norm(el.getAttribute('title')) || norm(el.getAttribute('placeholder'))
    }
    if (el.tagName === 'IMG') return norm(el.getAttribute('alt')) || norm(el.getAttribute('title'))
    const text = norm(el.innerText || el.textContent)
    if (text) return text.length > 80 ? '' : text
    return norm(el.getAttribute('title'))
  }

  function visible(el) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return false
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0
  }

  // Elements a role locator might also match, scanned to check uniqueness.
  function countRoleName(role, name) {
    let n = 0
    const all = document.querySelectorAll('a,button,input,select,textarea,img,h1,h2,h3,h4,h5,h6,li,option,nav,dialog,[role]')
    for (const el of all) {
      if (implicitRole(el) !== role) continue
      if (name !== undefined && accessibleName(el) !== name) continue
      if (!visible(el)) continue
      n++
      if (n > 1) return n
    }
    return n
  }

  function countText(text) {
    let n = 0
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
    while (walker.nextNode()) {
      const el = walker.currentNode
      if (el.children.length === 0 && norm(el.textContent) === text && visible(el)) {
        n++
        if (n > 1) return n
      }
    }
    return n
  }

  function countLabel(label) {
    let n = 0
    for (const el of document.querySelectorAll('input,select,textarea')) {
      if (labelText(el) === label || norm(el.getAttribute('aria-label')) === label) n++
    }
    return n
  }

  function uniqueCss(el) {
    for (const a of TEST_ID_ATTRS) {
      const v = el.getAttribute(a)
      if (v) {
        const sel = `[${a}="${v.replace(/"/g, '\\"')}"]`
        if (document.querySelectorAll(sel).length === 1) return sel
      }
    }
    if (el.id && !/\d{3,}|^[a-f0-9-]{16,}$|^:r/i.test(el.id)) {
      const sel = `#${cssEscape(el.id)}`
      if (document.querySelectorAll(sel).length === 1) return sel
    }
    const name = el.getAttribute('name')
    if (name) {
      const sel = `${el.tagName.toLowerCase()}[name="${name.replace(/"/g, '\\"')}"]`
      if (document.querySelectorAll(sel).length === 1) return sel
    }
    const parts = []
    let node = el
    while (node && node.nodeType === 1 && node !== document.body && parts.length < 6) {
      let part = node.tagName.toLowerCase()
      const stable = [...node.classList].filter((c) => !/\d|__|^(css|sc|jsx|tw)-|^_/.test(c)).slice(0, 2)
      if (stable.length) part += '.' + stable.map(cssEscape).join('.')
      const parent = node.parentElement
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === node.tagName)
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
      }
      parts.unshift(part)
      const sel = parts.join(' > ')
      try {
        if (document.querySelectorAll(sel).length === 1) return sel
      } catch (_) {
        break
      }
      node = parent
    }
    return parts.join(' > ')
  }

  /** Locators for an element, each included only when it matches exactly one element. */
  function locatorsFor(el) {
    const out = []
    for (const attr of TEST_ID_ATTRS) {
      const testId = el.getAttribute(attr)
      if (testId && document.querySelectorAll(`[${attr}="${testId.replace(/"/g, '\\"')}"]`).length === 1) {
        out.push(attr === 'data-testid' ? { kind: 'testid', value: testId } : { kind: 'testid', value: testId, attribute: attr })
        break
      }
    }

    const role = implicitRole(el)
    const name = accessibleName(el)
    if (role && name && countRoleName(role, name) === 1) out.push({ kind: 'role', role, name })
    else if (role && !name && countRoleName(role) === 1) out.push({ kind: 'role', role })

    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
      const label = labelText(el) || norm(el.getAttribute('aria-label'))
      if (label && countLabel(label) === 1) out.push({ kind: 'label', value: label })
      const ph = el.getAttribute('placeholder')
      if (ph && document.querySelectorAll(`[placeholder="${ph.replace(/"/g, '\\"')}"]`).length === 1) out.push({ kind: 'placeholder', value: ph })
    }
    if (el.tagName === 'IMG' && el.getAttribute('alt')) out.push({ kind: 'alt', value: el.getAttribute('alt') })
    const title = el.getAttribute('title')
    if (title && document.querySelectorAll(`[title="${title.replace(/"/g, '\\"')}"]`).length === 1) out.push({ kind: 'title', value: title })

    if (!role || !name) {
      const text = norm(el.innerText || el.textContent)
      if (text && text.length <= 60 && countText(text) === 1) out.push({ kind: 'text', value: text })
    }
    out.push({ kind: 'css', value: uniqueCss(el) })
    return out
  }

  const INTERACTIVE = 'a,button,input,select,textarea,label,summary,option,[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[onclick],[tabindex]:not([tabindex="-1"])'

  function targetOf(event) {
    const path = event.composedPath ? event.composedPath() : [event.target]
    const first = path.find((n) => n && n.nodeType === 1) || event.target
    const hit = first.closest ? first.closest(INTERACTIVE) : null
    // A <label> click is recorded against the control it labels.
    if (hit && hit.tagName === 'LABEL' && hit.control) return hit.control
    return hit || first
  }

  function describe(el) {
    return {
      tag: el.tagName.toLowerCase(),
      role: implicitRole(el) || undefined,
      name: accessibleName(el) || undefined,
      inputType: el.tagName === 'INPUT' ? inputType(el) : undefined,
    }
  }

  function base(el) {
    const r = el.getBoundingClientRect()
    return {
      locators: locatorsFor(el),
      element: describe(el),
      bbox: { x: r.x, y: r.y, width: r.width, height: r.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      url: location.href,
      title: document.title,
      ts: Date.now(),
    }
  }

  const isSecret = (el) => el.tagName === 'INPUT' && (inputType(el) === 'password' || /otp|one-time|cvc|cvv|pin/i.test(el.autocomplete || el.name || ''))

  function flushFill(el) {
    if (!el || !isTextEntry(el)) return
    const value = el.isContentEditable ? el.innerText : el.value
    if (lastValues.get(el) === value) return
    lastValues.set(el, value)
    emit({ type: 'fill', value, secret: isSecret(el), ...base(el) })
  }

  // ---------- assert mode overlay ----------
  let overlay = null
  function showOverlay(el) {
    if (!overlay) {
      overlay = document.createElement('div')
      overlay.setAttribute('data-tracewise-overlay', '')
      Object.assign(overlay.style, {
        position: 'fixed',
        zIndex: '2147483647',
        pointerEvents: 'none',
        border: '2px solid #6d5efc',
        background: 'rgba(109,94,252,0.12)',
        borderRadius: '4px',
        transition: 'all 80ms ease-out',
      })
      document.documentElement.appendChild(overlay)
    }
    const r = el.getBoundingClientRect()
    Object.assign(overlay.style, { display: 'block', left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' })
  }
  function hideOverlay() {
    if (overlay) overlay.style.display = 'none'
  }

  function assertTarget(event) {
    const path = event.composedPath ? event.composedPath() : [event.target]
    return path.find((n) => n && n.nodeType === 1 && n !== overlay) || event.target
  }

  // ---------- listeners ----------
  document.addEventListener(
    'mousemove',
    (e) => {
      if (state.assertMode) showOverlay(assertTarget(e))
    },
    true,
  )

  const swallow = (e) => {
    if (!state.assertMode) return false
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation()
    return true
  }
  document.addEventListener('mousedown', swallow, true)
  document.addEventListener('mouseup', swallow, true)
  document.addEventListener('pointerdown', swallow, true)
  document.addEventListener('pointerup', swallow, true)

  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return
      if (state.assertMode) {
        swallow(e)
        const el = assertTarget(e)
        const text = norm(el.innerText || el.value || '')
        const isField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
        const kind = isField ? 'value' : text && text.length <= 120 ? 'text' : 'visible'
        emit({ type: 'assert', kind, expected: isField ? el.value : kind === 'text' ? text : undefined, ...base(el) })
        state.assertMode = false
        hideOverlay()
        return
      }
      const el = targetOf(e)
      if (!el || el === document.documentElement || el === document.body) return
      if (isTextEntry(el) || el.tagName === 'SELECT' || el.tagName === 'OPTION') return
      if (el.tagName === 'INPUT' && ['checkbox', 'radio', 'file'].includes(inputType(el))) return
      const active = document.activeElement
      if (active && active !== el) flushFill(active)
      emit({ type: e.detail === 2 ? 'dblclick' : 'click', ...base(el) })
    },
    true,
  )

  document.addEventListener(
    'change',
    (e) => {
      if (!e.isTrusted) return
      const el = e.target
      if (!el || el.nodeType !== 1) return
      if (el.tagName === 'SELECT') {
        const opt = el.selectedOptions && el.selectedOptions[0]
        emit({ type: 'select', value: opt ? opt.value || norm(opt.textContent) : el.value, ...base(el) })
      } else if (el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(inputType(el))) {
        emit({ type: el.checked || inputType(el) === 'radio' ? 'check' : 'uncheck', ...base(el) })
      } else if (el.tagName === 'INPUT' && inputType(el) === 'file') {
        emit({ type: 'upload', value: [...(el.files || [])].map((f) => f.name).join(', '), ...base(el) })
      } else {
        flushFill(el)
      }
    },
    true,
  )

  document.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted) return
      if (state.assertMode && e.key === 'Escape') {
        state.assertMode = false
        hideOverlay()
        emit({ type: 'assert-cancel' })
        return
      }
      if (['Enter', 'Escape', 'Tab'].includes(e.key) === false) return
      const el = e.target
      if (!el || el.nodeType !== 1) return
      if (e.key === 'Tab') {
        flushFill(el)
        return
      }
      if (e.key === 'Enter' && el.tagName === 'TEXTAREA') return
      flushFill(el)
      emit({ type: 'press', key: e.key, ...base(el) })
    },
    true,
  )

  document.addEventListener('blur', (e) => flushFill(e.target), true)

  // ---------- error toast detection ----------
  // Elements that are error messages by construction: any text counts.
  const ERROR_SEL =
    '[data-test*=error],[data-testid*=error],.error-message-container,[class*=error-message],.Toastify__toast--error,.alert-danger,.alert-error,.notification.is-danger,.ant-message-error,.MuiAlert-standardError,.MuiAlert-filledError,[data-sonner-toast][data-type=error],.chakra-alert[data-status=error],.invalid-feedback'
  // Generic live regions and toasts: only text that reads like an error counts.
  const GENERIC_SEL = '[role=alert],[aria-live=assertive],.toast'
  const TOAST_SEL = `${ERROR_SEL},${GENERIC_SEL}`
  const ERROR_WORDS = /error|failed|failure|invalid|incorrect|wrong|unable|denied|not found|exception|problem|unexpected|try again|could not|couldn't|locked|forbidden|expired|required|not allowed|sorry/i
  const seen = new Map()

  function checkToast(node) {
    if (!node || node.nodeType !== 1 || node.hasAttribute('data-tracewise-overlay')) return
    const candidates = node.matches(TOAST_SEL) ? [node] : [...node.querySelectorAll(TOAST_SEL)]
    for (const el of candidates) {
      const text = norm(el.innerText || el.textContent)
      if (!text || text.length > 300) continue
      if (!el.matches(ERROR_SEL) && !ERROR_WORDS.test(text)) continue
      const now = Date.now()
      if (seen.has(text) && now - seen.get(text) < 5000) continue
      seen.set(text, now)
      setTimeout(() => {
        if (visible(el)) emit({ type: 'toast', text, url: location.href, ts: Date.now() })
      }, 150)
    }
  }

  const startObserver = () => {
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') r.addedNodes.forEach(checkToast)
        else if (r.type === 'characterData' && r.target.parentElement) checkToast(r.target.parentElement.closest(TOAST_SEL))
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
  }
  if (document.documentElement) startObserver()
  else document.addEventListener('DOMContentLoaded', startObserver)

  // ---------- helpers for replay healing ----------
  window.__twLocatorsFor = (el) => locatorsFor(el)
  /** Interactive elements on the page with their locators, for AI healing. */
  window.__twCandidates = () => {
    const out = []
    for (const el of document.querySelectorAll(INTERACTIVE + ',h1,h2,h3,[data-test],[data-testid]')) {
      if (!visible(el) || out.length >= 80) continue
      const d = describe(el)
      out.push({ tag: d.tag, role: d.role, name: (d.name || norm(el.innerText || el.value || '')).slice(0, 80), locators: locatorsFor(el) })
    }
    return out
  }

  // ---------- masking for drivers without native screenshot masks ----------
  let maskStyle = null
  window.__twMask = (selectors, on) => {
    if (!on) {
      if (maskStyle) maskStyle.remove()
      maskStyle = null
      return
    }
    maskStyle = document.createElement('style')
    maskStyle.textContent = selectors
      .map((s) => `${s}{color:transparent!important;-webkit-text-fill-color:transparent!important;background:#1f1f28!important;text-shadow:none!important;border-color:#1f1f28!important}${s} *{visibility:hidden!important}`)
      .join('\n')
    document.documentElement.appendChild(maskStyle)
  }

  // ---------- voice and typed commands ----------
  // The engine finds an element here, then clicks and types with real (trusted) input,
  // so the listeners above record the action exactly as if the tester had done it.
  const words = (s) =>
    norm(String(s || ''))
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[_\-./:#]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()

  const FIELD_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton'])
  const ROLE_OK = {
    button: (el, role) => role === 'button' || (el.tagName === 'INPUT' && ['submit', 'button', 'reset', 'image'].includes(inputType(el))),
    link: (el, role) => role === 'link',
    textbox: (el, role) => isTextEntry(el) || FIELD_ROLES.has(role),
    checkbox: (el, role) => role === 'checkbox' || role === 'switch',
    radio: (el, role) => role === 'radio',
    combobox: (el, role) => el.tagName === 'SELECT' || role === 'combobox' || role === 'listbox',
    tab: (el, role) => role === 'tab',
    menuitem: (el, role) => role === 'menuitem' || role === 'menuitemcheckbox' || role === 'menuitemradio',
    heading: (el, role) => role === 'heading',
    img: (el, role) => role === 'img',
    option: (el, role) => role === 'option',
  }

  function namesOf(el) {
    const out = [accessibleName(el), labelText(el), el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('alt'), el.getAttribute('name'), el.id]
    for (const attr of TEST_ID_ATTRS) out.push(el.getAttribute(attr))
    if (el.tagName === 'INPUT' && ['submit', 'button'].includes(inputType(el))) out.push(el.value)
    const text = norm(el.innerText || '')
    if (text && text.length <= 120) out.push(text)
    return out.map(words).filter(Boolean)
  }

  function nameScore(names, want) {
    if (!want) return 0
    const wantWords = want.split(' ')
    let best = 0
    for (const n of names) {
      if (n === want) return 100
      if (n.startsWith(want + ' ') || n.endsWith(' ' + want)) best = Math.max(best, 80 - Math.min(20, n.length - want.length))
      else if (n.includes(want)) best = Math.max(best, 70 - Math.min(20, n.length - want.length))
      else if (want.includes(n) && n.length >= 3) best = Math.max(best, 45)
      else {
        const have = new Set(n.split(' '))
        const hits = wantWords.filter((w) => have.has(w) || [...have].some((h) => h.length > 3 && (h.startsWith(w) || w.startsWith(h)))).length
        if (hits) best = Math.max(best, Math.round((hits / wantWords.length) * 55) - (hits < wantWords.length ? 10 : 0))
      }
    }
    return best
  }

  const CANDIDATES = INTERACTIVE + ',[role],h1,h2,h3,h4,h5,h6,img,[data-test],[data-testid],td,th,li,p,span,div,dt,dd'

  /** Ranked elements matching a spoken name and optional role; the best first. */
  function findAll(target) {
    const want = words(target.name)
    const roleOk = target.role && ROLE_OK[target.role]
    const scored = []
    const seen = new Set()
    for (const raw of document.querySelectorAll(CANDIDATES)) {
      if (raw.closest('[data-tracewise-overlay]')) continue
      // Text inside a button or link counts for the button or link.
      let el = raw
      if (!raw.matches(INTERACTIVE)) {
        const up = raw.closest(INTERACTIVE)
        if (up) el = up
      }
      if (el.tagName === 'LABEL' && el.control) el = el.control
      if (seen.has(el)) continue
      seen.add(el)
      const hidden = !visible(el)
      // Custom checkboxes often hide the real input behind a styled label.
      if (hidden && !(el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(inputType(el)) && el.labels && el.labels.length)) continue
      const role = implicitRole(el)
      let score = nameScore(namesOf(el), want)
      if (!score) continue
      const interactive = el.matches(INTERACTIVE) || isTextEntry(el)
      if (interactive) score += 15
      if (roleOk) score += roleOk(el, role) ? 25 : -40
      // Prefer the smallest element that matches (a cell over its row).
      if (!interactive) score -= Math.min(15, Math.floor(norm(el.innerText || '').length / 40))
      if (score > 25) scored.push({ el, score })
    }
    scored.sort((a, b) => b.score - a.score || (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    if (!scored.length) return []
    // Elements as good as the best one, in page order, so "the second Add to cart" works.
    const top = scored[0].score
    const tied = scored.filter((s) => s.score >= top - 5).map((s) => s.el)
    tied.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    return tied
  }

  let lastFound = null

  function pointFor(el) {
    // A hidden checkbox is clicked through its label.
    const hit = !visible(el) && el.labels && el.labels[0] ? el.labels[0] : el
    hit.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    const r = hit.getBoundingClientRect()
    let x = r.x + r.width / 2
    let y = r.y + r.height / 2
    // Something covering the centre (a badge, an icon) is fine if it is inside the element.
    const top = document.elementFromPoint(x, y)
    if (top && top !== hit && !hit.contains(top) && !top.contains(hit)) {
      x = r.x + Math.min(8, r.width / 2)
      y = r.y + Math.min(8, r.height / 2)
    }
    return { x, y }
  }

  /** Find an element for a command; returns where to click and what it is. */
  window.__twFind = (target) => {
    const all = findAll(target)
    if (!all.length) return { found: false, count: 0 }
    const nth = target.nth === undefined ? 0 : target.nth < 0 ? all.length + target.nth : target.nth
    const el = all[Math.max(0, Math.min(all.length - 1, nth))]
    lastFound = el
    const { x, y } = pointFor(el)
    const d = describe(el)
    return {
      found: true,
      count: all.length,
      x,
      y,
      tag: d.tag,
      role: d.role,
      name: d.name || norm(el.innerText || el.value || '').slice(0, 80),
      text: isTextEntry(el),
      select: el.tagName === 'SELECT',
      checkbox: el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(inputType(el)) ? true : ['checkbox', 'switch', 'radio'].includes(d.role || ''),
      checked: el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true',
      value: el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ? el.value : undefined,
    }
  }

  /** Select the text in the field found last, so typing replaces it. */
  window.__twSelectAll = () => {
    const el = document.activeElement
    if (!el) return false
    if (typeof el.select === 'function') el.select()
    else if (el.isContentEditable) document.execCommand('selectAll')
    return true
  }

  /** Record the field's value now instead of on blur. */
  window.__twFlush = () => flushFill(document.activeElement)

  /** Choose an option in the <select> found last; records the select step. */
  window.__twChoose = (value) => {
    const el = lastFound
    if (!el || el.tagName !== 'SELECT') return { ok: false, message: 'That is not a dropdown.' }
    const want = words(value)
    let best = null
    let bestScore = 0
    for (const opt of el.options) {
      const s = nameScore([words(opt.textContent), words(opt.value), words(opt.label)].filter(Boolean), want)
      if (s > bestScore) {
        best = opt
        bestScore = s
      }
    }
    if (!best || bestScore < 30) return { ok: false, message: `No option like "${value}". Options: ${[...el.options].map((o) => norm(o.textContent)).slice(0, 8).join(', ')}` }
    el.value = best.value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    emit({ type: 'select', value: best.value || norm(best.textContent), ...base(el) })
    return { ok: true, option: norm(best.textContent) }
  }

  /** Spoken assertions: record a passing assert step, or report what is missing. */
  window.__twAssert = (a) => {
    if (a.kind === 'text') {
      const want = norm(a.text).toLowerCase()
      let best = null
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('[data-tracewise-overlay],script,style,noscript')) continue
        const t = norm(el.innerText || '')
        if (!t || !t.toLowerCase().includes(want) || !visible(el)) continue
        if (!best || t.length < norm(best.innerText).length) best = el
      }
      if (!best) {
        // Spoken text loses punctuation and case: compare words too.
        const w = words(a.text)
        for (const el of document.querySelectorAll('body *')) {
          const t = words(el.innerText || '')
          if (!t || !t.includes(w) || !visible(el)) continue
          if (!best || t.length < words(best.innerText).length) best = el
        }
      }
      if (!best) return { ok: false, message: `"${a.text}" is not on the page.` }
      const shown = norm(best.innerText)
      emit({ type: 'assert', kind: 'text', expected: shown.length <= 120 ? shown : a.text, ...base(best) })
      return { ok: true }
    }
    const all = findAll(a.target)
    if (!all.length) return { ok: false, message: `Could not find "${a.target.name}".` }
    const el = all[0]
    if (a.kind === 'visible') {
      if (!visible(el)) return { ok: false, message: `"${a.target.name}" is not visible.` }
      emit({ type: 'assert', kind: 'visible', ...base(el) })
      return { ok: true }
    }
    const value = el.isContentEditable ? el.innerText : el.value !== undefined ? String(el.value) : norm(el.innerText)
    if (!words(value).includes(words(a.value))) return { ok: false, message: `"${a.target.name}" has "${value}", not "${a.value}".`, actual: value }
    emit({ type: 'assert', kind: 'value', expected: value, ...base(el) })
    return { ok: true }
  }

  /** Elements a command could target, for suggestions and the voice agent. */
  window.__twOutline = () => {
    const out = []
    for (const el of document.querySelectorAll(INTERACTIVE + ',h1,h2,h3')) {
      if (out.length >= 120 || !visible(el)) continue
      const d = describe(el)
      const name = d.name || norm(el.innerText || el.value || el.getAttribute('placeholder') || '').slice(0, 80)
      if (!name && !isTextEntry(el)) continue
      out.push({ role: d.role || d.tag, name, value: isTextEntry(el) && !isSecret(el) ? el.value : undefined, checked: el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(inputType(el)) ? el.checked : undefined })
    }
    return { url: location.href, title: document.title, elements: out, text: norm(document.body ? document.body.innerText : '').slice(0, 2000) }
  }

  // ---------- control channel from the engine ----------
  window.__twControl = (cmd) => {
    if (cmd.assertMode !== undefined) {
      state.assertMode = cmd.assertMode
      if (!state.assertMode) hideOverlay()
    }
    if (cmd.paused !== undefined) state.paused = cmd.paused
    return { ...state }
  }
})()
