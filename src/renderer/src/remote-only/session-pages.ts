import type { RemoteSession } from './remote-session'
import { isTextBlock } from '#shared/native-chat/native-chat-types'
import { hostSnapshotAffirmsAgentSessions } from '#shared/remote-runtime/session-graph/host-session-snapshot-authority'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { REMOTE_SERVER_UPDATE_CAPABILITY } from '#shared/remote-runtime/host-catalog/remote-server-update'
import type { UpdateStatus } from '#shared/updater/update-status-types'
import type { AgentJournalCursor } from '#shared/agent-session/journal/agent-session-journal-identity'

export type Page =
  | { kind: 'Bots'; forTasks?: boolean }
  | { kind: 'Workspaces' | 'Settings' }
  | { kind: 'Chats' | 'Tasks' | 'Workers'; botId: string; title: string }
  | { kind: 'Task'; botId: string; uid: string; title: string }
  | { kind: 'Sessions'; workspaceId: string; title: string }
  | { kind: 'Terminals'; workspaceId?: string; title?: string }
  | { kind: 'Terminal'; handle: string; incarnation?: string; writable: boolean; title: string }
  | { kind: 'Chat'; sessionId: string; title: string; readOnly?: boolean }

type Row = { id: string; title: string; detail?: string | null; open?: Page }
export type PageCursor =
  | { kind: 'Chat'; before: AgentJournalCursor }
  | { kind: 'Tasks'; closedCursor: string }
export type Content = {
  rows: Row[]
  truncated?: boolean
  older?: PageCursor
  send?: (text: string) => Promise<void>
}

function updateDescription(status: UpdateStatus): string {
  switch (status.state) {
    case 'available':
      return `Update available · ${status.version}`
    case 'downloaded':
      return `${status.installing ? 'Installing' : 'Downloaded'} · ${status.version}`
    case 'downloading':
      return `Downloading · ${status.version}`
    case 'checking':
      return 'Checking for updates'
    case 'not-available':
      if (status.delayedUpdate) {
        return `Delayed · ${status.delayedUpdate.version}`
      }
      if (status.unsupportedSystemUpdate) {
        return `System update required · ${status.unsupportedSystemUpdate.version}`
      }
      return 'No update offered'
    case 'error':
      return 'Update failed on host'
    default:
      return 'No recent check reported'
  }
}

async function updateSummary(session: RemoteSession, signal: AbortSignal): Promise<string> {
  const host = session.status()
  if (!host.capabilities?.includes(REMOTE_SERVER_UPDATE_CAPABILITY)) {
    return 'Not reported by this host'
  }
  try {
    const snapshot = await session.call('updater.getStatus', undefined, signal)
    if (snapshot.runtimeId === host.runtimeId) {
      return updateDescription(snapshot.status)
    }
  } catch {
    // Optional on mixed-version hosts. Never mask a connection change.
    session.status()
    signal.throwIfAborted()
  }
  return 'Update status unavailable'
}

const terminalLines = 120
const terminalCharacters = 64 * 1024

function terminalSnapshot(tail: string[]): { text: string; truncated: boolean } {
  const lines: string[] = []
  let remaining = terminalCharacters
  for (let i = tail.length - 1; i >= 0 && lines.length < terminalLines; i--) {
    const line = tail[i]
    if (remaining < 0) {
      break
    }
    if (line.length > remaining) {
      // Copy the suffix so a single oversized line cannot keep the whole string alive.
      const suffix = line.slice(line.length - remaining).replace(/^[\uDC00-\uDFFF]/, '')
      lines.push(structuredClone(suffix))
      return { text: lines.toReversed().join('\n'), truncated: true }
    }
    lines.push(line)
    remaining -= line.length + 1
  }
  return { text: lines.toReversed().join('\n'), truncated: lines.length < tail.length }
}

