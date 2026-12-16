// Generates the Ed25519 keypair for signing licenses.
// Keep the private key secret (LICENSE_PRIVATE_KEY on the server); build the desktop app
// with MAIN_VITE_LICENSE_PUBLIC_KEY set to the public key.
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
writeFileSync('license-private.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
writeFileSync('license-public.pem', publicKey.export({ type: 'spki', format: 'pem' }))
console.log('Wrote license-private.pem (secret) and license-public.pem.')
