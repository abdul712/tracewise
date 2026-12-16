import { useEffect, useMemo, useState } from 'react'
import { Eye, Search, Star } from 'lucide-react'
import type { ModelInfo, ModelRef, ProviderConfig } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { Dialog, Input, Spinner } from './ui'

function fmtContext(n?: number) {
  if (!n) return ''
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M` : `${Math.round(n / 1000)}K`
}
function fmtPrice(m: ModelInfo) {
  if (m.inputPrice === undefined || m.outputPrice === undefined) return ''
  if (m.inputPrice === 0 && m.outputPrice === 0) return 'Free'
  return `$${+m.inputPrice.toFixed(2)} / $${+m.outputPrice.toFixed(2)}`
}

/** Live model list per provider with search, favourites, context size and price. */
export function ModelPicker({ open, onOpenChange, value, onPick, title }: { open: boolean; onOpenChange(v: boolean): void; value: ModelRef | null; onPick(ref: ModelRef): void; title: string }) {
  const { settings, update } = useStore()
  const providers = settings?.ai.providers.filter((p) => p.enabled) ?? []
  const [providerId, setProviderId] = useState<string>(value?.providerId ?? providers[0]?.id ?? '')
  const [models, setModels] = useState<Record<string, ModelInfo[]>>({})
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [custom, setCustom] = useState('')

  useEffect(() => {
    if (open && !providerId && providers[0]) setProviderId(providers[0].id)
  }, [open, providers, providerId])

  useEffect(() => {
    if (!open || !providerId || models[providerId]) return
    setError(null)
    api.ai
      .listModels(providerId)
      .then((list) => setModels((m) => ({ ...m, [providerId]: list })))
      .catch((err) => setError(errorMessage(err)))
  }, [open, providerId, models])

  const provider = providers.find((p) => p.id === providerId)
  const list = useMemo(() => {
    const q = query.toLowerCase()
    const all = (models[providerId] ?? []).filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
    const fav = new Set(provider?.favorites ?? [])
    return [...all.filter((m) => fav.has(m.id)), ...all.filter((m) => !fav.has(m.id))]
  }, [models, providerId, query, provider])

  const toggleFav = (p: ProviderConfig, id: string) => {
    const favorites = p.favorites.includes(id) ? p.favorites.filter((f) => f !== id) : [...p.favorites, id]
    void update({ ai: { providers: settings!.ai.providers.map((x) => (x.id === p.id ? { ...x, favorites } : x)) } })
  }

  const pick = (model: string) => {
    onPick({ providerId, model })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} className="w-[min(760px,calc(100vw-48px))]">
      {providers.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted">Add a provider first.</p>
      ) : (
        <div className="grid h-[440px] grid-cols-[180px_1fr] gap-4">
          <div className="flex flex-col gap-0.5" role="tablist" aria-label="Providers">
            {providers.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={p.id === providerId}
                onClick={() => setProviderId(p.id)}
                className={cn('h-8 truncate rounded-md px-2.5 text-left text-[13px]', p.id === providerId ? 'bg-active font-medium' : 'text-muted hover:bg-hover')}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-col">
            <div className="relative mb-2">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
              <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search models" className="pl-8" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-line">
              {error ? (
                <p className="p-4 text-[12.5px] text-fail">{error}</p>
              ) : !models[providerId] ? (
                <div className="grid h-full place-items-center">
                  <Spinner />
                </div>
              ) : list.length === 0 ? (
                <p className="p-4 text-[12.5px] text-muted">No models match.</p>
              ) : (
                list.map((m) => {
                  const active = value?.providerId === providerId && value.model === m.id
                  const fav = provider?.favorites.includes(m.id)
                  return (
                    <div key={m.id} className={cn('flex items-center gap-2 border-b border-line px-3 py-2 last:border-0', active ? 'bg-accent-soft' : 'hover:bg-hover')}>
                      <button onClick={() => provider && toggleFav(provider, m.id)} aria-label={fav ? 'Remove favourite' : 'Add favourite'} aria-pressed={fav}>
                        <Star className={cn('size-3.5', fav ? 'fill-warn text-warn' : 'text-subtle')} />
                      </button>
                      <button className="min-w-0 flex-1 text-left" onClick={() => pick(m.id)}>
                        <div className="truncate text-[13px] font-medium">{m.name}</div>
                        <div className="truncate font-mono text-[11px] text-subtle">{m.id}</div>
                      </button>
                      {m.vision && <Eye className="size-3.5 text-subtle" aria-label="Vision" />}
                      <span className="w-12 text-right text-[11.5px] text-muted tabular-nums">{fmtContext(m.contextWindow)}</span>
                      <span className="w-28 text-right text-[11.5px] text-muted tabular-nums">{fmtPrice(m)}</span>
                    </div>
                  )
                })
              )}
            </div>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (custom.trim()) pick(custom.trim())
              }}
            >
              <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Or type a model id" className="font-mono text-[12px]" />
            </form>
            <p className="mt-1.5 text-[11px] text-subtle">Prices are USD per million input / output tokens.</p>
          </div>
        </div>
      )}
    </Dialog>
  )
}
