import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { HelpLink } from './HelpLink'

/** Top bar of every screen. Doubles as the window drag region (custom title bar). */
export function PageHeader({
  title,
  subtitle,
  actions,
  children,
  className,
  help,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  /** Guide id for the "?" button next to the title. */
  help?: string
}) {
  return (
    <header className={cn('drag flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line px-6 [[data-platform=win32]_&]:pr-[150px]', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <h1 className="truncate text-[15px] font-semibold tracking-tight">{title}</h1>
          {help && <HelpLink guide={help} />}
        </div>
        {subtitle ? <div className="truncate text-[12px] text-muted">{subtitle}</div> : null}
      </div>
      {children}
      {actions ? <div className="no-drag flex items-center gap-2">{actions}</div> : null}
    </header>
  )
}
