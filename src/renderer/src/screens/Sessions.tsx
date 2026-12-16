import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { FolderClock, Plus, Search, Sparkles, X } from 'lucide-react'
import type { Session } from '@shared/types'
import { PageHeader } from '@/components/PageHeader'
import { Button, Card, EmptyState, Input, Spinner } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { SessionRow } from './Home'

type Filter = 'all' | 'failed' | 'passed'

export function SessionsScreen({ onNewSession }: { onNewSession(): void }) {
  const navigate = useNavigate()
  const { recorder } = useStore()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const location = useLocation()
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<{ answer: string; sessionIds: string[]; usedAi: boolean } | null>(null)

  async function ask() {
    if (!question.trim()) return
    setAsking(true)
    try {
      setAnswer(await api.sessions.search(question.trim()))
    } catch (err) {
      toast.error('Search failed', { description: errorMessage(err) })
    } finally {
      setAsking(false)
    }
  }

  useEffect(() => {
    void api.sessions.list().then(setSessions)
  }, [recorder.status])

  const shown = useMemo(() => {
    const q = query.toLowerCase()
    const pool = answer ? (sessions ?? []).filter((s) => answer.sessionIds.includes(s.id)) : (sessions ?? [])
    return pool.filter(
      (s) =>
        (!q || `${s.title} ${s.startUrl} ${s.environment ?? ''} ${s.build ?? ''}`.toLowerCase().includes(q)) &&
        (filter === 'all' || (filter === 'failed' ? (s.failureCount ?? 0) > 0 : (s.failureCount ?? 0) === 0)),
    )
  }, [sessions, query, filter, answer])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        help="session-workspace"
        title={t('nav.sessions')}
        subtitle={sessions ? `${sessions.length} recorded` : undefined}
        actions={
          <Button variant="primary" size="sm" onClick={onNewSession}>
            <Plus /> {t('nav.newSession')}
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-6">
          <form
            className="mb-3 flex items-center gap-2 rounded-lg border border-line bg-panel p-1.5 pl-3 shadow-sm focus-within:border-accent"
            onSubmit={(e) => {
              e.preventDefault()
              void ask()
            }}
          >
            <Sparkles className="size-4 text-accent" />
            <input
              autoFocus={new URLSearchParams(location.search).get('ask') === '1'}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask across sessions, e.g. “which sessions hit a 500 on checkout last week?”"
              className="h-8 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle"
              aria-label="Ask across sessions"
            />
            <Button type="submit" size="sm" loading={asking} disabled={!question.trim()}>
              Ask
            </Button>
          </form>
          {asking && !answer && (
            <div className="mb-4 flex items-center gap-2 text-[12.5px] text-muted">
              <Spinner /> Reading your sessions…
            </div>
          )}
          {answer && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-[13px]">
              <div className="flex-1 leading-relaxed selectable">{answer.answer}</div>
              <button
                aria-label="Clear answer"
                className="text-muted hover:text-fg"
                onClick={() => {
                  setAnswer(null)
                  setQuestion('')
                }}
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <div className="mb-4 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, URL, environment or build" className="pl-8" aria-label="Search sessions" />
            </div>
            <div className="flex rounded-md border border-line bg-panel p-0.5" role="radiogroup" aria-label="Filter sessions">
              {(['all', 'failed', 'passed'] as Filter[]).map((f) => (
                <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cn('h-7 rounded-sm px-3 text-[12.5px] capitalize', filter === f ? 'bg-active font-medium' : 'text-muted hover:text-fg')}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          <Card className="divide-y divide-line overflow-hidden">
            {sessions && shown.length === 0 ? (
              <EmptyState icon={<FolderClock />} title={sessions.length ? 'No matching sessions' : 'No sessions yet'} body={sessions.length ? 'Try a different search or filter.' : 'Record your first session to see it here.'} />
            ) : (
              shown.map((s) => <SessionRow key={s.id} s={s} onClick={() => navigate(`/session/${s.id}`)} />)
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
