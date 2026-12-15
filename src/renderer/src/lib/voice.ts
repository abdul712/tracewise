import { useEffect, useRef, useState } from 'react'
import type { RealtimeEvent } from '@shared/api'
import type { VoiceSettings } from '@shared/types'
import type { CommandResult } from '@shared/voice'
import { api } from './api'
import { MicRecorder, PhraseListener, SpeechSetupError, transcribe, transcribeSamples, toPcm16, warmUp } from './speech'

export type VoiceMode = 'push' | 'handsFree' | 'realtime'
export type VoiceStatus = 'idle' | 'listening' | 'transcribing' | 'running'

export interface VoiceFeedback {
  kind: 'heard' | 'result' | 'error' | 'reply'
  text: string
  ok?: boolean
}

/**
 * Voice commands in the recorder bar.
 * push: press to talk, press again to run (Community).
 * handsFree: listen continuously, run each phrase after a pause (Pro).
 * realtime: stream to a speech-to-speech service with the tester's key (Pro).
 */
export function useVoiceCommands(voice: VoiceSettings | undefined, mode: VoiceMode, onFeedback: (f: VoiceFeedback) => void) {
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const mic = useRef<MicRecorder | null>(null)
  const listener = useRef<PhraseListener | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const feedback = useRef(onFeedback)
  feedback.current = onFeedback
  const settings = useRef(voice)
  settings.current = voice

  // Warm the local model once so the first command is quick.
  useEffect(() => {
    if (voice?.engine !== 'local' || mode === 'realtime') return
    void api.speech.models().then((models) => {
      if (models.find((m) => m.id === voice.localModel)?.installed) void warmUp(voice.localModel).catch(() => undefined)
    })
  }, [voice?.engine, voice?.localModel, mode])

  useEffect(() => {
    const off = api.on('voice:realtime', (p) => {
      const e = p as RealtimeEvent
      if (e.type === 'heard') feedback.current({ kind: 'heard', text: e.text })
      else if (e.type === 'reply') feedback.current({ kind: 'reply', text: e.text })
      else if (e.type === 'audio') playPcm(e.pcm)
      else if (e.type === 'command') feedback.current({ kind: 'result', text: e.result.message, ok: e.result.ok })
      else if (e.type === 'state') {
        if (e.state === 'error') feedback.current({ kind: 'error', text: e.message ?? 'Realtime voice stopped.' })
        if (e.state === 'stopped' || e.state === 'error') {
          listener.current?.stop()
          listener.current = null
          setStatus('idle')
        }
      }
    })
    return () => {
      off()
      listener.current?.stop()
      void mic.current?.stop()
    }
  }, [])

  async function run(text: string): Promise<CommandResult | null> {
    const t = text.trim()
    if (!t) {
      feedback.current({ kind: 'error', text: 'No speech heard.' })
      return null
    }
    feedback.current({ kind: 'heard', text: t })
    setStatus('running')
    try {
      const r = await api.recorder.command(t)
      feedback.current({ kind: 'result', text: r.message, ok: r.ok })
      return r
    } catch (err) {
      feedback.current({ kind: 'error', text: (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
      return null
    }
  }

  function fail(err: unknown) {
    const msg = err instanceof SpeechSetupError ? err.message : `Speech-to-text failed: ${(err as Error).message}`
    feedback.current({ kind: 'error', text: msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
  }

  async function togglePush() {
    const v = settings.current
    if (!v) return
    if (mic.current?.active) {
      const blob = await mic.current.stop()
      void api.recorder.setListening(false)
      if (!blob) {
        setStatus('idle')
        return
      }
      setStatus('transcribing')
      try {
        await run(await transcribe(blob, v))
      } catch (err) {
        fail(err)
      }
      setStatus('idle')
      return
    }
    try {
      mic.current = new MicRecorder()
      await mic.current.start()
      void api.recorder.setListening(true)
      setStatus('listening')
    } catch {
      mic.current = null
      feedback.current({ kind: 'error', text: 'Microphone not available.' })
    }
  }

  async function toggleHandsFree() {
    const v = settings.current
    if (!v) return
    if (listener.current) {
      listener.current.stop()
      listener.current = null
      void api.recorder.setListening(false)
      setStatus('idle')
      return
    }
    const l = new PhraseListener(
      (samples) => {
        // Phrases run one after another, in the order they were spoken.
        queue.current = queue.current.then(async () => {
          setStatus('transcribing')
          try {
            const text = v.engine === 'cloud' ? await api.speech.transcribe(wav(samples, 16_000), 'audio/wav') : await transcribeSamples(samples, v)
            await run(text)
          } catch (err) {
            fail(err)
          }
          if (listener.current) setStatus('listening')
        })
      },
      { silenceMs: v.silenceMs },
    )
    try {
      await l.start()
      listener.current = l
      void api.recorder.setListening(true)
      setStatus('listening')
    } catch {
      feedback.current({ kind: 'error', text: 'Microphone not available.' })
    }
  }

  async function toggleRealtime() {
    if (listener.current) {
      listener.current.stop()
      listener.current = null
      await api.voice.realtimeStop()
      void api.recorder.setListening(false)
      setStatus('idle')
      return
    }
    try {
      await api.voice.realtimeStart()
    } catch (err) {
      fail(err)
      return
    }
    // Stream raw microphone audio; the service decides where phrases end.
    const l = new PhraseListener(() => undefined, { silenceMs: 1e9 })
    l.onFrame = (frame) => void api.voice.realtimeAudio(toPcm16(frame)).catch(() => undefined)
    try {
      await l.start()
      listener.current = l
      void api.recorder.setListening(true)
      setStatus('listening')
    } catch {
      void api.voice.realtimeStop()
      feedback.current({ kind: 'error', text: 'Microphone not available.' })
    }
  }

  const toggle = () => (mode === 'realtime' ? toggleRealtime() : mode === 'handsFree' ? toggleHandsFree() : togglePush())
  return { status, toggle, run }
}

/** Voice note audio plus a local transcript when the local engine is set up. */
export async function localTranscript(blob: Blob, voice: VoiceSettings | undefined): Promise<string | undefined> {
  if (!voice || voice.engine !== 'local') return undefined
  try {
    return await transcribe(blob, voice)
  } catch {
    // Fall back to the cloud route in the main process (or no transcript).
    return undefined
  }
}

let playCtx: AudioContext | null = null
let playAt = 0

/** Play 16-bit mono PCM at 24 kHz (spoken replies), queued back to back. */
function playPcm(pcm: ArrayBuffer) {
  playCtx ??= new AudioContext({ sampleRate: 24_000 })
  const ints = new Int16Array(pcm)
  const buf = playCtx.createBuffer(1, ints.length, 24_000)
  const ch = buf.getChannelData(0)
  for (let i = 0; i < ints.length; i++) ch[i] = ints[i] / 0x8000
  const src = playCtx.createBufferSource()
  src.buffer = buf
  src.connect(playCtx.destination)
  playAt = Math.max(playAt, playCtx.currentTime)
  src.start(playAt)
  playAt += buf.duration
}

/** Float samples → a WAV file, for cloud speech-to-text of hands-free phrases. */
export function wav(samples: Float32Array, rate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true)
  return buf
}
