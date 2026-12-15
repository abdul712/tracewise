import type { VoiceSettings } from '@shared/types'
import { speechModel } from '@shared/speech'
import { api } from './api'
import type { SpeechRequest, SpeechResponse } from './speech.worker'

/**
 * Speech to text for voice commands and voice notes.
 * "local": an open-source model on this computer (free, offline once downloaded).
 * "cloud": the "Voice transcription" AI route with the tester's own key.
 */

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>()

function speechWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<SpeechResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if (e.data.ok) p.resolve(e.data.text)
    else p.reject(new Error(e.data.error))
  }
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'The speech model stopped.'))
    pending.clear()
    worker = null
  }
  return worker
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

function ask(req: WithoutId<SpeechRequest>, transfer: Transferable[] = []): Promise<string> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    speechWorker().postMessage({ ...req, id }, transfer)
  })
}

/** Load the model ahead of the first phrase so the first command is quick. */
export function warmUp(model: string): Promise<void> {
  return ask({ type: 'load', model }).then(() => undefined)
}

/** Decode recorded audio (webm/opus, wav…) to 16 kHz mono samples. */
export async function decodeAudio(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: 16_000 })
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (buf.numberOfChannels === 1) return buf.getChannelData(0)
    const a = buf.getChannelData(0)
    const b = buf.getChannelData(1)
    const out = new Float32Array(a.length)
    for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2
    return out
  } finally {
    void ctx.close()
  }
}

/** Transcribe 16 kHz mono samples on this computer. */
export function transcribeSamples(samples: Float32Array, voice: Pick<VoiceSettings, 'localModel' | 'language'>): Promise<string> {
  return ask({ type: 'transcribe', model: voice.localModel, audio: samples, language: voice.language || undefined }, [samples.buffer])
}

export class SpeechSetupError extends Error {}

/** Speech to text with the engine chosen in Settings → Voice. */
export async function transcribe(blob: Blob, voice: VoiceSettings): Promise<string> {
  if (voice.engine === 'cloud') return api.speech.transcribe(await blob.arrayBuffer(), blob.type || 'audio/webm')
  const model = speechModel(voice.localModel)
  const installed = (await api.speech.models()).find((m) => m.id === voice.localModel)?.installed
  if (!model || !installed) throw new SpeechSetupError(`Download the ${model?.label ?? 'speech'} model in Settings → Voice first.`)
  return transcribeSamples(await decodeAudio(blob), voice)
}

/** Push-to-talk microphone recording. */
export class MicRecorder {
  private rec: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: Blob[] = []

  get active(): boolean {
    return this.rec !== null
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
    this.chunks = []
    this.rec = new MediaRecorder(this.stream, { mimeType: mime })
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.rec.start()
  }

  /** Stop and return the recording (null when it was too short to hold speech). */
  stop(): Promise<Blob | null> {
    const rec = this.rec
    if (!rec) return Promise.resolve(null)
    return new Promise((resolve) => {
      rec.onstop = () => {
        this.stream?.getTracks().forEach((t) => t.stop())
        this.rec = null
        this.stream = null
        const blob = new Blob(this.chunks, { type: 'audio/webm' })
        resolve(blob.size > 1000 ? blob : null)
      }
      rec.stop()
    })
  }
}

/**
 * Hands-free listening (Pro): splits the microphone into phrases at pauses and hands
 * each phrase's samples (16 kHz mono) to `onPhrase`. A simple energy-based detector.
 */
export class PhraseListener {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: ScriptProcessorNode | null = null
  /** Every microphone frame (16 kHz mono), for streaming to realtime services. */
  onFrame?: (frame: Float32Array) => void

  constructor(
    private onPhrase: (samples: Float32Array) => void,
    private opts: { silenceMs: number; onLevel?: (speaking: boolean) => void },
  ) {}

  get active(): boolean {
    return this.ctx !== null
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    this.ctx = new AudioContext({ sampleRate: 16_000 })
    const src = this.ctx.createMediaStreamSource(this.stream)
    this.node = this.ctx.createScriptProcessor(1024, 1, 1)
    const frameMs = (1024 / 16_000) * 1000
    let noise = 0.004
    let speaking = false
    let silent = 0
    let voiced = 0
    let buf: Float32Array[] = []
    const pre: Float32Array[] = []
    this.node.onaudioprocess = (e) => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0))
      this.onFrame?.(data)
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
      const rms = Math.sqrt(sum / data.length)
      const loud = rms > Math.max(0.012, noise * 3)
      if (!speaking) {
        noise = noise * 0.95 + rms * 0.05
        pre.push(data)
        if (pre.length > 6) pre.shift()
        if (loud) {
          speaking = true
          voiced = 1
          silent = 0
          buf = [...pre]
          this.opts.onLevel?.(true)
        }
        return
      }
      buf.push(data)
      if (loud) {
        voiced++
        silent = 0
      } else silent += frameMs
      const length = buf.length * frameMs
      if (silent >= this.opts.silenceMs || length > 15_000) {
        speaking = false
        this.opts.onLevel?.(false)
        // Ignore clicks and coughs: a phrase needs some voiced audio.
        if (voiced * frameMs >= 250) {
          const out = new Float32Array(buf.reduce((n, b) => n + b.length, 0))
          let o = 0
          for (const b of buf) {
            out.set(b, o)
            o += b.length
          }
          this.onPhrase(out)
        }
        buf = []
      }
    }
    src.connect(this.node)
    this.node.connect(this.ctx.destination)
  }

  stop() {
    this.node?.disconnect()
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.node = null
    this.stream = null
    this.ctx = null
  }
}

/** Float samples → 16-bit little-endian PCM at the same rate, for realtime speech services. */
export function toPcm16(samples: Float32Array): ArrayBuffer {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i])) * 0x7fff
  return out.buffer
}
