import { readWebDeviceKeySupport } from '../security/web-device-key-support'
import { createWebRuntimeUnauthorizedError } from './web-runtime-client-error'
import {
  createIndexedDbWebDeviceKeyStore,
  createMemoryWebDeviceKeyStore,
  webDeviceKeyId,
  type WebDeviceKeyStore
} from '../security/web-device-key-store'
import {
  createWebRuntimeCredentialSource,
  tokenOnlyCredentialSource,
  type WebRuntimeCredentialSource
} from '../security/web-runtime-credential-source'
import type { StoredWebRuntimeEnvironment } from '../../pairing/web-runtime-environment'

let keyStore: WebDeviceKeyStore | null = null
const sources = new Map<string, { source: WebRuntimeCredentialSource; removal: AbortController }>()

export async function forgetWebRuntimeCredential(
  environment: StoredWebRuntimeEnvironment
): Promise<void> {
  const endpoint = environment.endpoints[0]
  if (!endpoint) {
    return
  }
  const key = credentialKey(environment, endpoint.publicKeyB64)
  // Closing the socket doesn't cancel key generation or an in-flight registration.
  sources.get(key)?.removal.abort(createWebRuntimeUnauthorizedError('device-revoked'))
  sources.delete(key)
  if (!environment.sessionOnly) {
    const store = keyStore ?? createIndexedDbWebDeviceKeyStore(indexedDB)
    await store.remove(webDeviceKeyId(endpoint.publicKeyB64, environment.id))
  }
}

function credentialKey(environment: StoredWebRuntimeEnvironment, publicKey?: string): string {
  return `${environment.id}\0${environment.pairingRevision ?? environment.createdAt}\0${publicKey}`
}

/** Share credentials across primary/helper sockets; key by pairing revision so re-pair starts fresh. */
export function webRuntimeCredentialFor(
  environment: StoredWebRuntimeEnvironment,
  callbacks: {
    forgetStoredToken: (deviceId: string) => void
    forgetPairing: () => void
  }
): WebRuntimeCredentialSource {
  const endpoint =
    environment.endpoints.find((entry) => entry.id === environment.preferredEndpointId) ??
    environment.endpoints[0]
  const cacheKey = credentialKey(environment, endpoint?.publicKeyB64)
  const existing = sources.get(cacheKey)
  if (existing) {
    return existing.source
  }
  if (!endpoint) {
    throw new Error('No runtime endpoint is stored for this web client.')
  }
  const support = readWebDeviceKeySupport()
  if (!support || support === 'token-insecure-origin') {
    // Why: plain http never holds a device key, so the token is its only way onto v2.
    return tokenOnlyCredentialSource(endpoint.deviceToken, {
      tryV2Token: support === 'token-insecure-origin'
    })
  }
  // Why persistent-only: session keys live in memory, so IndexedDB and its persist() prompt would guard nothing.
  keyStore ??=
    support === 'persistent' && typeof indexedDB !== 'undefined'
      ? createIndexedDbWebDeviceKeyStore(indexedDB)
      : createMemoryWebDeviceKeyStore()
  const removal = new AbortController()
  const source = createWebRuntimeCredentialSource({
    environment: {
      environmentId: environment.id,
      hostPublicKeyB64: endpoint.publicKeyB64,
      deviceToken: endpoint.deviceToken,
      pairingRevision: environment.pairingRevision ?? environment.createdAt,
      storage: environment.sessionOnly ? 'session' : 'persisted'
    },
    support,
    signal: removal.signal,
    store: keyStore,
    subtle: typeof crypto === 'undefined' ? null : crypto.subtle,
    ...callbacks
  })
  sources.set(cacheKey, { source, removal })
  return source
}
