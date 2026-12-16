import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const KW = /\b(await|async|const|let|import|from|require|return|if|else|new|function|true|false|null|undefined|process)\b/g

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Minimal TypeScript highlighter: comments, strings, keywords and Playwright calls. */
export function highlight(line: string): string {
  const comment = line.indexOf('//')
  const inString = comment >= 0 && (line.slice(0, comment).split("'").length - 1) % 2 === 1
  const code = comment >= 0 && !inString ? line.slice(0, comment) : line
  const rest = comment >= 0 && !inString ? line.slice(comment) : ''
  const parts = code.split(/('(?:\\.|[^'\\])*')/g)
  const html = parts
    .map((p, i) =>
      i % 2 === 1
        ? `<span class="tok-str">${escape(p)}</span>`
        : escape(p)
            .replace(KW, '<span class="tok-kw">$1</span>')
            .replace(/\.(getBy\w+|locator|goto|click|dblclick|fill|press|check|uncheck|selectOption|toBeVisible|toHaveURL|toContainText|toHaveValue|setInputFiles)\b/g, '.<span class="tok-fn">$1</span>'),
    )
    .join('')
  return html + (rest ? `<span class="tok-com">${escape(rest)}</span>` : '')
}

export function CodeView({ code, activeLine, className }: { code: string; activeLine?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!activeLine) return
    ref.current?.querySelector(`[data-line="${activeLine}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeLine])
  return (
    <div ref={ref} className={cn('code-view selectable overflow-auto py-3', className)} role="region" aria-label="Generated script">
      {code.split('\n').map((line, i) => (
        <div key={i} data-line={i + 1} className={cn('flex pr-4 transition-colors', activeLine === i + 1 && 'bg-accent-soft')}>
          <span className="w-12 shrink-0 pr-4 text-right text-subtle select-none">{i + 1}</span>
          <span className="whitespace-pre" dangerouslySetInnerHTML={{ __html: highlight(line) || ' ' }} />
        </div>
      ))}
    </div>
  )
}
