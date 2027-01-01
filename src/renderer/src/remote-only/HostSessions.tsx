import { useEffect, useMemo, useState } from 'react'
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Folder,
  ListTodo,
  MessageSquare,
  RefreshCw,
  SquareTerminal
} from 'lucide-react'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { WORKTREE_CARD_SURFACE_CLASS_NAME } from '@/components/sidebar/workspace-card/surface/worktree-card-frame-geometry'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import { remoteSession } from './remote-session'
import { readPage, type Content, type Page } from './session-pages'
import { errorMessage } from '#shared/errors/error-message'

const rowsPerPage = 100
const bots: Page = { kind: 'Bots' }
const workspaces: Page = { kind: 'Workspaces' }

type Navigation = { client: WebRuntimeClient; onOpen: (page: Page) => void }

function usePage(client: WebRuntimeClient, page: Page) {
  const session = useMemo(() => remoteSession(client), [client])
  const [content, setContent] = useState<Content>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [offset, setOffset] = useState(0)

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

  function refresh(): void {
    setContent(undefined)
    setOffset(0)
    setError('')
    setRevision((n) => n + 1)
  }
  const count = content?.rows.length ?? 0
  const notices = (
    <>
      {error && (
        <p role="alert" className="wrap-anywhere py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {!content && !error && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          Loading…
        </p>
      )}
      {content?.truncated && (
        <p className="py-2 text-xs text-muted-foreground">
          Showing a partial result from this host.
        </p>
      )}
      {content && !count && (
        <p className="py-2 text-xs text-muted-foreground">No entries on this host.</p>
      )}
    </>
  )
  const pagination = count > rowsPerPage && (
    <nav
      aria-label={`${page.kind} pages`}
      className="flex flex-wrap items-center gap-1 py-1 text-2xs text-muted-foreground"
    >
      <Button
        size="xs"
        variant="ghost"
        disabled={!offset}
        onClick={() => setOffset(offset - rowsPerPage)}
      >
        Previous
      </Button>
      <span className="tabular-nums">
        {offset + 1}–{Math.min(offset + rowsPerPage, count)} of {count}
      </span>
      <Button
        size="xs"
        variant="ghost"
        disabled={offset + rowsPerPage >= count}
        onClick={() => setOffset(offset + rowsPerPage)}
      >
        Next
      </Button>
    </nav>
  )
  return {
    content,
    refresh,
    setError,
    notices,
    pagination,
    offset,
    rows: content?.rows.slice(offset, offset + rowsPerPage)
  }
}

type ListProps = Navigation & { botId?: string; workspaceId?: string; disabled: boolean }

export function WorkspaceList(props: ListProps): React.JSX.Element {
  return (
    <nav
      aria-label="Remote sessions"
      className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-auto py-2 pl-1"
    >
      <Button
        variant="ghost-inset"
        size="sm"
        className="ml-1 w-[calc(100%-0.25rem)] justify-start text-[13px]"
        disabled={props.disabled}
        onClick={() => props.onOpen({ kind: 'Terminals' })}
      >
        <SquareTerminal />
        All terminals
      </Button>
      <SidebarSection {...props} page={bots} />
      <SidebarSection {...props} page={workspaces} />
    </nav>
  )
}