export async function readPage(
  session: RemoteSession,
  page: Page,
  signal: AbortSignal,
  cursor?: PageCursor
): Promise<Content> {
  const { call } = session
  switch (page.kind) {
    case 'Bots': {
      const { bots, needsYou } = await call('bots.list', undefined, signal)
      return {
        rows: bots.map(({ id, name, paused, deleting }) => ({
          id,
          title: name,
          detail: [
            deleting ? 'Deleting' : paused ? 'Paused' : '',
            needsYou?.[id] ? `Needs you · ${needsYou[id]}` : ''
          ]
            .filter(Boolean)
            .join(' · '),
          open: { kind: page.forTasks ? 'Tasks' : 'Chats', botId: id, title: name }
        }))
      }
    }
    case 'Chats': {
      const { chats } = await call(
        'bots.chats',
        { botId: page.botId, excludeWorkers: true },
        signal
      )
      return {
        rows: chats.map((chat) => {
          const title = chat.title || (chat.home ? 'Home chat' : 'Untitled chat')
          return {
            id: chat.id,
            title,
            detail: [
              chat.home && chat.title ? 'Home chat' : '',
              chat.closed ? 'Closed' : '',
              chat.lastSaid || chat.lastAsked
            ]
              .filter(Boolean)
              .join(' · '),
            open: { kind: 'Chat', sessionId: chat.id, title, readOnly: chat.closed }
          }
        })
      }
    }
    case 'Workers': {
      const { items } = await call('bots.work.list', { botId: page.botId }, signal)
      return {
        rows: items.map((worker) => ({
          id: worker.id,
          title: worker.title,
          detail: [
            worker.idle
              ? 'Idle'
              : worker.state === 'unverifiable'
                ? 'Out of contact'
                : worker.state || 'Status unknown',
            worker.agent,
            worker.workspace,
            worker.server,
            worker.pr && `PR #${worker.pr.number}`,
            worker.state === 'working' && worker.progressNote
          ]
            .filter(Boolean)
            .join(' · ')
        }))
      }
    }
    case 'Tasks': {
      const closedCursor = cursor?.kind === 'Tasks' ? cursor.closedCursor : undefined
      const result = await call(
        'bots.items.owner.list',
        {
          botId: page.botId,
          summary: true,
          ...(closedCursor && { closedCursor, closedOnly: true })
        },
        signal
      )
      const items = closedCursor
        ? result.items.filter((item) => item.status === 'done' || item.status === 'canceled')
        : result.items
      return {
        rows: items.map((item) => {
          const title = `#${item.number} · ${item.title}`
          return {
            id: item.uid,
            title,
            detail: [
              item.status.replaceAll('_', ' '),
              item.question?.text || item.wait?.text || item.descriptionSnippet
            ]
              .filter(Boolean)
              .join(' · '),
            open: { kind: 'Task', uid: item.uid, botId: page.botId, title }
          }
        }),
        older:
          result.nextClosedCursor && result.nextClosedCursor !== closedCursor
            ? { kind: 'Tasks', closedCursor: result.nextClosedCursor }
            : undefined
      }
    }
    case 'Task': {
      const { item } = await call(
        'bots.items.owner.show',
        { botId: page.botId, item: page.uid, newest: true },
        signal
      )
      if (!item || item.uid !== page.uid || item.owner.botId !== page.botId) {
        throw new Error('The selected task changed.')
      }
      const rows: Row[] = [
        { id: 'status', title: 'Status', detail: item.status.replaceAll('_', ' ') }
      ]
      for (const [title, detail] of [
        ['Description', item.description],
        ['Done means', item.doneMeans],
        ['Needs you', item.question?.text],
        ['Waiting for', item.wait?.text],
        ['Closing note', item.closeNote]
      ] as const) {
        if (detail) {
          rows.push({ id: title, title, detail })
        }
      }
      if (item.chat.id && !item.chat.gone) {
        rows.push({
          id: 'chat',
          title: 'Open chat',
          detail: item.chat.title,
          open: { kind: 'Chat', sessionId: item.chat.id, title: item.chat.title || item.title }
        })
      }
      return { rows }
    }
    case 'Chat': {
      const before = cursor?.kind === 'Chat' ? cursor.before : undefined
      const { page: history, ok } = await call(
        'agentSession.history',
        {
          sessionId: page.sessionId,
          ...(before
            ? { direction: 'before' as const, cursor: before }
            : { direction: 'tail' as const }),
          limit: 60
        },
        signal
      )
      if (history.sessionId !== page.sessionId) {
        throw new Error('The selected chat changed.')
      }
      if (before && (!ok || history.epoch !== before.epoch)) {
        throw new Error('Chat history changed. Return to the latest messages.')
      }
      const oldest = history.window?.oldest
      const older =
        history.hasOlder &&
        oldest &&
        oldest.epoch === history.epoch &&
        oldest.sequence > 0 &&
        (!before || oldest.sequence < before.sequence)
          ? { kind: 'Chat' as const, before: oldest }
          : undefined
      const fence = !page.readOnly && !before && ok && history.fence
      return {
        rows: history.items.flatMap(({ itemId, body }) => {
          if (body.kind !== 'message') {
            return []
          }
          const text = body.blocks
            .filter(isTextBlock)
            .map((block) => block.text)
            .join('\n')
          return [{ id: itemId, title: body.role, detail: text || 'Non-text message' }]
        }),
        older,
        truncated: history.hasOlder && !older,
        send: fence ? (text) => session.sendMessage(page.sessionId, fence, text) : undefined
      }
    }
    case 'Sessions': {
      const snapshot = await call(
        'session.tabs.list',
        { worktree: toRuntimeWorktreeSelector(page.workspaceId) },
        signal
      )
      if (
        snapshot.worktree !== page.workspaceId ||
        'removed' in snapshot ||
        !hostSnapshotAffirmsAgentSessions(snapshot)
      ) {
        throw new Error(
          'Workspace sessions are unavailable. Refresh the workspace list and try again.'
        )
      }
      return {
        rows: snapshot.tabs.flatMap((tab) => {
          if (
            tab.type !== 'agent-session' ||
            !tab.sessionId ||
            snapshot.chatsTakenBack?.includes(tab.sessionId)
          ) {
            return []
          }
          const title = tab.title || 'Untitled chat'
          return [
            {
              id: tab.id,
              title,
              detail: [tab.agent, tab.chatStatus?.state, tab.viewerOnly && 'Read only']
                .filter(Boolean)
                .join(' · '),
              open: {
                kind: 'Chat' as const,
                title,
                sessionId: tab.sessionId,
                readOnly: tab.viewerOnly
              }
            }
          ]
        })
      }
    }
    case 'Workspaces': {
      const result = await call('worktree.list', { limit: 1000 }, signal)
      return {
        rows: result.worktrees.map(({ id, displayName, git }) => ({
          id,
          title: displayName || git.path,
          detail: git.branch || git.path,
          open: { kind: 'Terminals', workspaceId: id, title: displayName || git.path }
        })),
        truncated: result.truncated
      }
    }
    case 'Terminals': {
      const result = await call(
        'terminal.list',
        {
          limit: 1000,
          includeVisualLayouts: false,
          includePreview: false
        },
        signal
      )
      // A handle must identify one target on the entire host, even in a filtered workspace.
      const handles = new Set<string>()
      const ambiguous = new Set<string>()
      for (const { handle } of result.terminals) {
        if (handles.has(handle)) {
          ambiguous.add(handle)
        }
        handles.add(handle)
      }
      return {
        rows: result.terminals
          .filter((term) => !page.workspaceId || term.worktreeId === page.workspaceId)
          .map((term, index) => {
            const title = term.paneTitle || term.title || term.handle
            const unique = !!term.handle && !ambiguous.has(term.handle)
            const writable =
              unique &&
              !result.truncated &&
              term.connected &&
              term.writable &&
              !!term.incarnationId &&
              (term.verdict === undefined || term.verdict === 'live')
            return {
              id: JSON.stringify([term.handle, index]),
              title,
              detail: `${writable ? 'Writable' : 'Read only'} · ${term.worktreePath}`,
              open: !unique
                ? undefined
                : {
                    kind: 'Terminal',
                    title,
                    handle: term.handle,
                    incarnation: term.incarnationId ?? undefined,
                    writable
                  }
            }
          }),
        truncated: result.truncated
      }
    }
    case 'Terminal': {
      const target = { terminal: page.handle, expectedIncarnationId: page.incarnation }
      const { terminal } = await call('terminal.read', { ...target, limit: terminalLines }, signal)
      if (terminal.handle !== page.handle) {
        throw new Error('The selected terminal changed.')
      }
      const snapshot = terminalSnapshot(terminal.tail)
      return {
        rows: [{ id: page.handle, title: 'Recent output', detail: snapshot.text }],
        truncated: terminal.truncated || snapshot.truncated,
        send:
          page.writable && page.incarnation && terminal.status === 'running'
            ? async (text) => {
                const { send } = await call('terminal.send', {
                  ...target,
                  text,
                  enter: true,
                  requireWriteSettlement: true
                })
                if (!send.accepted) {
                  throw new Error('The host did not accept this input.')
                }
              }
            : undefined
      }
    }
    case 'Settings': {
      const [{ settings }, updates] = await Promise.all([
        call('settings.get', undefined, signal),
        updateSummary(session, signal)
      ])
      const host = session.status()
      return {
        rows: [
          { id: 'version', title: 'Orca version', detail: host.appVersion || 'Not reported' },
          { id: 'updates', title: 'Host updates', detail: updates },
          { id: 'platform', title: 'Platform', detail: host.hostPlatform || 'Not reported' },
          { id: 'graph', title: 'Workspace status', detail: host.graphStatus },
          { id: 'tabs', title: 'Live tabs', detail: String(host.liveTabCount) },
          { id: 'name', title: 'Host name', detail: settings.machineName || 'Not set' },
          {
            id: 'agent',
            title: 'Default agent',
            detail: settings.defaultTuiAgent || 'Not reported'
          },
          {
            id: 'bots',
            title: 'Bots',
            detail:
              settings.botsEnabled === undefined
                ? 'Not reported'
                : settings.botsEnabled
                  ? 'Enabled'
                  : 'Disabled'
          }
        ]
      }
    }
  }
}
