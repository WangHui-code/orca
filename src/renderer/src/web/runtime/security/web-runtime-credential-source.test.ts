import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryWebDeviceKeyStore, type WebDeviceKeyStore } from './web-device-key-store'
import {
  createWebRuntimeCredentialSource,
  withWebRuntimeAuthPlan,
  type WebRuntimeCredentialSource
} from './web-runtime-credential-source'

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Node's webcrypto implements the SubtleCrypto surface the key helpers call.
const subtle = webcrypto.subtle as unknown as SubtleCrypto

function sourceFor(args: {
  store: WebDeviceKeyStore
  deviceToken: string
  pairingRevision: number
  signal?: AbortSignal
}) {
  return createWebRuntimeCredentialSource({
    environment: {
      environmentId: 'env-1',
      hostPublicKeyB64: 'host-key',
      deviceToken: args.deviceToken,
      pairingRevision: args.pairingRevision,
      storage: 'persisted'
    },
    support: 'persistent',
    store: args.store,
    signal: args.signal,
    subtle,
    forgetStoredToken: vi.fn(),
    forgetPairing: vi.fn()
  })
}

async function migrateOnce(store: WebDeviceKeyStore, pairingRevision: number): Promise<void> {
  const source = sourceFor({ store, deviceToken: 'old-code', pairingRevision })
  const plan = await source.nextPlan(true)
  if (plan.kind !== 'migrate') {
    throw new Error(`expected a migration plan, got ${plan.kind}`)
  }
  await source.migrated(plan, 'keyed-1')
}

async function openWith(source: WebRuntimeCredentialSource): Promise<string> {
  return new Promise((resolve) =>
    withWebRuntimeAuthPlan(
      source,
      true,
      (plan) => resolve(plan.kind),
      () => resolve('retry-later'),
      (error) => resolve(error.reason)
    )
  )
}

it.each(['generation', 'registration'])(
  'cannot restore a removed device key during %s',
  async (phase) => {
    const store = createMemoryWebDeviceKeyStore()
    const removal = new AbortController()
    const source = sourceFor({
      store,
      deviceToken: 'old-code',
      pairingRevision: 1,
      signal: removal.signal
    })
    const planning = Promise.resolve(source.nextPlan(true))
    let operation: Promise<unknown> = planning
    if (phase === 'registration') {
      const plan = await planning
      if (plan.kind !== 'migrate') {
        throw new Error('Expected a migration plan')
      }
      operation = source.migrated(plan, 'keyed-1')
    } else {
      // Let the initial lookup finish so removal races creation of the pending record.
      expect(await store.get('host-key|env-1')).toBeUndefined()
    }
    removal.abort()
    await store.remove('host-key|env-1')
    await expect(operation).rejects.toBe(removal.signal.reason)
    expect(await store.get('host-key|env-1')).toBeUndefined()
  }
)

describe('a migrated pairing whose code is already forgotten', () => {
  const pairing = { deviceToken: 'migrated:keyed-1', pairingRevision: 1 }

  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it('is refused without opening a socket once its key is gone', async () => {
    const store = createMemoryWebDeviceKeyStore()
    expect(await openWith(sourceFor({ store, ...pairing }))).toBe('device-revoked')
  })

  it('keeps signing in while its key is stored', async () => {
    const store = createMemoryWebDeviceKeyStore()
    await migrateOnce(store, 1)
    expect(await openWith(sourceFor({ store, ...pairing }))).toBe('device-key')
  })

  it('retries when the key store cannot be read, since the key may still exist', async () => {
    const store = {
      ...createMemoryWebDeviceKeyStore(),
      get: () => Promise.reject(new Error('IndexedDB open failed'))
    }
    expect(await openWith(sourceFor({ store, ...pairing }))).toBe('retry-later')
  })
})
