import type { RemoteSession } from './remote-session'
import { isTextBlock } from '#shared/native-chat/native-chat-types'

export type Page =
  | { kind: 'Bots'; forTasks?: boolean }
  | { kind: 'Workspaces' | 'Settings' }
  | { kind: 'Chats' | 'Tasks'; botId: string; title: string }
  | { kind: 'Terminals'; workspaceId?: string; title?: string }
  | { kind: 'Terminal'; handle: string; incarnation?: string; writable: boolean; title: string }
  | { kind: 'Chat'; sessionId: string; title: string }

type Row = { id: string; title: string; detail?: string | null; open?: Page }
export type Content = { rows: Row[]; truncated?: boolean; send?: (text: string) => Promise<void> }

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
  signal: AbortSignal
): Promise<Content> {
  const { call } = session
  switch (page.kind) {
    case 'Bots': {
      const { bots } = await call('bots.list', undefined, signal)
      return {
        rows: bots.map(({ id, name }) => ({
          id,
          title: name,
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
            detail: chat.lastSaid || chat.lastAsked,
            open: { kind: 'Chat', sessionId: chat.id, title }
          }
        })
      }
    }
    case 'Tasks': {
      const result = await call('bots.items.owner.list', { botId: page.botId }, signal)
      return {
        rows: result.items.map((item) => ({
          id: item.uid,
          title: `#${item.number} · ${item.title}`,
          detail: item.status,
          open: item.chat.gone
            ? undefined
            : { kind: 'Chat', sessionId: item.chat.id, title: item.title }
        })),
        truncated: !!result.nextClosedCursor
      }
    }
    case 'Chat': {
      const { page: history } = await call(
        'agentSession.history',
        {
          sessionId: page.sessionId,
          direction: 'tail',
          limit: 60
        },
        signal
      )
      if (history.sessionId !== page.sessionId) {
        throw new Error('The selected chat changed.')
      }
      const fence = history.fence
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
        truncated: history.hasOlder,
        send: fence ? (text) => session.sendMessage(page.sessionId, fence, text) : undefined
      }
    }
    case 'Workspaces': {
      const result = await call('worktree.list', { limit: 100 }, signal)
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
      const { settings } = await call('settings.get', undefined, signal)
      return {
        rows: [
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
