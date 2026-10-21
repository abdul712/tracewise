import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Globe,
  Keyboard,
  ListChecks,
  Mic,
  Type,
  MessageSquare,
  MousePointerClick,
  SquareCheck,
  TextCursorInput,
  Upload,
  XCircle,
} from 'lucide-react'
import type { Step, StepAction, StepStatus } from '@shared/types'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

export const ACTION_ICON: Record<StepAction, typeof Globe> = {
  navigate: Globe,
  click: MousePointerClick,
  dblclick: MousePointerClick,
  fill: TextCursorInput,
  select: ListChecks,
  check: SquareCheck,
  uncheck: SquareCheck,
  press: Keyboard,
  upload: Upload,
  assert: CheckCircle2,
  note: MessageSquare,
  screenshot: Camera,
  fail: XCircle,
  type: Type,
  voice: Mic,
}

export const STATUS_COLOR: Record<StepStatus, string> = {
  passed: 'bg-pass',
  failed: 'bg-fail',
  warning: 'bg-warn',
  info: 'bg-subtle',
}

export const STATUS_TEXT: Record<StepStatus, string> = {
  passed: 'text-pass',
  failed: 'text-fail',
  warning: 'text-warn',
  info: 'text-subtle',
}

export function StatusIcon({ status, className }: { status: StepStatus; className?: string }) {
  if (status === 'failed') return <XCircle className={cn('size-4 text-fail', className)} />
  if (status === 'warning') return <AlertTriangle className={cn('size-4 text-warn', className)} />
  if (status === 'info') return <MessageSquare className={cn('size-4 text-subtle', className)} />
  return <CheckCircle2 className={cn('size-4 text-pass', className)} />
}

/** Screenshot with the interacted element highlighted from its recorded bounding box. */
export function Screenshot({ step, mediaId, className, highlight = true }: { step?: Step; mediaId?: string; className?: string; highlight?: boolean }) {
  const id = mediaId ?? step?.screenshotId
  if (!id) return <div className={cn('grid aspect-video place-items-center rounded-md bg-hover text-[12px] text-subtle', className)}>No screenshot</div>
  const box = highlight && step?.bbox && step.viewport && step.bbox.width > 0 ? step : null
  return (
    <div className={cn('relative overflow-hidden', className)}>
      <img src={api.media.url(id)} alt={step ? `Screenshot after: ${step.description}` : 'Screenshot'} className="block h-auto w-full" draggable={false} />
      {box && (
        <div
          className="pointer-events-none absolute rounded-[3px] border-2 border-accent shadow-[0_0_0_4px_var(--accent-soft)]"
          style={{
            left: `${(box.bbox!.x / box.viewport!.width) * 100}%`,
            top: `${(box.bbox!.y / box.viewport!.height) * 100}%`,
            width: `${(box.bbox!.width / box.viewport!.width) * 100}%`,
            height: `${(box.bbox!.height / box.viewport!.height) * 100}%`,
          }}
        />
      )}
    </div>
  )
}
