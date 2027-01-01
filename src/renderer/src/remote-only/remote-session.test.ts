import { expect, it } from 'vitest'
import { remoteSession } from './remote-session'
import { RemoteHosts } from './remote-hosts'
import { uncheckedRuntimeHostStatusSnapshot } from '#shared/remote-runtime/host-status/runtime-host-status'
import { RUNTIME_PROTOCOL_VERSION } from '#shared/remote-runtime/protocol/protocol-version'

it('will not deliver a queued command after a connection changes, or forward a local capability', async () => {
  const client = {
    connectionEpoch: 1,
    statusOwner: {
      read: () => ({
        ...uncheckedRuntimeHostStatusSnapshot({ environmentId: 'web-a', pairingRevision: 1 }, 1),
        verification: 'verified' as const,
        transport: 'ready' as const,
        status: {
          runtimeId: 'a',
          rendererGraphEpoch: 0,
          graphStatus: 'ready' as const,
          authoritativeWindowId: null,
          liveTabCount: 1,
          liveLeafCount: 1,
          runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION
        }
      })
    },
    async call(
      _method: string,
      _params: unknown,
      options?: { beforeSend?: () => void }
    ): Promise<never> {
      client.connectionEpoch++
      options?.beforeSend?.()
      throw new Error('Delivered to the wrong runtime')
    }
  }
  const session = remoteSession(client)
  await expect(Reflect.apply(session.call, undefined, ['shell.openPath', {}])).rejects.toThrow(
    'Unavailable in remote-only mode'
  )
  await expect(session.call('terminal.send', { terminal: 'tty', text: 'fixture' })).rejects.toThrow(
    'Remote host disconnected'
  )
  expect(client.connectionEpoch).toBe(2)
})

it('never routes local or unknown host ids, including from a tampered saved pairing', () => {
  const stored = {
    id: 'web-bad',
    name: 'bad',
    createdAt: 1,
    endpoints: [
      {
        endpoint: 'ws://127.1',
        publicKeyB64: 'fixture',
        deviceToken: 'migrated:fixture'
      }
    ]
  }
  const catalog = new RemoteHosts(
    { getItem: () => JSON.stringify([stored]), setItem: () => {} },
    () => {}
  )
  expect(catalog.list()).toEqual([])
  expect(() => catalog.connect('local', () => {})).toThrow('Select a paired remote host')
  expect(() => catalog.connect('web-bad', () => {})).toThrow('Select a paired remote host')
})
