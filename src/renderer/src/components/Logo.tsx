import { cn } from '@/lib/utils'

/** Tracewise mark: a trace line passing through three captured points. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-7', className)} aria-hidden="true">
      <defs>
        <linearGradient id="tw-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--accent) 55%, #22d3ee)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#tw-g)" />
      <path d="M7 21.5c3.2 0 4.1-9 7.6-9s3.6 7 7 7c1.8 0 2.7-1.6 3.4-3.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="7" cy="21.5" r="1.9" fill="white" />
      <circle cx="14.6" cy="12.5" r="1.9" fill="white" />
      <circle cx="25" cy="16" r="1.9" fill="white" />
    </svg>
  )
}
