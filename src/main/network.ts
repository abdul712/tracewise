import { readFileSync } from 'node:fs'
import { rootCertificates } from 'node:tls'
import { session } from 'electron'
import { Agent, EnvHttpProxyAgent, setGlobalDispatcher } from 'undici'
import { getSettings } from './settings'

/**
 * Corporate networks: route every outbound call (AI, trackers, updates, team server)
 * through the configured proxy and trust extra CA certificates.
 */
export async function applyNetworkSettings() {
  const e = getSettings().enterprise
  const extra: string[] = []
  for (const p of e.caCertPaths) {
    try {
      extra.push(readFileSync(p, 'utf8'))
    } catch {
      /* missing file: skip */
    }
  }
  const ca = extra.length ? [...rootCertificates, ...extra] : undefined
  if (e.proxy) {
    setGlobalDispatcher(new EnvHttpProxyAgent({ httpProxy: e.proxy, httpsProxy: e.proxy, noProxy: e.proxyBypass, connect: ca ? { ca } : undefined }))
    await session.defaultSession.setProxy({ proxyRules: e.proxy, proxyBypassRules: e.proxyBypass })
  } else {
    setGlobalDispatcher(new Agent({ connect: ca ? { ca } : undefined }))
    await session.defaultSession.setProxy({ mode: 'system' })
  }
}
