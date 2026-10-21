import { useEffect, useLayoutEffect, useState } from 'react'
import { motion } from 'motion/react'
import { X } from 'lucide-react'
import { useStore } from '@/lib/store'
import { TOUR_STEPS, tour, useTourStep } from '@/lib/tour'
import { isMac } from '@/lib/utils'
import { Button } from './ui'

const CARD_W = 300

/** Spotlight tour over the main window. Started from Home, Help or the command palette. */
export function Tour() {
  const step = useTourStep()
  const { update } = useStore()
  const [rect, setRect] = useState<DOMRect | null>(null)
  const current = step === null ? null : TOUR_STEPS[step]

  useLayoutEffect(() => {
    if (!current) return
    const measure = () => setRect(document.querySelector(`[data-tour="${current.target}"]`)?.getBoundingClientRect() ?? null)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [current])

  const finish = () => {
    tour.end()
    void update({ tourSeen: true })
  }

  useEffect(() => {
    if (step === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        if (step === TOUR_STEPS.length - 1) finish()
        else tour.go(step + 1)
      } else if (e.key === 'ArrowLeft' && step > 0) tour.go(step - 1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!current || step === null) return null
  const last = step === TOUR_STEPS.length - 1
  const pad = 6
  const top = rect ? Math.min(Math.max(12, rect.top + rect.height / 2 - 70), window.innerHeight - 200) : window.innerHeight / 2 - 90
  const left = rect ? Math.min(rect.right + 18, window.innerWidth - CARD_W - 12) : window.innerWidth / 2 - CARD_W / 2
  const body = isMac ? current.body : current.body.replace(/ \(⌘K on a Mac\)/, '')

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      {rect ? (
        <motion.div
          className="pointer-events-none absolute rounded-lg ring-2 ring-accent"
          style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }}
          initial={false}
          animate={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
          transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/55" />
      )}
      <motion.div
        key={step}
        initial={{ opacity: 0, x: -6 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.18 }}
        className="absolute rounded-lg border border-line bg-elev p-4 shadow-lg"
        style={{ top, left, width: CARD_W }}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 id="tour-title" className="text-[14px] font-semibold">
            {current.title}
          </h2>
          <button onClick={finish} aria-label="End tour" className="-mt-1 -mr-1 rounded p-1 text-muted hover:bg-hover hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        <p id="tour-body" aria-live="polite" className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
          {body}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <span className="text-[11.5px] text-subtle tabular-nums">
            {step + 1} of {TOUR_STEPS.length}
          </span>
          <div className="flex-1" />
          {step > 0 && (
            <Button variant="ghost" size="sm" onClick={() => tour.go(step - 1)}>
              Back
            </Button>
          )}
          <Button variant="primary" size="sm" autoFocus onClick={() => (last ? finish() : tour.go(step + 1))}>
            {last ? 'Done' : 'Next'}
          </Button>
        </div>
      </motion.div>
    </div>
  )
}
