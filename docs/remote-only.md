# Remote-only desktop

Build from this checkout with the Node and pnpm versions in `package.json`. With the workspace dependencies installed, run the following commands from the repository root.

```sh
pnpm build:packages
pnpm exec electron-vite build
ORCA_REMOTE_ONLY=1 pnpm exec electron .
```

In PowerShell set `$env:ORCA_REMOTE_ONLY = '1'` before launching Electron. A packaged build that includes these changes takes the same environment variable. Only the exact value `1` enables the mode. Unset it and restart for the ordinary desktop. Launch the built desktop directly. Development launchers may start other services.

## Connect

1. On a trusted remote Orca host, generate a runtime access link. Use a reachable WebSocket address, preferably WSS. Mobile-only QR codes, loopback addresses and SSH tunnel setup are unavailable.
2. Choose **Add remote host**, name it, paste the pairing URL or code and select **Connect**. The client verifies the remote status before adding it.
3. Select a host to switch connections. **Disconnect** closes the connection. **Forget** removes the client pairing. Revoke the device on the server to end server-side authorization.

This client starts on the host picker and connects only after selection. It uses separate Chromium storage. The pairing code stays in memory. Hosts supporting persistent device keys can be remembered after key registration. A **Session only** pairing must be added again after quitting.

## Scope

View remote bots, recent text chat and tasks, workspaces, terminal output and selected host settings. Use **Refresh** to see new replies and output. A chat accepts text when the host supplies a session fence.

When terminals have the same name, check the workspace path and choose the one marked **Writable**. Sending a line also sends Enter on that host. The client requires a running terminal with an incarnation ID. If the terminal exits, refreshing its output makes the view read only. After an interrupted send, check the remote session before resending.

This first version shows bounded snapshots. It omits rich attachments, live streaming, task and settings edits, new workspaces and new processes. It has no local host, desktop preload, daemon, file picker, shell, browser, agent, model, tool or automation controls. The window reads bundled assets and its own pairing data. It does not scan projects or start a local Orca service.
