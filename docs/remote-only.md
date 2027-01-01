# Remote-only desktop

## Windows x64 test installer

Use a fresh checkout of `codex/remote-only-client` at the commit you want to test. Install Node.js 24 and the pnpm version pinned in `package.json` (12.18.0). From the repository root in PowerShell, run

```powershell
$env:ORCA_PNPM_GLOBAL_VIRTUAL_STORE = '0'
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
pnpm build:win:remote-only
```

The install step skips the full desktop's native postinstall. Use a separate checkout for ordinary desktop development. The first build needs network access for Electron and the Electron Builder tools. On Linux x64, use the same pnpm commands with `export ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0` and Wine with 32-bit support on `PATH`. On a headless builder, run the last command under `xvfb-run -a`.

Copy `dist/remote-only-win/orca-remote-windows-<version>-x64-setup.exe` to Windows and run it. This is an unsigned, per-user NSIS test build. Windows may warn about an unknown publisher. Launch **Orca Remote** from Start after installation. No environment variable is needed. Confirm that the host picker opens before connecting, then follow **Connect** below. To remove it, select **Orca Remote** under **Settings → Apps → Installed apps**.

The command rebuilds the workspace packages and Electron Vite outputs from the checkout. It packages `main/remote-only.js` directly with the remote page and its Vite dependencies. It checks the packaged ASAR against the staged files and verifies the installer archive. The app has a separate identity, profile and shortcuts. It omits the local runtime, desktop preload, host installation hooks and updater. Rebuild and reinstall to test another revision.

## Ordinary desktop build

Build from this checkout with the Node and pnpm versions in `package.json`. With the workspace dependencies installed, run the following commands from the repository root.

```sh
pnpm build:packages
pnpm exec electron-vite build
ORCA_REMOTE_ONLY=1 pnpm exec electron .
```

In PowerShell set `$env:ORCA_REMOTE_ONLY = '1'` before launching Electron or the ordinary `Orca.exe` built from this branch with `pnpm build:win`. Only the exact value `1` enables the mode in the ordinary desktop. Quit, run `Remove-Item Env:ORCA_REMOTE_ONLY` and relaunch for normal desktop mode. The dedicated **Orca Remote** installer always starts the client. Launch the built desktop directly. Development launchers may start other services.

## Connect

1. On a trusted remote Orca host, generate a runtime access link. Use a reachable WebSocket address, preferably WSS. Mobile-only QR codes, loopback addresses and SSH tunnel setup are unavailable.
2. Choose **Add remote host**, name it, paste the pairing URL or code and select **Connect**. The client verifies the remote status before adding it.
3. Select a host to switch connections. **Disconnect** closes the connection. **Forget** removes the client pairing. Revoke the device on the server to end server-side authorization.

This client starts on the host picker and connects only after selection. It uses separate Chromium storage. The pairing code stays in memory. Hosts supporting persistent device keys can be remembered after key registration. A **Session only** pairing must be added again after quitting.

## Scope

View remote bots, recent text chat and tasks, workspaces, terminal output and selected host settings. Use **Refresh** to see new replies and output. A chat accepts text when the host supplies a session fence.

When terminals have the same name, check the workspace path and choose the one marked **Writable**. Sending a line also sends Enter on that host. The client requires a running terminal with an incarnation ID. If the terminal exits, refreshing its output makes the view read only. After an interrupted send, check the remote session before resending.

This first version shows bounded snapshots. It omits rich attachments, live streaming, task and settings edits, new workspaces and new processes. It has no local host, desktop preload, daemon, file picker, shell, browser, agent, model, tool or automation controls. The window reads bundled assets and its own pairing data. It does not scan projects or start a local Orca service.
