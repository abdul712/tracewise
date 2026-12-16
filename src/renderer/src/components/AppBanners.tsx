import { useEffect, useState } from 'react'
import { AlertTriangle, Sparkles } from 'lucide-react'
import type { UpdateStatus } from '@shared/api'
import { api } from '@/lib/api'
import { Button, Dialog } from './ui'

/** Forced-update banners, plus release notes after an update. */
export function AppBanners() {
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [notes, setNotes] = useState<{ version: string; notes: string } | null>(null)

  useEffect(() => {
    void api.updates.status().then(setUpdate)
    void api.app.releaseNotes().then(setNotes)
    return api.on('updates:status', (s) => setUpdate(s as UpdateStatus))
  }, [])

  const banner = (tone: 'warn' | 'fail' | 'accent', text: string, action?: { label: string; run(): void }) => (
    <div className={`drag flex items-center gap-2 border-b border-line px-6 py-2 text-[12.5px] ${tone === 'fail' ? 'bg-fail/10 text-fail' : tone === 'warn' ? 'bg-warn/10 text-warn' : 'bg-accent-soft text-accent'}`}>
      {tone === 'accent' ? <Sparkles className="size-4" /> : <AlertTriangle className="size-4" />}
      <span className="flex-1">{text}</span>
      {action && (
        <Button size="sm" className="no-drag" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )

  return (
    <>
      {update?.required && banner('fail', update.message ?? 'This version is no longer supported. Update to continue.', { label: update.state === 'ready' ? 'Restart to update' : 'Check for updates', run: () => void (update.state === 'ready' ? api.updates.install() : api.updates.check().then(setUpdate)) })}
      <Dialog open={Boolean(notes)} onOpenChange={() => setNotes(null)} title={`What's new in ${notes?.version}`} footer={<Button variant="primary" onClick={() => setNotes(null)}>Got it</Button>}>
        <div className="text-[13px] leading-relaxed whitespace-pre-wrap text-muted selectable">{notes?.notes}</div>
      </Dialog>
    </>
  )
}
