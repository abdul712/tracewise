// Local speech-to-text: runs an open-source model (Moonshine or Whisper) with Transformers.js
// on this computer. Models are served by the main process as tw-models://local/<id>/…
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import ortMjs from '@ort/ort-wasm-simd-threaded.asyncify.mjs?url'
import ortWasm from '@ort/ort-wasm-simd-threaded.asyncify.wasm?url'

env.allowRemoteModels = false
env.allowLocalModels = true
env.localModelPath = 'tw-models://local/'
env.useBrowserCache = false
env.useWasmCache = false

export type SpeechRequest = { id: number; type: 'transcribe'; model: string; audio: Float32Array; language?: string } | { id: number; type: 'load'; model: string }
export type SpeechResponse = { id: number; ok: true; text: string } | { id: number; ok: false; error: string }

/** The worker scope (the renderer's TypeScript config uses DOM types). */
const scope = self as unknown as { postMessage(m: SpeechResponse): void; onmessage: ((e: MessageEvent<SpeechRequest>) => void) | null; location: Location }

if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, scope.location.href).href, wasm: new URL(ortWasm, scope.location.href).href }

const loaded = new Map<string, Promise<AutomaticSpeechRecognitionPipeline>>()

function load(model: string) {
  let p = loaded.get(model)
  if (!p) {
    p = pipeline('automatic-speech-recognition', model, { dtype: 'q8', device: 'wasm' }) as Promise<AutomaticSpeechRecognitionPipeline>
    p.catch(() => loaded.delete(model))
    loaded.set(model, p)
  }
  return p
}

scope.onmessage = async (e: MessageEvent<SpeechRequest>) => {
  const req = e.data
  try {
    const asr = await load(req.model)
    if (req.type === 'load') {
      scope.postMessage({ id: req.id, ok: true, text: '' } satisfies SpeechResponse)
      return
    }
    const options = req.model.startsWith('whisper') ? { task: 'transcribe', ...(req.language ? { language: req.language } : {}), chunk_length_s: 30 } : {}
    const out = (await asr(req.audio, options as never)) as { text: string } | { text: string }[]
    const text = (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text).trim()
    scope.postMessage({ id: req.id, ok: true, text } satisfies SpeechResponse)
  } catch (err) {
    scope.postMessage({ id: req.id, ok: false, error: (err as Error).message || String(err) } satisfies SpeechResponse)
  }
}
