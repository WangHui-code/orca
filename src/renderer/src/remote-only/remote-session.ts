import { createStructuredAgentSessionOperationId } from '#shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import type { RpcSendParams } from '#shared/rpc-contract/rpc-send-params'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import { verifyRemotePairingRuntimeStatus } from '#shared/remote-runtime/pairing/remote-pairing-verification'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '#shared/agent-session/requests/structured-agent-session-send-mutation'

const methods = [
  'bots.list',
  'bots.chats',
  'bots.items.owner.list',
  'bots.items.owner.show',
  'bots.work.list',
  'session.tabs.list',
  'updater.getStatus',
  'agentSession.history',
  'agentSession.send',
  'worktree.list',
  'terminal.list',
  'terminal.read',
  'terminal.send',
  'settings.get'
] as const
type Method = (typeof methods)[number]

// Bind reads and writes to the same verified socket. A later host selection cannot retarget a send.
export function remoteSession(
  client: Pick<WebRuntimeClient, 'call' | 'connectionEpoch'> & {
    statusOwner?: Pick<NonNullable<WebRuntimeClient['statusOwner']>, 'read'>
  }
) {
  const epoch = client.connectionEpoch
  const runtimeId = client.statusOwner?.read().status?.runtimeId
  const current = () => {
    const snapshot = client.statusOwner?.read()
    if (
      client.connectionEpoch !== epoch ||
      snapshot?.verification !== 'verified' ||
      snapshot.transport !== 'ready' ||
      !snapshot.status ||
      snapshot.status.runtimeId !== runtimeId ||
      !verifyRemotePairingRuntimeStatus(snapshot.status).ok
    ) {
      throw new Error('Remote host disconnected. Reconnect to continue.')
    }
    return snapshot.status
  }
  async function call<M extends Method>(
    method: M,
    params: RpcSendParams<M>,
    signal?: AbortSignal
  ): Promise<RpcResultByMethod[M]> {
    if (!methods.includes(method)) {
      throw new Error('Unavailable in remote-only mode.')
    }
    current()
    const response = await client.call(method, params, {
      signal,
      beforeSend: current,
      totalTimeoutMs: 15_000
    })
    current()
    if (!response.ok) {
      throw new Error(response.error.message)
    }
    if (response._meta.runtimeId !== runtimeId) {
      throw new Error('The remote host changed. Reconnect to continue.')
    }
    return response.result as RpcResultByMethod[M]
  }
  return {
    call,
    status: current,
    async sendMessage(sessionId: string, expectedRuntimeFence: number, text: string) {
      const result = await call(
        'agentSession.send',
        remoteMessage(sessionId, expectedRuntimeFence, text)
      )
      if (!result.ok) {
        throw new Error(result.refusal.message)
      }
    }
  }
}

export function remoteMessage(sessionId: string, expectedRuntimeFence: number, text: string) {
  const { envelope, body } = structuredAgentSessionMessageSendMutation({
    sessionId,
    expectedRuntimeFence,
    body: structuredAgentSessionSendBody(text, []),
    clientOperationId: createStructuredAgentSessionOperationId(createNonSecureContextUuid)
  })
  return { envelope, body }
}

export type RemoteSession = ReturnType<typeof remoteSession>
