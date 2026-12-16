import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { protocol } from 'electron'
import { MODELS_SCHEME, SPEECH_MODEL_FILES, SPEECH_MODELS, speechModel, type SpeechDownloadProgress, type SpeechModelStatus } from '@shared/speech'
import { userPath } from './vault'

/**
 * Local speech-to-text models: downloaded once from Hugging Face into <userData>/models,
 * then served to the app's windows as tw-models://local/<id>/<file> and run there with
 * Transformers.js. Audio never leaves the computer.
 */

const HUB = 'https://huggingface.co'
const dir = (id: string) => userPath('models', id)
const MARKER = '.complete'

function folderBytes(path: string): number {
  if (!existsSync(path)) return 0
  let n = 0
  for (const e of readdirSync(path, { withFileTypes: true })) {
    const p = join(path, e.name)
    n += e.isDirectory() ? folderBytes(p) : statSync(p).size
  }
  return n
}

export function speechStatus(): SpeechModelStatus[] {
  return SPEECH_MODELS.map((m) => {
    const installed = existsSync(join(dir(m.id), MARKER))
    return { id: m.id, installed, bytes: installed ? folderBytes(dir(m.id)) : 0 }
  })
}

export function removeSpeechModel(id: string) {
  if (!speechModel(id)) throw new Error('Unknown speech model.')
  rmSync(dir(id), { recursive: true, force: true })
}

const active = new Map<string, Promise<void>>()

/** Download a model's files; progress goes to `onProgress` (bytes across all files). */
export function downloadSpeechModel(id: string, onProgress: (p: SpeechDownloadProgress) => void): Promise<void> {
  const running = active.get(id)
  if (running) return running
  const job = download(id, onProgress).finally(() => active.delete(id))
  active.set(id, job)
  return job
}

async function download(id: string, onProgress: (p: SpeechDownloadProgress) => void) {
  const model = speechModel(id)
  if (!model) throw new Error('Unknown speech model.')
  const target = dir(id)
  try {
    type Entry = { type: string; path: string; size: number; lfs?: { oid?: string } }
    const tree = (await (await checked(await fetch(`${HUB}/api/models/${model.repo}/tree/main`))).json()) as Entry[]
    const small = tree.filter((f) => f.type === 'file' && /^[\w.-]+\.(json|txt)$/.test(f.path))
    const weights = await Promise.all(
      SPEECH_MODEL_FILES.map(async (path) => {
        const info = (await (await checked(await fetch(`${HUB}/api/models/${model.repo}/tree/main/${dirname(path)}`))).json()) as Entry[]
        const hit = info.find((f) => f.path === path)
        if (!hit) throw new Error(`${model.label} has no ${path}.`)
        return hit
      }),
    )
    const files = [...small, ...weights]
    const total = files.reduce((n, f) => n + f.size, 0)
    let loaded = 0
    let last = 0
    rmSync(target, { recursive: true, force: true })
    for (const f of files) {
      const out = join(target, f.path)
      // Paths come from the network: stay inside this model's folder.
      if (!out.startsWith(target + sep) || f.path.includes('..')) throw new Error(`Unexpected file path ${f.path}.`)
      mkdirSync(dirname(out), { recursive: true })
      const res = await checked(await fetch(`${HUB}/${model.repo}/resolve/main/${f.path}`))
      const body = Readable.fromWeb(res.body as never)
      body.on('data', (chunk: Buffer) => {
        loaded += chunk.length
        if (Date.now() - last > 250) {
          last = Date.now()
          onProgress({ id, loaded, total, done: false })
        }
      })
      await pipeline(body, createWriteStream(`${out}.part`))
      // Weights are stored with Git LFS, whose id is their SHA-256: check it before using them.
      const want = f.lfs?.oid
      if (want && (await sha256(`${out}.part`)) !== want) throw new Error(`${f.path} failed its integrity check.`)
      renameSync(`${out}.part`, out)
    }
    writeFileSync(join(target, MARKER), new Date().toISOString())
    onProgress({ id, loaded: total, total, done: true })
  } catch (err) {
    rmSync(target, { recursive: true, force: true })
    const message = `Could not download ${model.label}: ${(err as Error).message}`
    onProgress({ id, loaded: 0, total: 0, done: true, error: message })
    throw new Error(message)
  }
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function checked(res: Response): Promise<Response> {
  if (!res.ok) throw new Error(`Hugging Face answered ${res.status}. Check your network or proxy settings.`)
  return res
}

const TYPES: Record<string, string> = { '.json': 'application/json', '.txt': 'text/plain', '.onnx': 'application/octet-stream' }

/** Serve tw-models://local/<id>/<path> from the models folder. */
export function handleModelsProtocol() {
  const root = userPath('models')
  protocol.handle(MODELS_SCHEME, (request) => {
    const url = new URL(request.url)
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '')
    const file = join(root, rel)
    // Only files inside the models folder, and only installed models.
    const id = rel.split(/[/\\]/)[0]
    if (!file.startsWith(root + sep) || rel.includes('..') || !existsSync(join(root, id, MARKER)) || !existsSync(file) || !statSync(file).isFile()) {
      return new Response('Not found', { status: 404 })
    }
    const ext = file.slice(file.lastIndexOf('.'))
    return new Response(new Uint8Array(readFileSync(file)), { headers: { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'access-control-allow-origin': '*' } })
  })
}
