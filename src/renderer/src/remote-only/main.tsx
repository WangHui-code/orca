import '../assets/renderer.css'
import { useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RemoteDesktop } from './RemoteDesktop'
import { initWebDeviceKeySupport } from '../web/runtime/security/web-device-key-support'
import { RemoteHosts } from './remote-hosts'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import type { RuntimeHostStatusSnapshot } from '#shared/remote-runtime/host-status/runtime-host-status'
import { verifyRemotePairingRuntimeStatus } from '#shared/remote-runtime/pairing/remote-pairing-verification'

type Selection = { id: string; client: WebRuntimeClient }

function RemoteHome(): React.JSX.Element {
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const [hosts] = useState(() => new RemoteHosts(localStorage, refresh))
  const [pairing, setPairing] = useState(false)
  const [active, setActive] = useState<Selection | null>(null)
  const [status, setStatus] = useState<RuntimeHostStatusSnapshot>()
  const [error, setError] = useState('')
  const entries = hosts.list()
  const selected = entries.find((host) => host.id === active?.id)

  function disconnect(): void {
    hosts.disconnect()
    setStatus(undefined)
    setActive(null)
    setPairing(false)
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

  const verified =
    status?.verification === 'verified' && status.transport === 'ready'
      ? verifyRemotePairingRuntimeStatus(status.status)
      : null
  const blocked = status?.blockedReason
  const state = verified?.ok
    ? 'Connected'
    : verified
      ? verified.message
      : status?.verification === 'blocked'
        ? blocked === 'incompatible'
          ? 'Incompatible versions. Check for updates on both devices.'
          : blocked === 'server-replaced'
            ? 'Server replaced. Verify the host and pair again.'
            : 'Access denied. Check the host and pair again.'
        : status?.verification === 'unavailable' || status?.transport === 'disconnected'
          ? 'Disconnected'
          : 'Connecting…'
  const client = verified?.ok && selected ? active?.client : undefined
  return (
    <RemoteDesktop
      key={JSON.stringify([
        active?.id,
        client?.connectionEpoch,
        verified?.ok && verified.runtimeStatus.runtimeId
      ])}
      version={verified?.ok ? verified.runtimeStatus.appVersion : undefined}
      rename={(id, name) => hosts.rename(id, name)}
      client={client}
      selected={selected}
      status={selected ? state : 'Disconnected'}
      error={
        active && !selected ? 'This pairing was revoked. Add the host again to connect.' : error
      }
      entries={entries}
      pairing={pairing}
      connect={connect}
      disconnect={disconnect}
      add={() => {
        disconnect()
        setPairing(true)
      }}
      save={(host) => {
        hosts.add(host)
        connect(host.id)
      }}
      forget={(id) => {
        if (active?.id === id) {
          disconnect()
        }
        void hosts.forget(id).catch(() => setError('Could not fully remove the saved pairing.'))
      }}
    />
  )
}

applyDocumentTheme('system', { disableTransitions: false })
window
  .matchMedia('(prefers-color-scheme: dark)')
  .addEventListener('change', () => applyDocumentTheme('system'))

const root = createRoot(document.getElementById('root')!)
void initWebDeviceKeySupport()
  .then(() =>
    root.render(
      <TooltipProvider>
        <RemoteHome />
      </TooltipProvider>
    )
  )
  .catch(() => {
    root.render(<p role="alert">Could not initialize pairing storage. Restart Orca Remote.</p>)
  })
