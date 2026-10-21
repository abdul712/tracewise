import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'

/**
 * At-rest encryption for the database and media files.
 * A random 256-bit data key is generated once and itself encrypted with the
 * operating system keychain (Keychain, DPAPI, libsecret) via Electron safeStorage.
 */
let dataKey: Buffer | null = null

export function userPath(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts)
}

function loadKey(): Buffer {
  if (dataKey) return dataKey
  const file = userPath('vault.key')
  const canEncrypt = safeStorage.isEncryptionAvailable()
  if (existsSync(file)) {
    const raw = readFileSync(file)
    const b64 = raw[0] === 0x01 ? safeStorage.decryptString(raw.subarray(1)) : raw.subarray(1).toString('utf8')
    dataKey = Buffer.from(b64, 'base64')
  }
  if (!dataKey) {
    dataKey = randomBytes(32)
    mkdirSync(dirname(file), { recursive: true })
    const b64 = dataKey.toString('base64')
    // Prefix byte records whether the key is keychain-protected (1) or not (0, e.g. Linux without a keyring).
    const body = canEncrypt ? Buffer.concat([Buffer.from([0x01]), safeStorage.encryptString(b64)]) : Buffer.concat([Buffer.from([0x00]), Buffer.from(b64)])
    writeFileSync(file, body, { mode: 0o600 })
  }
  return dataKey
}

export function encrypt(plain: Buffer): Buffer {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', loadKey(), iv)
  const body = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body])
}

export function decrypt(blob: Buffer): Buffer {
  const iv = blob.subarray(0, 12)
  const tag = blob.subarray(12, 28)
  const decipher = createDecipheriv('aes-256-gcm', loadKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()])
}

export function writeEncrypted(file: string, data: Buffer): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, encrypt(data), { mode: 0o600 })
}

export function readEncrypted(file: string): Buffer {
  return decrypt(readFileSync(file))
}

export function keychainProtected(): boolean {
  return safeStorage.isEncryptionAvailable()
}
