import { lazy, Suspense, useState } from 'react'
import { Plus, Server } from 'lucide-react'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { Button } from '@/components/ui/button'
import type { RemoteHosts } from './remote-hosts'

const WebConnect = lazy(() => import('../web/pairing/WebConnect'))

type Host = ReturnType<RemoteHosts['list']>[number]

export type HostControls = {
  entries: Host[]
  selected?: Host
  status: string
  error: string
  pairing: boolean
  add: () => void
  save: RemoteHosts['add']
  connect: (id: string) => void
  disconnect: () => void
  forget: (id: string) => void
}

export function HostManager({
  hosts,
  connected,
  resume
}: {
  hosts: HostControls
  connected: boolean
  resume: () => void
}): React.JSX.Element {
  const [removing, setRemoving] = useState<string>()
  if (hosts.pairing) {
    return (
      <SettingsGroup
        title="Add remote host"
        description="Paste a runtime access link from a trusted Orca host."
      >
        <Suspense
          fallback={
            <p className="py-4" role="status">
              Loading…
            </p>
          }
        >
          <WebConnect
            initialPairingInput={null}
            pairingLinkProblem={null}
            canKeepSavedServer={false}
            remoteOnly={{ cancel: hosts.disconnect, save: hosts.save }}
            onConnected={() => {}}
          />
        </Suspense>
      </SettingsGroup>
    )
  }
  return (
    <SettingsGroup
      title="Remote hosts"
      wrapAction
      description="Only the selected host can provide chats, workspaces and terminals."
      action={
        <Button size="sm" onClick={hosts.add}>
          <Plus />
          Add remote host
        </Button>
      }
    >
      {!hosts.entries.length && <p className="py-4 text-muted-foreground">No paired hosts.</p>}
      {hosts.entries.map((host) => {
        const current = host.id === hosts.selected?.id
        return (
          <div
            key={host.id}
            data-settings-row=""
            className="flex flex-wrap items-center gap-2 py-3"
          >
            <Server className="size-4 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1 basis-32">
              <p className="wrap-anywhere font-medium">{host.name}</p>
              <p className="wrap-anywhere font-mono text-xs text-muted-foreground">
                {host.address}
              </p>
              <p className="text-xs text-muted-foreground">
                {current && <span role="status">{hosts.status} · </span>}
                {host.saved ? 'Saved' : 'Session only'}
              </p>
            </div>
            {removing === host.id ? (
              <div
                className="flex w-full flex-wrap items-center gap-2"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setRemoving(undefined)
                  }
                }}
              >
                <span className="mr-auto text-xs">Remove this pairing from Orca Remote?</span>
                <Button size="sm" variant="ghost" autoFocus onClick={() => setRemoving(undefined)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setRemoving(undefined)
                    hosts.forget(host.id)
                  }}
                >
                  Remove
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                {current && (
                  <Button size="sm" variant="ghost" onClick={hosts.disconnect}>
                    Disconnect
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={current && connected ? resume : () => hosts.connect(host.id)}
                >
                  {current ? (connected ? 'Open' : 'Reconnect') : connected ? 'Switch' : 'Connect'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(host.id)}>
                  Forget
                </Button>
              </div>
            )}
          </div>
        )
      })}
    </SettingsGroup>
  )
}
