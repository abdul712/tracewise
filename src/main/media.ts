import { existsSync, openSync, readdirSync, rmSync, statSync, writeSync, closeSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { protocol } from 'electron'
import { MEDIA_SCHEME } from '@shared/api'
import { MODELS_SCHEME } from '@shared/speech'
import type { ID, MediaItem } from '@shared/types'
import { media as mediaTable } from './db'
import { readEncrypted, userPath, writeEncrypted } from './vault'

const mediaPath = (sessionId: ID, id: ID) => userPath('media', sessionId, `${id}.bin`)

export function storeMedia(
  sessionId: ID,
  kind: MediaItem['kind'],
  mime: string,
  data: Buffer,
  stepId?: ID,
  extra: Pick<MediaItem, 'startedAt' | 'durationMs' | 'label'> = {},
): MediaItem {
  const item: MediaItem = { id: randomUUID(), sessionId, kind, mime, createdAt: Date.now(), stepId, ...extra }
  writeEncrypted(mediaPath(sessionId, item.id), data)
  mediaTable.save(item)
  return item
}

export function readMedia(id: ID): { item: MediaItem; data: Buffer } | null {
  const item = mediaTable.get(id)
  if (!item) return null
  const file = mediaPath(item.sessionId, id)
  if (!existsSync(file)) return null
  return { item, data: readEncrypted(file) }
}

export function dataUri(id: ID): string | null {
  const m = readMedia(id)
  return m ? `data:${m.item.mime};base64,${m.data.toString('base64')}` : null
}

/** Overwrite a file with random bytes before unlinking it. */
export function secureDelete(file: string): void {
  try {
    const size = statSync(file).size
    const fd = openSync(file, 'r+')
    const chunk = 1 << 20
    for (let off = 0; off < size; off += chunk) writeSync(fd, randomBytes(Math.min(chunk, size - off)), 0, Math.min(chunk, size - off), off)
    closeSync(fd)
  } catch {
    /* best effort: the file is encrypted at rest anyway */
  }
  rmSync(file, { force: true })
}

/** Secure delete of all media files for a session. */
export function deleteSessionMedia(sessionId: ID): void {
  const dir = userPath('media', sessionId)
  if (!existsSync(dir)) return
  for (const f of readdirSync(dir)) secureDelete(join(dir, f))
  rmSync(dir, { recursive: true, force: true })
}

export function registerMediaScheme(): void {
  // One call registers every scheme: tw-media (recordings) and tw-models (local speech models, see speech.ts).
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
    { scheme: MODELS_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

/** Serve decrypted media to the renderer as tw-media://<id>, with byte ranges for video seeking. */
export function handleMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, (request) => {
    const id = new URL(request.url).hostname
    const m = readMedia(id)
    if (!m) return new Response('Not found', { status: 404 })
    const headers: Record<string, string> = { 'content-type': m.item.mime, 'cache-control': 'private, max-age=3600', 'access-control-allow-origin': '*', 'accept-ranges': 'bytes' }
    const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
    if (range) {
      const total = m.data.length
      const start = range[1] ? Number(range[1]) : 0
      const end = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1
      if (start >= total) return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${total}` } })
      return new Response(new Uint8Array(m.data.subarray(start, end + 1)), {
        status: 206,
        headers: { ...headers, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': String(end - start + 1) },
      })
    }
    return new Response(new Uint8Array(m.data), { headers: { ...headers, 'content-length': String(m.data.length) } })
  })
}
