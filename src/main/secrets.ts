import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { safeStorage } from 'electron'
import { decrypt, encrypt, userPath } from './vault'

/**
 * API keys and tracker tokens. Each value is encrypted with the OS keychain
 * (safeStorage) and, as a second layer, the vault key. Values never leave the
 * main process and are never logged or exported.
 */
type Store = Record<string, string>

const file = () => userPath('secrets.json')

function load(): Store {
  if (!existsSync(file())) return {}
  try {
    return JSON.parse(readFileSync(file(), 'utf8')) as Store
  } catch {
    return {}
  }
}

function save(store: Store) {
  writeFileSync(file(), JSON.stringify(store), { mode: 0o600 })
}

export function setSecret(account: string, value: string): void {
  const store = load()
  const inner = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value) : Buffer.from(value)
  store[account] = encrypt(inner).toString('base64')
  save(store)
}

export function getSecret(account: string): string | null {
  const v = load()[account]
  if (!v) return null
  try {
    const inner = decrypt(Buffer.from(v, 'base64'))
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(inner) : inner.toString('utf8')
  } catch {
    return null
  }
}

export function removeSecret(account: string): void {
  const store = load()
  delete store[account]
  save(store)
}

export function hasSecret(account: string): boolean {
  return Boolean(load()[account])
}

export const providerAccount = (providerId: string) => `ai:${providerId}`
export const trackerAccount = (kind: string) => `tracker:${kind}`
