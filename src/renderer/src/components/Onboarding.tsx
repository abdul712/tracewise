import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { ArrowRight, Bot, Bug, Code2, FileCheck2, Globe, KeyRound, ShieldCheck } from 'lucide-react'
import type { ProviderKind } from '@shared/types'
import { PROVIDER_PRESETS } from '@shared/defaults'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { Button, Field, Input, Select } from './ui'
import { Logo } from './Logo'

const OUTPUTS = [
  { icon: FileCheck2, label: 'Manual test cases' },
  { icon: Globe, label: 'Execution report' },
  { icon: Bug, label: 'Jira defects with evidence' },
  { icon: Code2, label: 'Playwright script' },
]

/** First-run flow: welcome → optional AI key → first session. Designed to finish in under two minutes. */
export function Onboarding({ onStart }: { onStart(url?: string): void }) {
  const { update, reload } = useStore()
  const [step, setStep] = useState(0)
  const [kind, setKind] = useState<ProviderKind>('anthropic')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function finish(url?: string) {
    await update({ onboarded: true })
    onStart(url)
  }

  async function saveKey() {
    setBusy(true)
    setError('')
    try {
      const provider = await api.ai.addProvider({ kind, label: PROVIDER_PRESETS[kind].label, enabled: true }, key)
      const test = await api.ai.testProvider(provider.id)
      if (!test.ok) {
        await api.ai.removeProvider(provider.id)
        throw new Error(test.message)
      }
      const models = await api.ai.listModels(provider.id)
      const preferred =
        kind === 'anthropic'
          ? ['claude-opus-5-5', 'claude-sonnet-5-5'].find((m) => models.some((x) => x.id === m)) ?? models[0]?.id
          : kind === 'openrouter'
            ? (models.find((m) => m.id === 'anthropic/claude-opus-5.5') ?? models.find((m) => m.id.startsWith('anthropic/')) ?? models[0])?.id
            : models[0]?.id
      if (preferred) {
        const ref = { providerId: provider.id, model: preferred }
        await update({
          ai: {
            routes: {
              steps: { primary: ref },
              defect: { primary: ref },
              testCases: { primary: ref },
              script: { primary: ref },
              vision: { primary: ref },
              summary: { primary: ref },
            },
          },
        })
      }
      await reload()
      setStep(2)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 backdrop-blur-xl">
      <div className="drag absolute inset-x-0 top-0 h-12" />
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
        className="w-[min(560px,calc(100vw-48px))] overflow-hidden rounded-[18px] border border-line bg-panel shadow-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onb-title"
      >
        <div className="flex gap-1.5 px-8 pt-6" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', i <= step ? 'bg-accent' : 'bg-line')} />
          ))}
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }} className="px-8 pt-6 pb-8">
            {step === 0 && (
              <>
                <Logo className="size-11" />
                <h1 id="onb-title" className="mt-5 text-[22px] font-semibold tracking-tight">
                  One session. Every QA artifact.
                </h1>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  Test the way you already do. Tracewise watches a real Chrome or Edge window, with no extension and no changes to your app, and turns what you do into:
                </p>
                <div className="mt-5 grid grid-cols-2 gap-2">
                  {OUTPUTS.map(({ icon: Icon, label }) => (
                    <div key={label} className="flex items-center gap-2.5 rounded-md border border-line bg-elev px-3 py-2.5 text-[13px]">
                      <Icon className="size-4 text-accent" />
                      {label}
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex items-center gap-2 text-[12px] text-muted">
                  <ShieldCheck className="size-4 text-pass" /> Sessions stay on this computer, encrypted. Secrets are masked before anything is shared.
                </div>
                <div className="mt-7 flex justify-end">
                  <Button variant="primary" size="lg" onClick={() => setStep(1)} autoFocus>
                    Get started <ArrowRight />
                  </Button>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                <div className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
                  <Bot className="size-5" />
                </div>
                <h1 id="onb-title" className="mt-5 text-[20px] font-semibold tracking-tight">
                  Connect an AI model <span className="text-[13px] font-normal text-subtle">(optional)</span>
                </h1>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  AI writes defect reports, test cases and cleaner scripts. Use your own key with any provider, or a local model. Everything works without AI too.
                </p>
                <div className="mt-5 flex flex-col gap-3">
                  <Field label="Provider" htmlFor="onb-provider">
                    <Select id="onb-provider" value={kind} onChange={(e) => setKind(e.target.value as ProviderKind)}>
                      {(['anthropic', 'openai', 'openrouter', 'gemini', 'ollama'] as ProviderKind[]).map((k) => (
                        <option key={k} value={k}>
                          {PROVIDER_PRESETS[k].label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {PROVIDER_PRESETS[kind].needsKey && (
                    <Field
                      label="API key"
                      htmlFor="onb-key"
                      hint={
                        <span className="flex items-center gap-1">
                          <KeyRound className="size-3" /> Stored in your system keychain. Never logged or exported.{' '}
                          <button className="text-accent hover:underline" onClick={() => void api.app.openExternal(PROVIDER_PRESETS[kind].docs)}>
                            Get a key
                          </button>
                        </span>
                      }
                    >
                      <Input id="onb-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" autoComplete="off" />
                    </Field>
                  )}
                  {error && <p className="rounded-md bg-fail/10 px-3 py-2 text-[12.5px] text-fail">{error}</p>}
                </div>
                <div className="mt-7 flex justify-between">
                  <Button variant="ghost" onClick={() => setStep(2)}>
                    Skip for now
                  </Button>
                  <Button variant="primary" size="lg" onClick={() => void saveKey()} loading={busy} disabled={PROVIDER_PRESETS[kind].needsKey && !key.trim()}>
                    Connect <ArrowRight />
                  </Button>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <div className="grid size-11 place-items-center rounded-xl bg-pass/12 text-pass">
                  <Globe className="size-5" />
                </div>
                <h1 id="onb-title" className="mt-5 text-[20px] font-semibold tracking-tight">
                  Record your first session
                </h1>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                  A browser window opens with a small recorder bar on top. Click around as you normally would. Use the bar, or these shortcuts, to add notes, assertions and failures.
                </p>
                <ul className="mt-4 space-y-1.5 text-[13px] text-muted">
                  <li>• <b className="text-fg">Assert</b>: click any element to verify it's visible or shows the right text</li>
                  <li>• <b className="text-fg">Mark fail</b>: flag a bug the moment you see it</li>
                  <li>• <b className="text-fg">Stop</b>: review steps, draft defects and export the script</li>
                </ul>
                <div className="mt-7 flex justify-between">
                  <Button variant="ghost" onClick={() => void finish()}>
                    I'll explore first
                  </Button>
                  <Button variant="primary" size="lg" onClick={() => void finish('https://demo.playwright.dev/todomvc')} autoFocus>
                    Try it on a demo app <ArrowRight />
                  </Button>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
