import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, Compass, Search, X } from 'lucide-react'
import { renderMarkdown, searchGuides, type Guide } from '@shared/guides'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, Input, Kbd } from '@/components/ui'
import { GUIDES, getGuide, guidesByCategory } from '@/guides'
import { api } from '@/lib/api'
import { tour } from '@/lib/tour'
import { cn, isMac } from '@/lib/utils'

export function HelpScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const guide = getGuide(id)
  const results = useMemo(() => searchGuides(GUIDES, query), [query])
  const articleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    articleRef.current?.scrollTo({ top: 0 })
  }, [id])

  const startTour = () => {
    navigate('/')
    setTimeout(() => tour.start(), 250)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Help & guides"
        subtitle={guide ? guide.title : `${GUIDES.length} guides`}
        actions={
          <Button size="sm" onClick={startTour}>
            <Compass /> Take the tour
          </Button>
        }
      />
      <div className="flex min-h-0 flex-1">
        <nav className="flex w-64 shrink-0 flex-col border-r border-line" aria-label="Guides">
          <div className="p-3 pb-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) navigate(`/help/${results[0].id}`)
                  if (e.key === 'Escape') setQuery('')
                }}
                placeholder="Search guides"
                aria-label="Search guides"
                className="h-8 pr-7 pl-8"
              />
              {query && (
                <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-fg">
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {query ? (
              results.length ? (
                <ul className="flex flex-col gap-0.5">
                  {results.map((g) => (
                    <li key={g.id}>
                      <GuideLink guide={g} active={g.id === id} detail />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-2 py-6 text-center text-[12.5px] text-muted">No guide matches “{query}”.</p>
              )
            ) : (
              guidesByCategory().map(({ category, guides }) => (
                <div key={category} className="mb-3">
                  <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">{category}</div>
                  <ul className="flex flex-col gap-0.5">
                    {guides.map((g) => (
                      <li key={g.id}>
                        <GuideLink guide={g} active={g.id === id} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </nav>
        <div ref={articleRef} className="min-h-0 flex-1 overflow-y-auto">
          {guide ? <Article guide={guide} scroller={articleRef} /> : id ? <NotFound id={id} /> : <HelpHome onTour={startTour} />}
        </div>
      </div>
    </div>
  )
}

function GuideLink({ guide, active, detail }: { guide: Guide; active: boolean; detail?: boolean }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate(`/help/${guide.id}`)}
      aria-current={active ? 'page' : undefined}
      className={cn('flex w-full flex-col rounded-md px-2.5 py-1.5 text-left text-[13px]', active ? 'bg-active font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg')}
    >
      {guide.title}
      {detail && <span className="mt-0.5 line-clamp-2 text-[11.5px] font-normal text-subtle">{guide.summary}</span>}
    </button>
  )
}

/** Route internal links (#/…, guide:…) through the router and external links to the browser. */
function useLinkHandler() {
  const navigate = useNavigate()
  return (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('guide:')) navigate(`/help/${href.slice(6)}`)
    else if (href.startsWith('#/')) navigate(href.slice(1))
    else if (/^(https?:|mailto:)/.test(href)) void api.app.openExternal(href)
  }
}

function Article({ guide, scroller }: { guide: Guide; scroller: React.RefObject<HTMLDivElement | null> }) {
  const onClick = useLinkHandler()
  const navigate = useNavigate()
  // The page title comes from front matter; drop the Markdown H1 so it is not shown twice.
  const html = useMemo(() => renderMarkdown(guide.body.replace(/^\s*# .*\n/, '')), [guide])
  const index = GUIDES.findIndex((g) => g.id === guide.id)
  const prev = GUIDES[index - 1]
  const next = GUIDES[index + 1]
  const related = GUIDES.filter((g) => g.category === guide.category && g.id !== guide.id)
  const toc = guide.headings.filter((h) => h.level === 2)

  const jump = (hid: string) => {
    const el = scroller.current?.querySelector(`#${CSS.escape(hid)}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto flex max-w-5xl gap-10 px-10 py-8">
      <article className="min-w-0 flex-1" aria-labelledby="guide-title">
        <div className="text-[11.5px] font-semibold tracking-wide text-accent uppercase">{guide.category}</div>
        <h1 id="guide-title" className="mt-1 text-[22px] font-semibold tracking-tight">
          {guide.title}
        </h1>
        {guide.summary && <p className="mt-1.5 text-[14px] text-muted">{guide.summary}</p>}
        <div className="guide mt-6" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
        <div className="mt-10 grid grid-cols-2 gap-3 border-t border-line pt-5">
          {prev ? (
            <button onClick={() => navigate(`/help/${prev.id}`)} className="rounded-lg border border-line p-3 text-left hover:bg-hover">
              <div className="flex items-center gap-1 text-[11.5px] text-subtle">
                <ArrowLeft className="size-3" /> Previous
              </div>
              <div className="mt-0.5 text-[13px] font-medium">{prev.title}</div>
            </button>
          ) : (
            <span />
          )}
          {next && (
            <button onClick={() => navigate(`/help/${next.id}`)} className="rounded-lg border border-line p-3 text-right hover:bg-hover">
              <div className="flex items-center justify-end gap-1 text-[11.5px] text-subtle">
                Next <ArrowRight className="size-3" />
              </div>
              <div className="mt-0.5 text-[13px] font-medium">{next.title}</div>
            </button>
          )}
        </div>
      </article>
      <aside className="hidden w-52 shrink-0 xl:block" aria-label="On this page">
        <div className="sticky top-0 flex flex-col gap-6">
          {toc.length > 1 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold tracking-wide text-subtle uppercase">On this page</div>
              <ul className="flex flex-col gap-1 border-l border-line">
                {toc.map((h) => (
                  <li key={h.id}>
                    <button onClick={() => jump(h.id)} className="-ml-px border-l border-transparent pl-3 text-left text-[12.5px] text-muted hover:border-fg hover:text-fg">
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {related.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold tracking-wide text-subtle uppercase">Related</div>
              <ul className="flex flex-col gap-1">
                {related.map((g) => (
                  <li key={g.id}>
                    <button onClick={() => navigate(`/help/${g.id}`)} className="text-left text-[12.5px] text-accent hover:underline">
                      {g.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

function HelpHome({ onTour }: { onTour(): void }) {
  const navigate = useNavigate()
  return (
    <div className="mx-auto max-w-4xl px-10 py-8">
      <h1 className="text-[22px] font-semibold tracking-tight">How can we help?</h1>
      <p className="mt-1.5 text-[14px] text-muted">
        Short, step-by-step guides for every part of Tracewise. Press <Kbd keys={['F1']} className="align-middle" /> on any screen to come back here, or click the{' '}
        <span className="font-medium text-fg">?</span> next to a screen title for its guide.
      </p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Card className="flex flex-col gap-2 p-4">
          <BookOpen className="size-5 text-accent" />
          <div className="text-[14px] font-semibold">New to Tracewise?</div>
          <p className="text-[12.5px] text-muted">Record your first session and see everything you get from it in about two minutes.</p>
          <div className="mt-auto pt-1">
            <Button variant="primary" size="sm" onClick={() => navigate('/help/quick-start')}>
              Read the quick start
            </Button>
          </div>
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <Compass className="size-5 text-accent" />
          <div className="text-[14px] font-semibold">Take the tour</div>
          <p className="text-[12.5px] text-muted">A one-minute walk through the main window. Use the arrow keys to move between steps.</p>
          <div className="mt-auto pt-1">
            <Button size="sm" onClick={onTour}>
              Start the tour
            </Button>
          </div>
        </Card>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 lg:grid-cols-3">
        {guidesByCategory().map(({ category, guides }) => (
          <section key={category}>
            <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-subtle uppercase">{category}</h2>
            <ul className="flex flex-col gap-1.5">
              {guides.map((g) => (
                <li key={g.id}>
                  <button onClick={() => navigate(`/help/${g.id}`)} className="text-left text-[13px] text-fg hover:text-accent hover:underline">
                    {g.title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-10 text-[12px] text-subtle">
        Shortcuts: <Kbd keys={[isMac ? '⌘' : 'Ctrl', 'K']} className="align-middle" /> searches guides from anywhere. Can’t find an answer? Send feedback from Settings → Updates & about.
      </p>
    </div>
  )
}

function NotFound({ id }: { id: string }) {
  const navigate = useNavigate()
  return (
    <div className="mx-auto max-w-xl px-10 py-16 text-center">
      <h1 className="text-[16px] font-semibold">Guide not found</h1>
      <p className="mt-1.5 text-[13px] text-muted">There is no guide called “{id}”.</p>
      <Button className="mt-4" size="sm" onClick={() => navigate('/help')}>
        All guides
      </Button>
    </div>
  )
}
