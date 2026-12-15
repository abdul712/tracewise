import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AppWindow, Camera, CheckCircle2, History, Keyboard, Link2, Loader2, MessageSquarePlus, Mic, Pause, Play, Speech, Square, XCircle } from 'lucide-react'
import type { NoteTag, Step } from '@shared/types'
import { Tip } from '@/components/ui'
import { api } from '@/lib/api'
import { useFeature, useNow, useStore } from '@/lib/store'
import { cn, formatDuration, prettyAccel } from '@/lib/utils'
import { localTranscript, useVoiceCommands, type VoiceFeedback, type VoiceMode } from '@/lib/voice'

const TAGS: { id: NoteTag; label: string; color: string }[] = [
  { id: 'problem', label: 'Problem', color: 'bg-fail' },
  { id: 'question', label: 'Question', color: 'bg-info' },
  { id: 'idea', label: 'Idea', color: 'bg-accent' },
  { id: 'praise', label: 'Praise', color: 'bg-pass' },
]

/** Compact always-on-top pill shown while recording. */
export function RecorderBar() {
  const { recorder, settings } = useStore()
  const now = useNow(500)
  const [prompt, setPrompt] = useState<'note' | 'fail' | 'command' | null>(null)
  const [text, setText] = useState('')
  const [tag, setTag] = useState<NoteTag>('problem')
  const [flash, setFlash] = useState<Step | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const voiceOk = useFeature('voiceNotes')
  const replayOk = useFeature('instantReplay')
  const rec = useRef<MediaRecorder | null>(null)
  const [listening, setListening] = useState(false)
  const handsFreeOk = useFeature('handsFree')
  const realtimeOk = useFeature('realtimeVoice')
  const [said, setSaid] = useState<VoiceFeedback | null>(null)
  const voiceMode: VoiceMode = settings?.voice.realtime.enabled && realtimeOk ? 'realtime' : settings?.voice.handsFree && handsFreeOk ? 'handsFree' : 'push'
  const commands = useVoiceCommands(settings?.voice, voiceMode, setSaid)
  const toggleCommand = useRef(commands.toggle)
  toggleCommand.current = commands.toggle
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  async function toggleVoice() {
    if (rec.current) {
      rec.current.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
      const r = new MediaRecorder(stream, { mimeType: mime })
      const chunks: Blob[] = []
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        rec.current = null
        setListening(false)
        void api.recorder.setListening(false)
        const blob = new Blob(chunks, { type: 'audio/webm' })
        if (blob.size > 1000) await api.recorder.voice(await blob.arrayBuffer(), 'audio/webm', await localTranscript(blob, settingsRef.current?.voice))
      }
      r.start()
      rec.current = r
      setListening(true)
      void api.recorder.setListening(true)
    } catch {
      setFlash({ id: 'mic', description: 'Microphone not available', status: 'failed' } as Step)
    }
  }

  useEffect(() => {
    document.body.classList.add('transparent')
    document.documentElement.style.background = 'transparent'
    const offPrompt = api.on('recorder:prompt', (p) => {
      const kind = (p as { kind: 'note' | 'fail' | 'voice' | 'command' }).kind
      if (kind === 'voice') void toggleVoice()
      else if (kind === 'command') void toggleCommand.current()
      else openPrompt(kind)
    })
    const offStep = api.on('recorder:step', (s) => {
      const step = s as Step
      if (step.action === 'screenshot') return
      if (step.action === 'note' && !step.description.startsWith('Instant replay')) return
      setFlash(step)
    })
    return () => {
      offPrompt()
      offStep()
    }
  }, [])

  useEffect(() => {
    if (!flash) return
    const id = setTimeout(() => setFlash(null), 1600)
    return () => clearTimeout(id)
  }, [flash])

  // What was heard stays until the result arrives; results and errors stay a little longer.
  useEffect(() => {
    if (!said || said.kind === 'heard') return
    const id = setTimeout(() => setSaid(null), said.ok === false || said.kind === 'error' ? 6000 : 3500)
    return () => clearTimeout(id)
  }, [said])

  function openPrompt(kind: 'note' | 'fail' | 'command') {
    setPrompt(kind)
    setText('')
    window.tracewise.expandBar(true)
    setTimeout(() => input.current?.focus(), 30)
  }

  function closePrompt() {
    setPrompt(null)
    window.tracewise.expandBar(false)
  }

  async function submit() {
    if (prompt === 'note' && text.trim()) await api.recorder.note(text.trim(), tag)
    if (prompt === 'fail') await api.recorder.markFail(text.trim())
    if (prompt === 'command' && text.trim()) {
      closePrompt()
      await commands.run(text.trim())
      return
    }
    closePrompt()
  }

  const paused = recorder.status === 'paused'
  const elapsed = recorder.startedAt ? now - recorder.startedAt - recorder.pausedMs : 0
  const remaining = recorder.timeboxMin ? recorder.timeboxMin * 60_000 - elapsed : null
  const screen = recorder.mode === 'screen'
  const counts = recorder.noteCounts ? TAGS.map((t) => [t, recorder.noteCounts![t.id]] as const).filter(([, n]) => n > 0) : []
  const hk = settings?.hotkeys
  const btn = 'grid size-8 place-items-center rounded-full text-white/75 transition-colors hover:bg-white/12 hover:text-white [&_svg]:size-[17px]'
  const tip = (label: string, accel?: string) => (
    <>
      {label}
      {accel && <span className="opacity-60">{prettyAccel(accel).join('')}</span>}
    </>
  )

  return (
    <div className="flex h-screen flex-col items-center p-2 font-sans text-white" data-theme="dark">
      <div className="drag flex h-12 w-full items-center gap-1 rounded-full border border-white/10 bg-[#16161c]/92 pr-1.5 pl-4 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.6)] backdrop-blur-xl">
        <span className="relative mr-1 flex size-2.5">
          {!paused && <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#ff5a5f] opacity-60" />}
          <span className={cn('relative inline-flex size-2.5 rounded-full', paused ? 'bg-[#ffb224]' : 'bg-[#ff5a5f]')} />
        </span>
        <span className={cn('w-14 font-mono text-[13px] tabular-nums', remaining !== null && remaining < 0 && 'text-[#ffb224]')} title={remaining !== null ? 'Time box remaining' : 'Elapsed'}>
          {remaining !== null ? `${remaining < 0 ? '+' : ''}${formatDuration(Math.abs(remaining))}` : formatDuration(elapsed)}
        </span>

        <div className={cn('relative h-6 min-w-0 flex-1 overflow-hidden px-1', settings?.recorderLayout === 'minimal' && 'invisible')}>
          <AnimatePresence mode="wait">
            {said ? (
              <motion.div key={`said-${said.kind}-${said.text}`} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.18 }} className="truncate text-[12px] leading-6 text-white/80" role="status" title={said.text}>
                <span className={cn('mr-1.5', said.kind === 'heard' || said.kind === 'reply' ? 'text-[#a99bff]' : said.ok === false || said.kind === 'error' ? 'text-[#ff7b7f]' : 'text-[#5fe0a0]')}>●</span>
                {said.kind === 'heard' ? `“${said.text}”` : said.text}
              </motion.div>
            ) : flash ? (
              <motion.div key={flash.id} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.18 }} className="truncate text-[12px] leading-6 text-white/80">
                <span className={cn('mr-1.5', flash.status === 'failed' ? 'text-[#ff7b7f]' : 'text-[#5fe0a0]')}>●</span>
                {flash.description}
              </motion.div>
            ) : (
              <motion.div key="counts" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2 text-[12px] leading-6 text-white/60">
                {recorder.assertMode ? (
                  <span className="font-medium text-[#a99bff]">Click an element to verify it · Esc to cancel</span>
                ) : (
                  <>
                    <span>{recorder.stepCount} steps</span>
                    {counts.map(([t, n]) => (
                      <span key={t.id} className="flex items-center gap-1" title={t.label}>
                        <span className={cn('size-1.5 rounded-full', t.color)} />
                        {n}
                      </span>
                    ))}
                    {(listening || commands.status === 'listening') && <span className="flex items-center gap-1 text-[#ff8a8e]"><span className="size-1.5 animate-pulse rounded-full bg-[#ff5a5f]" />{commands.status === 'listening' ? (voiceMode === 'push' ? 'Listening · press again to run' : 'Listening for commands') : 'Listening'}</span>}
                    {commands.status === 'transcribing' && <span className="text-[#a99bff]">Understanding…</span>}
                    {commands.status === 'running' && <span className="text-[#a99bff]">Running…</span>}
                    {recorder.errorCount > 0 && <span className="rounded-full bg-[#ff5a5f]/20 px-1.5 font-medium text-[#ff8a8e]">{recorder.errorCount} issues</span>}
                    {paused && <span className="text-[#ffb224]">Paused</span>}
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="no-drag flex items-center gap-0.5">
          <Tip content={tip(commands.status === 'listening' ? (voiceMode === 'push' ? 'Run what you said' : 'Stop listening') : voiceMode === 'realtime' ? 'Talk to Tracewise (realtime)' : voiceMode === 'handsFree' ? 'Hands-free voice commands' : 'Voice command', hk?.command)}>
            <button
              className={cn(btn, commands.status === 'listening' && 'bg-[#6d5efc] text-white hover:bg-[#6d5efc]')}
              onClick={() => void commands.toggle()}
              aria-label="Voice command"
              aria-pressed={commands.status === 'listening'}
              data-testid="voice-command"
            >
              {commands.status === 'transcribing' || commands.status === 'running' ? <Loader2 className="animate-spin" /> : <Speech />}
            </button>
          </Tip>
          {settings?.recorderLayout !== 'minimal' && (
            <Tip content="Type a command">
              <button className={btn} onClick={() => openPrompt('command')} aria-label="Type a command" data-testid="type-command">
                <Keyboard />
              </button>
            </Tip>
          )}
          <Tip content={tip('Note', hk?.note)}>
            <button className={btn} onClick={() => openPrompt('note')} aria-label="Add note">
              <MessageSquarePlus />
            </button>
          </Tip>
          {voiceOk && (
            <Tip content={tip(listening ? 'Stop voice note' : 'Voice note', hk?.voice)}>
              <button className={cn(btn, listening && 'bg-[#ff5a5f] text-white hover:bg-[#ff5a5f]')} onClick={() => void toggleVoice()} aria-label="Voice note" aria-pressed={listening}>
                <Mic />
              </button>
            </Tip>
          )}
          {!screen && <Tip content={tip('Assert: click an element', hk?.assert)}>
            <button className={cn(btn, recorder.assertMode && 'bg-[#6d5efc] text-white hover:bg-[#6d5efc]')} onClick={() => void api.recorder.toggleAssert()} aria-label="Assert element" aria-pressed={recorder.assertMode}>
              <CheckCircle2 />
            </button>
          </Tip>}
          {!screen && settings?.recorderLayout !== 'minimal' && (
            <Tip content="Assert current URL">
              <button className={btn} onClick={() => void api.recorder.assertUrl()} aria-label="Assert URL">
                <Link2 />
              </button>
            </Tip>
          )}
          <Tip content={tip('Mark fail', hk?.fail)}>
            <button className={cn(btn, 'hover:text-[#ff7b7f]')} onClick={() => openPrompt('fail')} aria-label="Mark fail">
              <XCircle />
            </button>
          </Tip>
          <Tip content={tip('Screenshot', hk?.screenshot)}>
            <button className={btn} onClick={() => void api.recorder.screenshot()} aria-label="Screenshot">
              <Camera />
            </button>
          </Tip>
          {replayOk && (
            <Tip content={tip(`Save instant replay (last ${settings?.capture.replayMinutes ?? 2} min)`, hk?.replay)}>
              <button className={btn} onClick={() => void api.recorder.saveReplay()} aria-label="Save instant replay">
                <History />
              </button>
            </Tip>
          )}
          <Tip content={tip(paused ? 'Resume' : 'Pause', hk?.pause)}>
            <button className={btn} onClick={() => void (paused ? api.recorder.resume() : api.recorder.pause())} aria-label={paused ? 'Resume' : 'Pause'}>
              {paused ? <Play /> : <Pause />}
            </button>
          </Tip>
          <Tip content="Open Tracewise">
            <button className={btn} onClick={() => void api.app.showWindow()} aria-label="Open Tracewise">
              <AppWindow />
            </button>
          </Tip>
          <div className="mx-1 h-5 w-px bg-white/12" />
          <button onClick={() => void api.recorder.stop()} className="flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] font-semibold text-[#16161c] transition-transform hover:scale-[1.03] active:scale-95">
            <Square className="size-3 fill-current" /> Stop
          </button>
        </div>
      </div>

      <AnimatePresence>
        {prompt && (
          <motion.form
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            className="mt-2 w-full rounded-2xl border border-white/10 bg-[#16161c]/95 p-3 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.6)] backdrop-blur-xl"
          >
            {prompt === 'note' && (
              <div className="mb-2 flex gap-1.5" role="radiogroup" aria-label="Note type">
                {TAGS.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    role="radio"
                    aria-checked={tag === t.id}
                    onClick={() => setTag(t.id)}
                    className={cn('flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] transition-colors', tag === t.id ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white')}
                  >
                    <span className={cn('size-1.5 rounded-full', t.color)} />
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && closePrompt()}
                placeholder={prompt === 'fail' ? 'What went wrong? (optional)' : prompt === 'command' ? 'Click Sign in · type bob into Username · verify text Welcome' : 'Write a note…'}
                className="h-9 flex-1 rounded-lg border border-white/10 bg-white/6 px-3 text-[13px] text-white outline-none placeholder:text-white/35 focus:border-[#6d5efc]"
              />
              <button type="button" onClick={closePrompt} className="h-9 rounded-lg px-3 text-[12.5px] text-white/60 hover:text-white">
                Cancel
              </button>
              <button type="submit" className={cn('h-9 rounded-lg px-3.5 text-[12.5px] font-semibold', prompt === 'fail' ? 'bg-[#ff5a5f] text-white' : 'bg-[#6d5efc] text-white')}>
                {prompt === 'fail' ? 'Mark fail' : prompt === 'command' ? 'Run' : 'Add note'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  )
}
