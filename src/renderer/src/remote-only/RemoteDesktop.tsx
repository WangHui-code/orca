import { lazy, Suspense, useState } from 'react'
import { ArrowLeft, ListTodo, Layers, Plus, Server, Settings, SquareTerminal } from 'lucide-react'
import logo from '../../../../resources/logo.svg'
import {
  AppRailButton,
  RailItem,
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH
} from '@/components/app-rail/AppRailButton'
import { nextAppRailFocusIndex } from '@/components/app-rail/app-rail-roving-focus'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import {
  LandingBrand,
  LANDING_ACTION_BUTTON_CLASS
} from '@/components/onboarding/landing/landing-layout'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import { HostManager, type HostControls } from './HostManager'
import type { Page } from './session-pages'

const WorkspaceList = lazy(() =>
  import('./HostSessions').then((m) => ({ default: m.WorkspaceList }))
)
const SessionView = lazy(() => import('./HostSessions').then((m) => ({ default: m.SessionView })))
type Destination = Page | { kind: 'Home' } | { kind: 'Hosts' }
const home: Destination = { kind: 'Home' }
const manager: Destination = { kind: 'Hosts' }
const railIcon = {
  size: APP_RAIL_ICON_SIZE,
  strokeWidth: APP_RAIL_ICON_STROKE_WIDTH,
  'aria-hidden': true
} as const

function sessionKey(page: Page): string {
  if (page.kind === 'Task') {
    return JSON.stringify([page.kind, page.botId, page.uid])
  }
  if ('botId' in page) {
    return `${page.kind}:${page.botId}`
  }
  switch (page.kind) {
    case 'Terminal':
      return JSON.stringify([page.kind, page.handle, page.incarnation])
    case 'Sessions':
      return `Sessions:${page.workspaceId}`
    case 'Terminals':
      return `Terminals:${page.workspaceId ?? ''}`
    case 'Chat':
      return JSON.stringify([page.kind, page.sessionId, page.readOnly])
    default:
      return page.kind
  }
}

