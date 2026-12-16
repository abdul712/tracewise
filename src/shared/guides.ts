/**
 * User guides: Markdown files in docs/guides/ with a small front-matter block.
 * The same files render on GitHub and inside the app (Help screen).
 */

export interface GuideMeta {
  id: string
  title: string
  category: string
  order: number
  summary: string
  /** Screens or settings this guide explains, used for contextual help. */
  topics: string[]
}

export interface Guide extends GuideMeta {
  body: string
  headings: { id: string; text: string; level: number }[]
}

export const GUIDE_CATEGORIES = ['Getting started', 'Recording', 'Reviewing', 'Defects', 'Tests and automation', 'Reports and sharing', 'AI', 'Integrations', 'Team', 'Administration', 'Help'] as const

/** Parse `---\nkey: value\n---` front matter. Lists use comma separation. */
export function parseGuide(file: string, input: string): Guide {
  // Windows checkouts can turn line endings into CRLF; normalise so front matter still parses.
  const raw = input.replace(/\r\n?/g, '\n')
  const id = file.replace(/^.*\//, '').replace(/\.md$/, '').replace(/^\d+-/, '')
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw)
  const fm: Record<string, string> = {}
  if (m) {
    for (const line of m[1].split('\n')) {
      const i = line.indexOf(':')
      if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim()
    }
  }
  const body = m ? raw.slice(m[0].length) : raw
  const headings = [...body.matchAll(/^(#{2,3}) (.+)$/gm)].map((h) => ({ id: slug(h[2]), text: stripInline(h[2]), level: h[1].length }))
  return {
    id,
    title: fm.title ?? id,
    category: fm.category ?? 'Help',
    order: Number(fm.order ?? 100),
    summary: fm.summary ?? '',
    topics: (fm.topics ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    body,
    headings,
  }
}

export function slug(text: string): string {
  return stripInline(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function stripInline(s: string): string {
  return s.replace(/[*`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Inline Markdown: code, bold, italics, links, keyboard keys ([[Ctrl+K]]). Input is escaped first. */
export function renderInline(text: string): string {
  const codes: string[] = []
  let s = escapeHtml(text).replace(/`([^`]+)`/g, (_, c: string) => {
    codes.push(`<code>${c}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })
  s = s
    .replace(/\[\[([^\]]+)\]\]/g, (_, k: string) => `<span class="keys">${k.split('+').map((p) => `<kbd>${p.trim()}</kbd>`).join('<span class="kplus">+</span>')}</span>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
      const safe = /^(https?:|#\/|guide:|mailto:)/.test(href) ? href : '#'
      const external = /^https?:/.test(safe)
      return `<a href="${safe}"${external ? ' data-external="1"' : ''}>${label}</a>`
    })
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[Number(i)])
}

/**
 * Block Markdown → HTML for the in-app reader: headings (with anchors), paragraphs,
 * lists, numbered steps, code blocks, tables and callouts (`> **Tip:** …`).
 */
export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let i = 0
  const para: string[] = []
  const flush = () => {
    if (para.length) out.push(`<p>${renderInline(para.join(' '))}</p>`)
    para.length = 0
  }
  while (i < lines.length) {
    const line = lines[i]
    if (/^```/.test(line)) {
      flush()
      const lang = line.slice(3).trim()
      const code: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      out.push(`<pre data-lang="${escapeHtml(lang)}"><code>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    const h = /^(#{1,4}) (.+)$/.exec(line)
    if (h) {
      flush()
      const level = h[1].length
      out.push(`<h${level} id="${slug(h[2])}">${renderInline(h[2])}</h${level}>`)
      i++
      continue
    }
    if (/^> /.test(line)) {
      flush()
      const quote: string[] = []
      while (i < lines.length && /^> ?/.test(lines[i])) quote.push(lines[i++].replace(/^> ?/, ''))
      const text = quote.join(' ')
      const kind = /^\*\*(Tip|Note|Warning|Important):?\*\*/i.exec(text)?.[1].toLowerCase() ?? 'note'
      out.push(`<div class="callout ${kind}">${renderInline(text)}</div>`)
      continue
    }
    if (/^\s*([-*]|\d+\.) /.test(line)) {
      flush()
      const ordered = /^\s*\d+\./.test(line)
      const items: string[] = []
      while (i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*]|\d+\.) /, '')
        i++
        // Continuation lines indented under the item.
        while (i < lines.length && /^ {2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.) /.test(lines[i])) item += ` ${lines[i++].trim()}`
        items.push(`<li>${renderInline(item)}</li>`)
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`)
      continue
    }
    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      flush()
      const cells = (l: string) =>
        l
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim())
      const head = cells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]))
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${renderInline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
      )
      continue
    }
    if (!line.trim()) {
      flush()
      i++
      continue
    }
    para.push(line.trim())
    i++
  }
  flush()
  return out.join('\n')
}

/** Rank guides for a search query: title, then summary and topics, then body. */
export function searchGuides(guides: Guide[], query: string): Guide[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return guides
  return guides
    .map((g) => {
      const title = g.title.toLowerCase()
      const meta = `${g.summary} ${g.topics.join(' ')} ${g.headings.map((h) => h.text).join(' ')}`.toLowerCase()
      const body = g.body.toLowerCase()
      let score = 0
      for (const w of words) {
        if (title.includes(w)) score += 10
        if (meta.includes(w)) score += 4
        if (body.includes(w)) score += 1
        else if (!title.includes(w) && !meta.includes(w)) return { g, score: 0 }
      }
      return { g, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.g)
}
