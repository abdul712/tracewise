import { useMemo, useRef, useState } from 'react'
import { Download, Film } from 'lucide-react'
import { toast } from 'sonner'
import type { SessionBundle } from '@shared/api'
import { api } from '@/lib/api'
import { cn, errorMessage, formatDuration } from '@/lib/utils'
import { Gate } from '../Gate'
import { STATUS_COLOR } from '../StepVisuals'
import { Badge, Button, EmptyState } from '../ui'

/** Session video and instant-replay clips, with step and failure markers on a shared timeline. */
export function VideoPanel({ bundle }: { bundle: SessionBundle }) {
  const { session, steps, events, media } = bundle
  const clips = media.filter((m) => m.kind === 'clip').sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
  const full = media.find((m) => m.id === session.videoMediaId)
  const sources = [...(full ? [full] : []), ...clips]
  const [current, setCurrent] = useState(sources[0]?.id ?? null)
  const [time, setTime] = useState(0)
  const video = useRef<HTMLVideoElement>(null)
  const item = sources.find((s) => s.id === current)
  const start = item?.startedAt ?? session.startedAt
  const duration = item?.durationMs ?? 0

  const markers = useMemo(() => {
    if (!item || !duration) return []
    const inRange = (t: number) => t >= start && t <= start + duration
    return [
      ...steps.filter((s) => inRange(s.timestamp)).map((s) => ({ id: s.id, at: s.timestamp - start, label: `${s.index + 1}. ${s.description}`, color: STATUS_COLOR[s.status], kind: 'step' as const })),
      ...events.filter((e) => e.isFailure && inRange(e.timestamp)).map((e) => ({ id: e.id, at: e.timestamp - start, label: e.text.split('\n')[0], color: 'bg-fail', kind: 'event' as const })),
    ]
  }, [item, duration, start, steps, events])

  if (!sources.length) {
    return (
      <Gate feature="video" title="Video and instant replay are in Pro" body="Pro records the session as video and saves the minutes before every failure as a clip, so nobody needs to reproduce the bug.">
        <EmptyState
          icon={<Film />}
          title="No video for this session"
          body="Turn on video in Settings → Capture to record whole sessions. Instant-replay clips are saved automatically when a step fails."
        />
      </Gate>
    )
  }

  const seek = (ms: number) => {
    if (video.current) video.current.currentTime = ms / 1000
  }
  const active = [...markers].reverse().find((m) => m.kind === 'step' && m.at <= time * 1000)

  return (
    <div className="grid h-full min-h-0 grid-cols-[1fr_300px]">
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto bg-bg p-5">
        {item && (
          <video
            ref={video}
            key={item.id}
            src={api.media.url(item.id)}
            controls
            className="w-full rounded-lg border border-line bg-black shadow-md"
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          />
        )}
        {duration > 0 && (
          <div className="relative h-8 rounded-md border border-line bg-panel" role="group" aria-label="Timeline">
            <div className="absolute inset-y-0 left-0 rounded-l-md bg-accent-soft" style={{ width: `${Math.min(100, ((time * 1000) / duration) * 100)}%` }} />
            {markers.map((m) => (
              <button
                key={m.id}
                title={m.label}
                aria-label={m.label}
                onClick={() => seek(m.at)}
                className={cn('absolute top-1 bottom-1 w-1 -translate-x-1/2 rounded-full hover:scale-x-150', m.color, m.kind === 'event' && 'top-4')}
                style={{ left: `${(m.at / duration) * 100}%` }}
              />
            ))}
          </div>
        )}
        {active && <div className="truncate text-[12.5px] text-muted">Now: {active.label}</div>}
      </div>
      <div className="min-h-0 overflow-y-auto border-l border-line p-3">
        <div className="mb-2 px-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">Recordings</div>
        {sources.map((s) => (
          <div key={s.id} className={cn('mb-1 flex items-center gap-2 rounded-md px-2 py-2', current === s.id ? 'bg-active' : 'hover:bg-hover')}>
            <button className="min-w-0 flex-1 text-left" onClick={() => setCurrent(s.id)}>
              <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
                {s.label ?? (s.kind === 'video' ? 'Session video' : 'Clip')}
                {s.kind === 'clip' && <Badge tone="fail">Replay</Badge>}
              </div>
              <div className="text-[11.5px] text-muted">
                {s.startedAt ? new Date(s.startedAt).toLocaleTimeString() : ''} · {formatDuration(s.durationMs ?? 0)}
              </div>
            </button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Save video"
              onClick={() => void api.media.save(s.id).then((p) => p && toast.success('Saved', { description: p }), (e) => toast.error(errorMessage(e)))}
            >
              <Download />
            </Button>
          </div>
        ))}
        <div className="mt-4 px-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">Steps in view</div>
        {markers
          .filter((m) => m.kind === 'step')
          .map((m) => (
            <button key={m.id} onClick={() => seek(m.at)} className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-hover', active?.id === m.id && 'bg-accent-soft')}>
              <span className="w-10 shrink-0 font-mono text-[11px] text-subtle">{formatDuration(m.at)}</span>
              <span className="line-clamp-2">{m.label}</span>
            </button>
          ))}
      </div>
    </div>
  )
}
