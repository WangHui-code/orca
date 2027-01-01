import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import { remoteSession, type RemoteSession } from './remote-session'
import { errorMessage } from '#shared/errors/error-message'
import { isTextBlock } from '#shared/native-chat/native-chat-types'

type Page =
  | { kind: 'Bots' | 'Workspaces' | 'Settings' }
  | { kind: 'Chats' | 'Tasks'; botId: string; title: string }
  | { kind: 'Terminals'; workspaceId?: string; title?: string }
  | { kind: 'Terminal'; handle: string; incarnation?: string; writable: boolean; title: string }
  | { kind: 'Chat'; sessionId: string; title: string }

type Row = { id: string; title: string; detail?: string | null; open?: Page }
type Content = { rows: Row[]; truncated?: boolean; send?: (text: string) => Promise<void> }

const rowsPerPage = 100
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

async function readPage(session: RemoteSession, page: Page, signal: AbortSignal): Promise<Content> {
  const { call } = session
  switch (page.kind) {
    case 'Bots': {
      const { bots } = await call('bots.list', undefined, signal)
      return {
        rows: bots.map(({ id, name }) => ({
          id,
          title: name,
          open: { kind: 'Chats', botId: id, title: name }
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
          open: { kind: 'Terminals', workspaceId: id, title: displayName }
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
      return {
        rows: result.terminals
          .filter((term) => !page.workspaceId || term.worktreeId === page.workspaceId)
          .map((term) => {
            const title = term.paneTitle || term.title || term.handle
            const writable =
              term.connected &&
              term.writable &&
              !!term.incarnationId &&
              (term.verdict === undefined || term.verdict === 'live')
            return {
              id: term.handle,
              title,
              detail: `${writable ? 'Writable' : 'Read only'} · ${term.worktreePath}`,
              open: {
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

const tabs = ['Bots', 'Workspaces', 'Terminals', 'Settings'] as const

export function HostSessions({ client }: { client: WebRuntimeClient }): React.JSX.Element {
  const session = useMemo(() => remoteSession(client), [client])
  const [path, setPath] = useState<Page[]>([{ kind: 'Bots' }])
  const page = path.at(-1)!
  const [content, setContent] = useState<Content>()
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void readPage(session, page, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setContent(result)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(err))
        }
      })
    return () => controller.abort()
  }, [session, page, revision])

  function navigate(next: Page[]): void {
    setContent(undefined)
    setOffset(0)
    setError('')
    if (next !== path) {
      setDraft('')
    }
    setPath(next)
    setRevision((n) => n + 1)
  }

  async function send(): Promise<void> {
    if (!content?.send || sending || !draft.trim()) {
      return
    }
    setSending(true)
    try {
      await content.send(draft)
      setDraft('')
      navigate(path)
    } catch (err) {
      setError(`${errorMessage(err)} Check the remote session before trying again.`)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-5">
      <nav aria-label="Remote sessions" className="flex flex-wrap items-center gap-1">
        {tabs.map((tab) => (
          <Button
            key={tab}
            variant={path[0]?.kind === tab ? 'secondary' : 'ghost'}
            size="sm"
            disabled={sending}
            onClick={() => navigate([{ kind: tab }])}
          >
            {tab}
          </Button>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={sending}
          onClick={() => navigate(path)}
        >
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      </nav>
      <div className="flex items-center gap-2">
        {path.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => navigate(path.slice(0, -1))}
          >
            <ArrowLeft />
            Back
          </Button>
        )}
        <h3 className="truncate font-semibold">
          {'title' in page && page.title ? `${page.title} · ` : ''}
          {page.kind}
        </h3>
        {(page.kind === 'Chats' || page.kind === 'Tasks') && (
          <Button
            variant="outline"
            size="sm"
            disabled={sending}
            onClick={() =>
              navigate([
                ...path.slice(0, -1),
                { ...page, kind: page.kind === 'Chats' ? 'Tasks' : 'Chats' }
              ])
            }
          >
            {page.kind === 'Chats' ? 'Tasks' : 'Chats'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="break-words text-destructive">
          {error}
        </p>
      )}
      {content && content.rows.length > rowsPerPage && (
        <nav aria-label="Result pages" className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(offset - rowsPerPage)}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground">
            {offset + 1}–{Math.min(offset + rowsPerPage, content.rows.length)} of{' '}
            {content.rows.length}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={offset + rowsPerPage >= content.rows.length}
            onClick={() => setOffset(offset + rowsPerPage)}
          >
            Next
          </Button>
        </nav>
      )}
      <div key={offset} className="scrollbar-sleek min-h-0 flex-1 overflow-auto">
        {!content && !error && (
          <p role="status" className="text-muted-foreground">
            Loading…
          </p>
        )}
        {content?.truncated && (
          <p className="mb-2 text-xs text-muted-foreground">
            Showing a partial result from this host.
          </p>
        )}
        {content?.rows.length === 0 && (
          <p className="text-muted-foreground">No entries on this host.</p>
        )}
        {content?.rows.slice(offset, offset + rowsPerPage).map(({ id, title, detail, open }) =>
          open ? (
            <Button
              key={id}
              variant="ghost"
              className="h-auto w-full justify-start py-3 text-left"
              onClick={() => navigate([...path, open])}
            >
              <span className="min-w-0">
                <span className="block truncate">{title}</span>
                {detail && (
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {detail}
                  </span>
                )}
              </span>
            </Button>
          ) : (
            <div key={id} className="border-b border-border py-3">
              <p className="text-xs font-medium text-muted-foreground">{title}</p>
              <p
                className={
                  page.kind === 'Terminal'
                    ? 'mt-1 whitespace-pre font-mono text-xs'
                    : 'mt-1 whitespace-pre-wrap break-words'
                }
              >
                {detail}
              </p>
            </div>
          )
        )}
      </div>
      {content?.send ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <Input
            aria-label="Remote input"
            placeholder={
              page.kind === 'Terminal'
                ? 'Send a line to this remote terminal'
                : 'Message this remote chat'
            }
            disabled={sending}
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" disabled={sending || !draft.trim()}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </form>
      ) : (
        content &&
        (page.kind === 'Chat' || page.kind === 'Terminal') && (
          <p className="text-xs text-muted-foreground">
            Read only. The host did not provide a writable session.
          </p>
        )
      )}
    </div>
  )
}
