import type { ReactNode } from 'react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Lock, Sparkles } from 'lucide-react'
import { EDITION_LABEL, FEATURES, PRICING_URL, type Feature } from '@shared/editions'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { Badge, Button } from './ui'

/** Edition badge shown next to paid features. */
export function EditionBadge({ feature, className }: { feature: Feature; className?: string }) {
  const unlocked = useFeature(feature)
  if (unlocked) return null
  return (
    <Badge tone="accent" className={className}>
      <Lock className="size-3" /> {EDITION_LABEL[FEATURES[feature]]}
    </Badge>
  )
}

/** Renders children when the feature is unlocked, otherwise a short upgrade card with a free trial. */
export function Gate({ feature, children, title, body, inline }: { feature: Feature; children: ReactNode; title?: string; body?: string; inline?: boolean }) {
  const unlocked = useFeature(feature)
  const { license, setLicense } = useStore()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  if (unlocked) return <>{children}</>
  const edition = EDITION_LABEL[FEATURES[feature]]
  const community = license?.build === 'community'
  const canTrial = FEATURES[feature] === 'pro' && license?.status === 'none'
  return (
    <div className={cn('rounded-lg border border-dashed border-line-strong bg-elev p-5', inline ? 'text-left' : 'mx-auto my-10 max-w-md text-center')}>
      <div className={cn('mb-2 flex items-center gap-2 text-[13.5px] font-semibold', !inline && 'justify-center')}>
        <Sparkles className="size-4 text-accent" />
        {title ?? `Available in Tracewise ${edition}`}
      </div>
      <p className="text-[12.5px] leading-relaxed text-muted">{body ?? `Upgrade to ${edition} to unlock this.`}</p>
      {community && <p className="mt-1.5 text-[12px] text-subtle">This is the free Community build. Paid features come with the Tracewise Pro app.</p>}
      <div className={cn('mt-4 flex gap-2', !inline && 'justify-center')}>
        {community && (
          <Button size="sm" variant="primary" onClick={() => void api.app.openExternal(PRICING_URL)}>
            See plans
          </Button>
        )}
        {canTrial && !community && (
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                setLicense(await api.license.startTrial())
                toast.success('Your 14-day Pro trial has started')
              } catch (err) {
                toast.error(errorMessage(err))
              } finally {
                setBusy(false)
              }
            }}
          >
            Start 14-day Pro trial
          </Button>
        )}
        {!community && (
          <Button size="sm" onClick={() => navigate('/settings/license')}>
            Add a license key
          </Button>
        )}
      </div>
    </div>
  )
}