function SidebarSection({
  client,
  page,
  botId,
  workspaceId,
  disabled,
  onOpen
}: ListProps & { page: Page }): React.JSX.Element {
  const [expanded, setExpanded] = useState(true)
  const { refresh, notices, pagination, rows } = usePage(client, page)
  const Icon = page.kind === 'Bots' ? Bot : Folder
  const selected = page.kind === 'Bots' ? botId : workspaceId
  return (
    <section className="mt-3">
      <div className="flex items-center gap-1 pl-1.5 text-muted-foreground">
        <button
          className="flex h-7 flex-1 items-center gap-1 text-xs font-medium hover:text-foreground"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          {page.kind}
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost-inset"
              aria-label={`Refresh ${page.kind}`}
              onClick={refresh}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            Refresh {page.kind.toLowerCase()}
          </TooltipContent>
        </Tooltip>
      </div>
      {expanded && (
        <div className="flex flex-col">
          <div className="pl-3">
            {notices}
            {pagination}
          </div>
          {rows?.map(({ id, title, detail, open }) => (
            <button
              key={id}
              disabled={disabled || !open}
              onClick={() => open && onOpen(open)}
              aria-current={selected === id ? 'page' : undefined}
              data-current={selected === id}
              data-worktree-card-surface=""
              data-worktree-card-v2=""
              data-worktree-card-active={selected === id ? 'primary' : undefined}
              className={cn(
                WORKTREE_CARD_SURFACE_CLASS_NAME,
                'flex items-center gap-2 py-1.5 pl-2.5 text-left text-[13px] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-worktree-sidebar-ring',
                selected !== id && 'worktree-sidebar-card-hover'
              )}
            >
              <Icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{title}</span>
                {detail && (
                  <span className="block truncate font-mono text-2xs text-muted-foreground">
                    {detail}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export function SessionView({
  client,
  page,
  onOpen,
  sending,
  setSending
}: Navigation & {
  page: Page
  sending: boolean
  setSending: (value: boolean) => void
}): React.JSX.Element {
  const { content, refresh, setError, notices, pagination, rows, offset } = usePage(client, page)
  const [draft, setDraft] = useState('')
  const chat = page.kind === 'Chat'
  const terminal = page.kind === 'Terminal'
  const settings = page.kind === 'Settings'
  const title =
    'title' in page && page.title
      ? page.title
      : page.kind === 'Bots'
        ? 'Tasks by bot'
        : settings
          ? 'Host settings'
          : page.kind

  async function send(): Promise<void> {
    if (!content?.send || sending || !draft.trim()) {
      return
    }
    setSending(true)
    try {
      await content.send(draft)
      setDraft('')
      refresh()
    } catch (err) {
      setError(`${errorMessage(err)} Check the remote session before trying again.`)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <div className="tab-group-canvas flex h-(--app-header-height) shrink-0 items-center gap-1 border-b border-sidebar-border px-2 text-xs">
        <h2 className="mr-auto min-w-0 truncate px-1.5 font-medium">{title}</h2>
        {(page.kind === 'Chats' || page.kind === 'Tasks') &&
          (['Chats', 'Tasks'] as const).map((kind) => (
            <Button
              key={kind}
              size="xs"
              variant="ghost"
              className="h-pill aria-current:bg-(--tab-active)"
              aria-current={page.kind === kind ? 'page' : undefined}
              onClick={() => onOpen({ ...page, kind })}
            >
              {kind === 'Chats' ? (
                <MessageSquare className="size-3.5" />
              ) : (
                <ListTodo className="size-3.5" />
              )}
              {kind}
            </Button>
          ))}
        <Button variant="ghost" size="xs" disabled={sending} onClick={refresh}>
          <RefreshCw className="size-3.5" />
          Refresh
        </Button>
      </div>
      {pagination && <div className="px-3">{pagination}</div>}
      <div
        key={offset}
        className={cn(
          'scrollbar-sleek min-h-0 flex-1 overflow-auto',
          settings && 'settings-view-shell'
        )}
      >
        <div
          className={cn(
            'p-3',
            chat && 'mx-auto max-w-3xl space-y-4 px-6 py-5',
            settings && 'mx-auto max-w-[784px] px-8 py-7'
          )}
        >
          {notices}
          {settings && rows ? (
            <SettingsGroup title="Remote host" description="Read only. Make changes on the host.">
              {rows.map((row) => (
                <div
                  data-settings-row=""
                  key={row.id}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>{row.title}</span>
                  <span className="wrap-anywhere text-settings-detail text-muted-foreground">
                    {row.detail}
                  </span>
                </div>
              ))}
            </SettingsGroup>
          ) : terminal ? (
            <pre className="w-max min-w-full select-text font-mono text-xs">
              {rows?.[0]?.detail}
            </pre>
          ) : chat ? (
            rows?.map((row) => (
              <article
                key={row.id}
                className={cn(
                  'select-text wrap-anywhere whitespace-pre-wrap text-chat-foreground',
                  row.title === 'user' &&
                    'ml-auto w-fit max-w-[85%] rounded-xl bg-muted px-4 py-2 text-foreground'
                )}
              >
                <span className="sr-only">{row.title} </span>
                {row.detail}
              </article>
            ))
          ) : (
            rows?.map(({ id, title, detail, open }) => (
              <Button
                key={id}
                variant="ghost-inset"
                disabled={!open}
                onClick={() => open && onOpen(open)}
                className="h-auto w-full justify-start gap-3 py-2 text-left text-[13px] disabled:opacity-100"
              >
                {page.kind === 'Terminals' ? (
                  <SquareTerminal />
                ) : page.kind === 'Tasks' ? (
                  <ListTodo />
                ) : page.kind === 'Bots' ? (
                  <Bot />
                ) : (
                  <MessageSquare />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{title}</span>
                  {detail && (
                    <span
                      className={cn(
                        'block truncate text-xs font-normal text-muted-foreground',
                        page.kind === 'Terminals' && 'font-mono'
                      )}
                    >
                      {detail}
                    </span>
                  )}
                </span>
                {open && <ChevronRight className="size-3.5 text-muted-foreground" />}
              </Button>
            ))
          )}
        </div>
      </div>
      {content?.send ? (
        <form
          className={cn('flex gap-2 p-3', chat && 'mx-auto w-full max-w-3xl px-6 pb-5')}
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <Input
            aria-label="Remote input"
            placeholder={
              terminal ? 'Send a line to this remote terminal' : 'Message this remote chat'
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
        (chat || terminal) && (
          <p className="p-3 text-xs text-muted-foreground">
            Read only. The host did not provide a writable session.
          </p>
        )
      )}
    </>
  )
}