export function RemoteDesktop({
  client,
  ...hosts
}: HostControls & { client?: WebRuntimeClient }): React.JSX.Element {
  const [path, setPath] = useState<Destination[]>(
    !client && hosts.entries.length ? [manager] : [home]
  )
  const [sidebar, setSidebar] = useState(true)
  const [sending, setSending] = useState(false)
  const [focusIndex, setFocusIndex] = useState(0)
  const page = hosts.pairing ? manager : path.at(-1)!
  const settings = page.kind === 'Hosts' || page.kind === 'Settings'
  const tasks =
    page.kind === 'Tasks' ||
    page.kind === 'Task' ||
    (page.kind === 'Bots' && page.forTasks === true)
  const bot = path.find((p) => 'botId' in p)
  const workspace = path.find((p) => p.kind === 'Terminals' || p.kind === 'Sessions')
  const disabled = sending || hosts.pairing
  const showList = sidebar && !tasks
  const showHosts = () => {
    setSidebar(true)
    setPath(client ? [home, manager] : [manager])
  }
  const openWorkspaces = () => {
    setSidebar(true)
    setPath([home])
  }
  const openTasks = () =>
    setPath(bot ? [home, { ...bot, kind: 'Tasks' }] : [home, { kind: 'Bots', forTasks: true }])
  const open = (next: Page) => {
    if (
      next.kind === 'Tasks' ||
      next.kind === 'Chats' ||
      next.kind === 'Workers' ||
      next.kind === 'Sessions' ||
      next.kind === 'Terminals'
    ) {
      setPath([home, next])
    } else {
      setPath([...path, next])
    }
  }
  const loading = (
    <p role="status" className="p-4 text-xs text-muted-foreground">
      Loading…
    </p>
  )
  return (
    <div
      className="app-shell-frame flex h-dvh flex-col overflow-hidden text-sm text-foreground"
      data-shell-card=""
      data-sidebar-layout="classic"
    >
      <header className="titlebar">
        <div className="titlebar-left gap-1">
          <img src={logo} className="titlebar-logo" alt="" />
          <span className="titlebar-app-name">Orca Remote</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="titlebar-icon-button titlebar-left-button"
                aria-label="Toggle sidebar"
                aria-expanded={showList}
                disabled={tasks}
                onClick={() => setSidebar(!sidebar)}
              >
                <SidebarToggleIcon side="left" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Toggle sidebar</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="titlebar-icon-button titlebar-left-button"
                aria-label="Back"
                disabled={disabled || path.length < 2}
                onClick={() => setPath(path.slice(0, -1))}
              >
                <ArrowLeft size={14} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Back</TooltipContent>
          </Tooltip>
        </div>
        <Button
          size="xs"
          variant="ghost"
          className="titlebar-no-drag ml-auto min-w-0 max-w-1/2 text-muted-foreground"
          disabled={disabled}
          onClick={showHosts}
        >
          <Server className="size-3.5" />
          <span className="truncate">{hosts.selected?.name || 'Remote hosts'}</span>
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="App navigation"
          className={cn(
            'relative flex w-10 shrink-0 flex-col bg-worktree-sidebar',
            showList &&
              'after:pointer-events-none after:absolute after:inset-y-2.5 after:right-0 after:w-px after:bg-worktree-sidebar-border'
          )}
        >
          <div
            role="toolbar"
            aria-label="Navigation"
            aria-orientation="vertical"
            className="flex flex-1 flex-col items-center gap-3.5 pt-2 pb-1"
            onKeyDown={(event) => {
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
              )
              const index = nextAppRailFocusIndex(
                event.key,
                buttons.indexOf(event.target as HTMLButtonElement),
                buttons.length
              )
              if (index !== null) {
                event.preventDefault()
                buttons[index]?.focus()
              }
            }}
          >
            <RailItem tooltip="Workspaces">
              <AppRailButton
                itemId="workspaces"
                label="Workspaces"
                icon={<Layers {...railIcon} />}
                active={!settings && !tasks}
                tabStop={focusIndex === 0}
                onFocus={() => setFocusIndex(0)}
                disabled={disabled}
                onClick={openWorkspaces}
              />
            </RailItem>
            <RailItem tooltip={client ? 'Tasks' : 'Connect a host to view tasks'}>
              <AppRailButton
                itemId="tasks"
                label="Tasks"
                icon={<ListTodo {...railIcon} />}
                active={tasks}
                tabStop={focusIndex === 1}
                onFocus={() => setFocusIndex(1)}
                disabled={disabled || !client}
                onClick={openTasks}
                className="disabled:opacity-50"
              />
            </RailItem>
            <RailItem tooltip="Settings">
              <Button
                aria-label="Settings"
                aria-current={settings ? 'page' : undefined}
                className="mt-auto size-7 text-muted-foreground aria-current:bg-worktree-sidebar-foreground/10 aria-current:text-foreground"
                variant="ghost"
                size="icon-xs"
                tabIndex={focusIndex === 2 ? 0 : -1}
                onFocus={() => setFocusIndex(2)}
                disabled={disabled}
                onClick={showHosts}
              >
                <Settings {...railIcon} />
              </Button>
            </RailItem>
          </div>
        </nav>
        {showList && (
          <aside className="flex w-64 shrink-0 flex-col overflow-hidden bg-worktree-sidebar text-worktree-sidebar-foreground max-[840px]:w-56">
            {settings ? (
              <nav className="flex flex-col gap-1 p-2" aria-label="Settings">
                <h2 className="px-2 py-1 text-[13px] font-semibold">Settings</h2>
                {(
                  [
                    ['Hosts', 'Remote hosts', Server],
                    ['Settings', 'Host settings', Settings]
                  ] as const
                ).map(([kind, label, Icon]) => (
                  <Button
                    key={kind}
                    variant="ghost"
                    size="sm"
                    className="justify-start text-[13px] aria-current:bg-worktree-sidebar-accent"
                    aria-current={page.kind === kind ? 'page' : undefined}
                    data-current={page.kind === kind}
                    disabled={hosts.pairing || (kind === 'Settings' && !client)}
                    onClick={() => setPath([home, { kind }])}
                  >
                    <Icon />
                    {label}
                  </Button>
                ))}
                {!client && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    Connect a host to view its settings.
                  </p>
                )}
              </nav>
            ) : client ? (
              <Suspense fallback={loading}>
                <WorkspaceList
                  client={client}
                  botId={bot?.botId}
                  workspaceId={workspace?.workspaceId}
                  disabled={sending}
                  onOpen={(next) => setPath([home, next])}
                />
              </Suspense>
            ) : (
              <div className="p-4 text-xs text-muted-foreground">
                Connect a remote host to see its bots and workspaces.
              </div>
            )}
          </aside>
        )}
        <div className="flex min-w-0 flex-1" data-shell-card-slot="">
          <main
            className="flex min-w-0 flex-1 flex-col overflow-hidden"
            data-workspace-shell-content=""
            data-shell-card-page=""
          >
            {hosts.error && (
              <p className="px-5 pt-4 text-destructive" role="alert">
                {hosts.error}
              </p>
            )}
            <Suspense fallback={loading}>
              {page.kind === 'Hosts' ? (
                <div className="settings-view-shell scrollbar-sleek min-h-0 flex-1 overflow-auto">
                  <div className="mx-auto max-w-[784px] px-8 py-7">
                    <HostManager hosts={hosts} connected={!!client} resume={openWorkspaces} />
                  </div>
                </div>
              ) : page.kind === 'Home' || !client ? (
                <div className="@container scrollbar-sleek flex min-h-0 flex-1 overflow-auto">
                  <div className="m-auto flex max-w-lg flex-col items-center gap-4 px-6 py-8 text-center">
                    <LandingBrand />
                    <p className="text-muted-foreground">
                      {client
                        ? 'Select a bot or workspace from the sidebar to begin.'
                        : 'Connect to a remote Orca host to get started.'}
                    </p>
                    {client ? (
                      <button
                        className={LANDING_ACTION_BUTTON_CLASS}
                        onClick={() => open({ kind: 'Terminals' })}
                      >
                        <SquareTerminal className="size-3.5" />
                        Terminals
                      </button>
                    ) : hosts.entries.length ? (
                      <button className={LANDING_ACTION_BUTTON_CLASS} onClick={showHosts}>
                        <Server className="size-3.5" />
                        Remote hosts
                      </button>
                    ) : (
                      <button className={LANDING_ACTION_BUTTON_CLASS} onClick={hosts.add}>
                        <Plus className="size-3.5" />
                        Add remote host
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <SessionView
                  key={sessionKey(page)}
                  client={client}
                  page={page}
                  onOpen={open}
                  sending={sending}
                  setSending={setSending}
                />
              )}
            </Suspense>
          </main>
        </div>
      </div>
      <footer
        data-orca-status-bar=""
        className="flex h-6 shrink-0 items-center gap-3 px-3.5 text-2xs text-muted-foreground"
      >
        <button
          className="inline-flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 hover:bg-accent/70"
          aria-label="Manage remote hosts"
          disabled={disabled}
          onClick={showHosts}
        >
          <Server className="size-3 shrink-0" />
          <span className="truncate">
            {hosts.selected
              ? `${hosts.selected.address} · ${hosts.status}${hosts.selected.saved ? '' : ' · Session only'}`
              : 'Remote hosts'}
          </span>
        </button>
        <span className="ml-auto shrink-0">
          Remote only · Local files, programs and services unavailable
        </span>
      </footer>
    </div>
  )
}
