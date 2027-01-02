import { useState } from 'react'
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
import { usePage } from './use-page'
import type { Page } from './session-pages'
import { errorMessage } from '#shared/errors/error-message'

const bots: Page = { kind: 'Bots' }
const workspaces: Page = { kind: 'Workspaces' }

type Navigation = { client: WebRuntimeClient; onOpen: (page: Page) => void }

type ListProps = Navigation & { botId?: string; workspaceId?: string; disabled: boolean }

export function WorkspaceList(props: ListProps): React.JSX.Element {
  const [filter, setFilter] = useState('')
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
      <div className="px-2 pt-2">
        <Input
          value={filter}
          type="search"
          className="h-7 text-xs"
          aria-label="Filter bots and workspaces"
          placeholder="Filter bots and workspaces"
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      <SidebarSection {...props} page={bots} filter={filter} />
      <SidebarSection {...props} page={workspaces} filter={filter} />
    </nav>
  )
}

function SidebarSection({
  client,
  page,
  filter,
  botId,
  workspaceId,
  disabled,
  onOpen
}: ListProps & { page: Page; filter: string }): React.JSX.Element {
  const [expanded, setExpanded] = useState(true)
  const { refresh, notices, pagination, rows } = usePage(client, page, filter)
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
  const {
    content,
    refresh,
    setError,
    notices,
    pagination,
    rows,
    offset,
    cursor,
    goTo,
    searchFor,
    query,
    following,
    toggleFollow
  } = usePage(client, page)
  const [draft, setDraft] = useState('')
  const chat = page.kind === 'Chat'
  const terminal = page.kind === 'Terminal'
  const settings = page.kind === 'Settings'
  const workspace = 'workspaceId' in page && page.workspaceId
  const searchable = !chat && !terminal && !settings && page.kind !== 'Task'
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
    if (following) {
      toggleFollow()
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
        {(page.kind === 'Chats' || page.kind === 'Tasks' || page.kind === 'Workers') &&
          (['Chats', 'Tasks', 'Workers'] as const).map((kind) => (
            <Button
              key={kind}
              size="xs"
              variant="ghost"
              className="h-pill aria-current:bg-(--tab-active)"
              aria-current={page.kind === kind ? 'page' : undefined}
              onClick={() => onOpen({ ...page, kind })}
            >
              {kind === 'Workers' ? (
                <Bot className="size-3.5" />
              ) : kind === 'Chats' ? (
                <MessageSquare className="size-3.5" />
              ) : (
                <ListTodo className="size-3.5" />
              )}
              {kind}
            </Button>
          ))}
        {workspace &&
          (['Terminals', 'Sessions'] as const).map((kind) => (
            <Button
              key={kind}
              size="xs"
              variant="ghost"
              className="h-pill aria-current:bg-(--tab-active)"
              aria-current={page.kind === kind ? 'page' : undefined}
              onClick={() => onOpen({ kind, workspaceId: workspace, title })}
            >
              {kind === 'Sessions' ? (
                <MessageSquare className="size-3.5" />
              ) : (
                <SquareTerminal className="size-3.5" />
              )}
              {kind}
            </Button>
          ))}
        {(terminal || chat) && !cursor && (
          <Button
            size="xs"
            variant="ghost"
            disabled={sending}
            aria-pressed={following}
            className="aria-pressed:bg-accent"
            onClick={toggleFollow}
          >
            {following ? 'Stop auto-refresh' : 'Auto-refresh'}
          </Button>
        )}
        <Button variant="ghost" size="xs" disabled={sending} onClick={refresh}>
          <RefreshCw className="size-3.5" />
          Refresh
        </Button>
      </div>
      {searchable && (
        <div className="px-3 pt-3">
          <Input
            type="search"
            className="h-8 text-xs"
            aria-label={`Filter ${page.kind.toLowerCase()}`}
            placeholder={`Filter ${page.kind.toLowerCase()}`}
            value={query}
            onChange={(event) => searchFor(event.target.value)}
          />
        </div>
      )}
      {(cursor || content?.older) && (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
          {content?.older && (
            <Button
              size="xs"
              variant="outline"
              disabled={sending}
              onClick={() => goTo(content.older)}
            >
              {chat ? 'Older messages' : 'Older closed tasks'}
            </Button>
          )}
          {cursor && (
            <Button size="xs" variant="ghost" onClick={() => goTo()}>
              {chat ? 'Latest messages' : 'Current tasks'}
            </Button>
          )}
        </div>
      )}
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
          ) : page.kind === 'Task' || page.kind === 'Workers' ? (
            rows?.map((row) =>
              row.open ? (
                <Button
                  key={row.id}
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => row.open && onOpen(row.open)}
                >
                  <MessageSquare />
                  {row.title}
                </Button>
              ) : (
                <div key={row.id} className="select-text border-b py-3 wrap-anywhere last:border-0">
                  <h3 className="text-[13px] font-medium">{row.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                    {row.detail}
                  </p>
                </div>
              )
            )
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
            {cursor
              ? 'Viewing earlier messages. Return to the latest messages to reply.'
              : 'Read only. The host did not provide a writable session.'}
          </p>
        )
      )}
    </>
  )
}
