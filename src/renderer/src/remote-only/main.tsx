import '../assets/renderer.css'
import { lazy, Suspense, useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Server, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { initWebDeviceKeySupport } from '../web/runtime/security/web-device-key-support'
import { RemoteHosts } from './remote-hosts'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import type { RuntimeHostStatusSnapshot } from '#shared/remote-runtime/host-status/runtime-host-status'
import { verifyRemotePairingRuntimeStatus } from '#shared/remote-runtime/pairing/remote-pairing-verification'

type Selection = { id: string; client: WebRuntimeClient }

const WebConnect = lazy(() => import('../web/pairing/WebConnect'))
const HostSessions = lazy(() =>
  import('./HostSessions').then(({ HostSessions }) => ({ default: HostSessions }))
)

function RemoteHome(): React.JSX.Element {
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const [hosts] = useState(() => new RemoteHosts(localStorage, refresh))
  const [pairing, setPairing] = useState(false)
  const [active, setActive] = useState<Selection | null>(null)
  const [status, setStatus] = useState<RuntimeHostStatusSnapshot>()
  const [error, setError] = useState('')
  const [forgetting, setForgetting] = useState(false)
  const entries = hosts.list()
  const selected = entries.find((host) => host.id === active?.id)

  function disconnect(): void {
    hosts.disconnect()
    setStatus(undefined)
    setActive(null)
    setForgetting(false)
    setError('')
  }

  function connect(id: string): void {
    disconnect()
    try {
      const client = hosts.connect(id, setStatus)
      setActive({ id, client })
      setStatus(client.statusOwner?.read())
    } catch {
      setError('Could not open this host. Check the pairing and try again.')
    }
  }

  if (pairing) {
    return (
      <WebConnect
        initialPairingInput={null}
        pairingLinkProblem={null}
        canKeepSavedServer={false}
        remoteOnly={{
          cancel: () => setPairing(false),
          save: (host) => {
            hosts.add(host)
            connect(host.id)
          }
        }}
        onConnected={() => setPairing(false)}
      />
    )
  }

  const verified =
    status?.verification === 'verified' && status.transport === 'ready'
      ? verifyRemotePairingRuntimeStatus(status.status)
      : null
  const state = verified?.ok
    ? 'Connected'
    : verified
      ? verified.message
      : status?.verification === 'blocked'
        ? 'Access denied. Pair again or check the host version.'
        : status?.verification === 'unavailable' || status?.transport === 'disconnected'
          ? 'Disconnected'
          : 'Connecting…'
  return (
    <main className="flex h-dvh bg-background text-sm text-foreground">
      <aside className="flex w-60 shrink-0 flex-col gap-3 border-r border-border bg-muted/30 p-4">
        <h1 className="flex items-center gap-2 text-base font-semibold">
          <Server className="size-4" />
          Remote hosts
        </h1>
        <nav
          className="scrollbar-sleek flex min-h-0 flex-col gap-1 overflow-auto"
          aria-label="Remote hosts"
        >
          {entries.map((host) => (
            <Button
              key={host.id}
              variant="ghost"
              className="h-auto justify-start py-2 text-left aria-current:bg-accent"
              aria-current={selected?.id === host.id ? 'page' : undefined}
              onClick={() => connect(host.id)}
            >
              <span className="min-w-0">
                <span className="block truncate">{host.name}</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  {host.address}
                </span>
              </span>
            </Button>
          ))}
        </nav>
        <Button
          variant={entries.length ? 'outline' : 'default'}
          onClick={() => {
            disconnect()
            setPairing(true)
          }}
        >
          <Plus className="size-4" />
          Add remote host
        </Button>
        <p className="mt-auto text-xs text-muted-foreground">
          Remote only. Local files, programs and services are unavailable.
        </p>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        {error && (
          <p className="p-4 text-destructive" role="alert">
            {error}
          </p>
        )}
        {!active || !selected ? (
          <div className="m-auto max-w-sm p-6 text-center">
            <h2 className="text-lg font-semibold">
              {entries.length ? 'Select a remote host' : 'Connect to your first remote host'}
            </h2>
            <p className="mt-2 text-muted-foreground">
              {active
                ? 'This pairing was revoked. Add the host again to connect.'
                : entries.length
                  ? 'Choose a host to view its chats, tasks and terminals.'
                  : 'Use Add remote host and paste a runtime pairing link from the other computer.'}
            </p>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-2 border-b border-border px-5 py-3">
              <div className="mr-auto min-w-0">
                <h2 className="truncate font-semibold">{selected.name}</h2>
                <p className="text-xs text-muted-foreground" role="status">
                  {state}
                  {!selected.saved && ' · Session only'}
                </p>
              </div>
              {forgetting ? (
                <>
                  <span>Remove pairing?</span>
                  <Button size="sm" variant="outline" onClick={() => setForgetting(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      disconnect()
                      void hosts
                        .forget(active.id)
                        .catch(() => setError('Could not fully remove the saved pairing.'))
                    }}
                  >
                    Remove
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="outline" onClick={disconnect}>
                    Disconnect
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setForgetting(true)}>
                    Forget
                  </Button>
                </>
              )}
            </header>
            {verified?.ok ? (
              <HostSessions
                key={`${active.id}:${active.client.connectionEpoch}`}
                client={active.client}
              />
            ) : (
              <div className="m-auto text-center">
                <p className="mb-3">{state}</p>
                <Button variant="outline" onClick={() => connect(active.id)}>
                  Reconnect
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  )
}

const root = createRoot(document.getElementById('root')!)
void initWebDeviceKeySupport()
  .then(() =>
    root.render(
      <Suspense fallback={<p role="status">Loading…</p>}>
        <RemoteHome />
      </Suspense>
    )
  )
  .catch(() => {
    root.render(<p role="alert">Could not initialize pairing storage. Restart Orca Remote.</p>)
  })
