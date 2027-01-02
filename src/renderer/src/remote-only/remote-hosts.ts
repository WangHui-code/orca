import { isRemoteOnlyEndpoint } from '#shared/remote-runtime/pairing/remote-only-endpoint'
import {
  getPreferredWebRuntimeConnection,
  type StoredWebRuntimeEnvironment
} from '../web/pairing/web-runtime-environment'
import { MIGRATED_DEVICE_TOKEN_PREFIX } from '../web/runtime/security/web-runtime-credential-source'
import {
  webRuntimeCredentialFor,
  forgetWebRuntimeCredential
} from '../web/runtime/client/web-runtime-credentials'
import { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import type { RuntimeHostStatusSnapshot } from '#shared/remote-runtime/host-status/runtime-host-status'

const storageKey = 'orca.remote.hosts.v1'
type Host = StoredWebRuntimeEnvironment

function validHost(host: Host): boolean {
  const endpoint = host?.endpoints?.[0]
  return (
    typeof host?.id === 'string' &&
    host.id.startsWith('web-') &&
    typeof host.name === 'string' &&
    Number.isSafeInteger(host.createdAt) &&
    Array.isArray(host.endpoints) &&
    host.endpoints.length === 1 &&
    !!endpoint &&
    typeof endpoint.publicKeyB64 === 'string' &&
    typeof endpoint.deviceToken === 'string' &&
    typeof endpoint.endpoint === 'string' &&
    isRemoteOnlyEndpoint(endpoint.endpoint)
  )
}

function durable(host: Host): boolean {
  return (
    !host.sessionOnly && host.endpoints[0]!.deviceToken.startsWith(MIGRATED_DEVICE_TOKEN_PREFIX)
  )
}

export class RemoteHosts {
  private readonly hosts = new Map<string, Host>()
  private active?: WebRuntimeClient

  constructor(
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'>,
    private readonly changed: () => void
  ) {
    const raw = storage.getItem(storageKey)
    if (!raw) {
      return
    }
    try {
      const saved: unknown = JSON.parse(raw)
      if (Array.isArray(saved)) {
        for (const host of saved) {
          if (validHost(host) && durable(host)) {
            this.hosts.set(host.id, host)
          }
        }
      }
    } catch {
      // A corrupt catalog must still let the user pair again.
    }
  }

  list() {
    return Array.from(this.hosts.values(), (host) => ({
      id: host.id,
      name: host.name,
      address: new URL(host.endpoints[0]!.endpoint).host,
      saved: durable(host)
    }))
  }

  add(host: Host): void {
    if (!validHost(host) || this.hosts.has(host.id) || durable(host)) {
      throw new Error('Invalid remote host.')
    }
    this.hosts.set(host.id, host)
    this.changed()
  }

  rename(id: string, name: string): void {
    const host = this.hosts.get(id)
    const trimmed = name.trim()
    if (!host || !trimmed || trimmed.length > 100) {
      throw new Error('Choose a server name of up to 100 characters.')
    }
    this.hosts.set(id, { ...host, name: trimmed })
    try {
      this.persist()
    } catch (error) {
      this.hosts.set(id, host)
      throw error
    }
  }

  async forget(id: string): Promise<void> {
    const host = this.hosts.get(id)
    if (!host) {
      return
    }
    this.hosts.delete(id)
    this.persist()
    await forgetWebRuntimeCredential(host)
  }

  private persist(): void {
    // Until key registration succeeds a pairing stays in memory, even for legacy hosts.
    this.storage.setItem(storageKey, JSON.stringify([...this.hosts.values()].filter(durable)))
    this.changed()
  }

  disconnect(): void {
    const old = this.active
    this.active = undefined
    old?.close()
  }

  connect(id: string, publish: (status: RuntimeHostStatusSnapshot) => void): WebRuntimeClient {
    const host = this.hosts.get(id)
    if (!host) {
      throw new Error('Select a paired remote host.')
    }
    this.disconnect()
    const client = new WebRuntimeClient(getPreferredWebRuntimeConnection(host), {
      credential: webRuntimeCredentialFor(host, {
        forgetStoredToken: (deviceId) => {
          const current = this.hosts.get(id)
          if (!current) {
            return
          }
          this.hosts.set(id, {
            ...current,
            endpoints: current.endpoints.map((endpoint) => ({
              ...endpoint,
              deviceToken: `${MIGRATED_DEVICE_TOKEN_PREFIX}${deviceId}`
            }))
          })
          this.persist()
        },
        forgetPairing: () => {
          this.hosts.delete(id)
          this.persist()
        }
      }),
      allowKeyMigration: true,
      status: {
        environmentId: id,
        pairingRevision: host.pairingRevision ?? host.createdAt,
        publish: (snapshot) => {
          queueMicrotask(() => {
            if (this.active === client) {
              publish(snapshot)
            }
          })
        },
        verified: () => {}
      }
    })
    this.active = client
    return client
  }
}
