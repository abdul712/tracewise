import { CircleHelp } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getGuide } from '@/guides'
import { cn } from '@/lib/utils'
import { Tip } from './ui'

/** Small "?" button that opens the guide for the current screen. */
export function HelpLink({ guide, className }: { guide: string; className?: string }) {
  const navigate = useNavigate()
  const g = getGuide(guide)
  if (!g) return null
  return (
    <Tip content={`Guide: ${g.title}`}>
      <button
        type="button"
        onClick={() => navigate(`/help/${g.id}`)}
        aria-label={`Open guide: ${g.title}`}
        className={cn('no-drag inline-flex size-6 items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg', className)}
      >
        <CircleHelp className="size-4" />
      </button>
    </Tip>
  )
}
