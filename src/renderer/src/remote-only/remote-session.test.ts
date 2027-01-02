import { expect, it } from 'vitest'
import {
  agentSessionOperationKey,
  evaluateAgentSessionOperation
} from '#shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import { remoteMessage, remoteSession } from './remote-session'
import { readPage } from './session-pages'
import { RemoteHosts } from './remote-hosts'
import { uncheckedRuntimeHostStatusSnapshot } from '#shared/remote-runtime/host-status/runtime-host-status'
import { RUNTIME_PROTOCOL_VERSION } from '#shared/remote-runtime/protocol/protocol-version'

const statusOwner = {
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
}

it('will not deliver a queued command after a connection changes, or forward a local capability', async () => {
  const client = {
    connectionEpoch: 1,
    statusOwner,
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
  for (const method of [
    'shell.openPath',
    'terminal.create',
    'settings.update',
    'worktree.create',
    'browser.open',
    'session.tabs.openFile',
    'bots.items.owner.status',
    'updater.check',
    'updater.download',
    'updater.install'
  ]) {
    await expect(Reflect.apply(session.call, undefined, [method, {}])).rejects.toThrow(
      'Unavailable in remote-only mode'
    )
  }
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

it('builds chat sends the host ledger admits once and replays on retry', () => {
  const { envelope } = remoteMessage('chat-a', 1, 'Hello')
  const request = {
    callerKey: 'web-a',
    operationId: envelope.clientOperationId,
    fingerprint: envelope.payloadFingerprint,
    now: Date.now()
  }
  const first = evaluateAgentSessionOperation({ ...request, rows: new Map() })
  expect(first.decision).toBe('admit')
  if (first.decision === 'admit') {
    const rows = new Map([
      [agentSessionOperationKey(request.callerKey, request.operationId), first.row]
    ])
    expect(evaluateAgentSessionOperation({ ...request, rows }).decision).toBe('replay')
  }
})

it('rejects late workspace results when the host reconnects during navigation', async () => {
  const client = {
    connectionEpoch: 1,
    statusOwner,
    async call() {
      client.connectionEpoch++
      return { id: '1', ok: true as const, result: { worktrees: [] }, _meta: { runtimeId: 'a' } }
    }
  }
  await expect(
    readPage(remoteSession(client), { kind: 'Workspaces' }, new AbortController().signal)
  ).rejects.toThrow('Remote host disconnected')
})

it('does not open an ambiguous handle hidden by the workspace filter or enable input after exit', async () => {
  const terminal = {
    worktreeId: 'a',
    title: 'build',
    handle: 'same',
    connected: true,
    writable: true,
    incarnationId: 'one'
  }
  const session = remoteSession({
    connectionEpoch: 1,
    statusOwner,
    async call(method) {
      const result =
        method === 'terminal.list'
          ? {
              terminals: [
                terminal,
                { ...terminal, worktreeId: 'b' },
                { ...terminal, handle: 'other' }
              ]
            }
          : { terminal: { handle: 'other', status: 'exited', tail: ['done'] } }
      return { id: '1', ok: true, result, _meta: { runtimeId: 'a' } }
    }
  })
  const signal = new AbortController().signal
  const { rows } = await readPage(session, { kind: 'Terminals', workspaceId: 'a' }, signal)
  expect(rows.map((row) => row.open)).toEqual([
    undefined,
    {
      kind: 'Terminal',
      title: 'build',
      handle: 'other',
      incarnation: 'one',
      writable: true
    }
  ])
  const page = rows[1].open!
  const output = await readPage(session, page, signal)
  expect(output.rows[0].detail).toBe('done')
  expect(output.send).toBeUndefined()
})

it('rejects another runtime’s response on an otherwise unchanged connection', async () => {
  const session = remoteSession({
    connectionEpoch: 1,
    statusOwner,
    async call() {
      return { id: '1', ok: true, result: { bots: [] }, _meta: { runtimeId: 'other' } }
    }
  })
  await expect(session.call('bots.list', undefined)).rejects.toThrow('The remote host changed')
})

it('never enables a writer from an incomplete host-wide terminal inventory', async () => {
  const session = remoteSession({
    connectionEpoch: 1,
    statusOwner,
    async call() {
      return {
        id: '1',
        ok: true,
        result: {
          truncated: true,
          terminals: [
            {
              handle: 'build',
              connected: true,
              writable: true,
              incarnationId: 'current',
              worktreePath: '/fixture'
            }
          ]
        },
        _meta: { runtimeId: 'a' }
      }
    }
  })
  const { rows } = await readPage(session, { kind: 'Terminals' }, new AbortController().signal)
  expect(rows[0].open).toMatchObject({ kind: 'Terminal', writable: false })
})

it('refuses a workspace snapshot that changed targets or lost chat authority', async () => {
  for (const snapshot of [
    { worktree: 'other' },
    { worktree: 'project', agentSessionsUnverifiable: true },
    { worktree: 'project', publicationEpoch: 'none' }
  ]) {
    const session = remoteSession({
      connectionEpoch: 1,
      statusOwner,
      async call() {
        return {
          id: '1',
          ok: true,
          result: { ...snapshot, tabs: [{ type: 'agent-session', sessionId: 'stray' }] },
          _meta: { runtimeId: 'a' }
        }
      }
    })
    await expect(
      readPage(
        session,
        { kind: 'Sessions', workspaceId: 'project', title: 'Project' },
        new AbortController().signal
      )
    ).rejects.toThrow('Workspace sessions are unavailable')
  }
})
