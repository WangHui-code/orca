# Remote-only desktop

[从官方 Orca 制作 remote-only Windows 客户端的最短路径（中文）](./remote-only-shortest-path.md)

## Remote management audit (1.4.330)

This branch includes both main at `7fd8e5894` and the upstream `v1.4.330` tag at `7ab6a84d2`. The release branch supplies the version. Newer main changes to chat, announcements, localization and workspace deletion checks take precedence. The eight earlier remote-only commits retain their original history.

| Priority | Desktop capability and earlier gap                                                 | Remote-only behavior in this build                                                                                                                                                                                                | Remaining scope                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | Server management lacked rename, version visibility and specific recovery guidance | Rename a saved or session-only host on this device. The connected row shows its version when reported. The status distinguishes replacement, incompatibility and access refusal.                                                  | One verified host at a time. No cross-host dashboard, re-pair in place, automatic connect at startup, SSH provisioning or remote installation. |
| P0       | A workspace exposed terminals alone                                                | **Sessions** reads the selected workspace's chat tabs via `session.tabs.list`. Unpublished, mismatched and unverifiable snapshots are refused. Withdrawn chats, files and browsers are excluded. Viewer-only tabs stay read only. | No tab mutation, session creation or resumption of closed processes.                                                                           |
| P0       | A chat exposed only its last page and required manual refresh                      | **Older messages** replaces the current 60-item page using the host journal cursor. **Latest messages** returns to the tail with the draft intact. Only a writable tail can send.                                                 | Text only. No attachments, history-wide search, journal streaming or automatic send retries.                                                   |
| P0       | An incomplete terminal inventory could hide another matching handle                | A truncated host-wide list cannot grant write access. Handles are checked across workspaces before filtering. Output remains bounded, and input still requires the original incarnation and a running terminal.                   | No new shell, PTY attachment, layout mutation or terminal process controls.                                                                    |
| P1       | Bot workers and attention state were missing                                       | The sidebar shows paused, deleting and reported needs-you states. **Workers** shows the host's work records, progress, workspace and PR number where available.                                                                   | Upstream has added bot moves and team roles. Moves, access changes, agent launching and connector setup remain outside this client.            |
| P1       | Task rows led directly to a chat and omitted later closed pages                    | **Tasks** supports older closed pages, detail, completion criteria, questions, wait and close notes, and a link to the associated chat when still present.                                                                        | No editing, assignment, answering or snoozing.                                                                                                 |
| P1       | Large lists were difficult to navigate                                             | Filter bots, workspaces, chats, workers, tasks, sessions and terminals within the loaded results. Workspace and terminal requests ask for up to 1,000 rows. The host may return fewer. The UI pages at 100.                       | No remote indexing or search across hosts.                                                                                                     |
| P1       | Settings showed only three fields and no update hints                              | **Host settings** adds the verified host version, platform, workspace status, live tab count and last update state via `updater.getStatus` when advertised. Missing support stays explicit.                                       | No update check, download, install, desktop updater or settings writes.                                                                        |

Only the selected, verified socket may handle RPCs. Each session is bound to its connection epoch and runtime ID. Responses for a different runtime are rejected. The sidebar, draft, result pages, filters and refresh timer are discarded on host changes. **Auto-refresh** is opt-in on the latest chat and terminal output. It schedules a new snapshot five seconds after a successful read and stops on send, read failure, history navigation or leaving the view. A write never repeats automatically.

The new desktop startup grouping initially made 1,497 chunks reachable from the remote page. Registering the remote entry with the secondary windows restores separate lazy dependencies. Packaging rejects additional lazy pages. This keeps desktop features out of the dedicated ASAR while preserving the shared rail, sidebar, settings layout and themes.

### Windows x64 verification (1.4.330)

These unsigned artifacts are in `dist/remote-only-win/`. Changes are in bytes relative to the previously verified 1.4.214 installer at `755792a5` and ZIP at `3ff6de6f`. A rebuild may have a different archive hash.

| Artifact                                       |       Bytes |  Change | SHA-256                                                            |
| ---------------------------------------------- | ----------: | ------: | ------------------------------------------------------------------ |
| `orca-remote-windows-1.4.330-x64-setup.exe`    |  96,568,564 | +56,669 | `c89d1703abf1d58dac32c03767e7ccca8c125860f483c480e549f5bca0f708cf` |
| `orca-remote-windows-1.4.330-x64-portable.zip` | 146,181,163 | +64,974 | `1f92d4f509a378eb85be00b1b36e179148aef9c51054085182049da725253997` |

The extracted NSIS, ZIP and `win-unpacked` match byte for byte across all 31 files (337,504,955 bytes, +236,436). Only the executable and `resources/app.asar` differ from the old ZIP. The ASAR is 3,479,160 bytes, SHA-256 `ce9b50cf360e07007591ad4e1b49c7cc98dbbeabae4bc464513002fdf4d44982`. It starts `main/remote-only.js` and contains 30 renderer files. Initial JavaScript increased from 974,579 to 1,182,224 bytes. The full remote graph has 26 chunks (1,362,710 JS bytes). The build retains 14 Chromium language packs and no desktop translation catalogs, preload or updater helper.

The built entry and packaged ASAR each passed the two-host journey under hidden Linux Electron. The fixture covers paging through 1,200 chat summaries, filtering, history and pending drafts, opt-in refresh, sending, worker progress, task details, workspace viewer restrictions, a bounded terminal tail and exit, host update capability differences, rename persistence, reconnection and key cleanup. Windows installation, native execution and uninstall are left to the user.

## Windows x64 portable ZIP

Extract the entire `dist/remote-only-win/orca-remote-windows-<version>-x64-portable.zip` into a fresh folder you control. Open **Orca Remote.exe** at the root of that folder. Keep the DLLs, `locales` and `resources` beside it. No setup, administrator rights or `ORCA_REMOTE_ONLY` variable is required. The app opens on the remote desktop without connecting. Follow **Connect** below.

The ZIP has no installer, uninstaller, updater, service, Start menu shortcut or app registration in the registry. The executable runs as the current user. Windows and Chromium can still record normal application activity. This build is unsigned and Windows may warn about the publisher. Native Windows launch and removal have not been tested.

**Data stays with the Windows user.** The ZIP and the NSIS version use the same profile and single-instance lock. Close one before opening the other. Both are separate from the ordinary Orca desktop. Under `%APPDATA%\Orca Remote-remote-only\Partitions\remote-only`, Chromium stores saved host information in local storage and registered device keys in IndexedDB. Pairing codes stay in memory. Copying the extracted files to another PC does not transfer pairings.

To upgrade, close the app and extract a new ZIP into an empty folder. To remove the program, close it and delete its extracted folder. This leaves saved pairings intact. To clear them for **both** editions, use **Settings → Remote hosts → Forget → Remove** for each host before quitting. Revoke the device on the host to end its authorization.

To build just the ZIP, follow the checkout and dependency steps below and replace the final command with

```powershell
pnpm build:win:remote-only-portable
```

The portable command rebuilds the same packages, Vite output and trimmed x64 application as the installer. It builds a ZIP in a clean staging directory, checks its integrity and compares the archived `resources/app.asar` byte for byte with the staged application before moving the ZIP into `dist/remote-only-win/`. It leaves the installer and its `win-unpacked` directory untouched.

### Portable build verification (1.4.214)

The ZIP is 146,116,189 bytes (139.35 MiB). Its SHA-256 is `e88a61ffb0c176cd22ee2fec4b33cf15268647bf6cf387ad10ca72c0dbdc327d`. ZIP compression adds 49,604,294 bytes (51.40%) over the 96,511,895-byte setup file. The expanded payload is identical at 337,268,519 bytes (321.64 MiB). Rebuilding can change archive hashes.

All 31 files matched both the original and rebuilt NSIS payloads byte for byte, including the x64 executable, 14 Chromium language packs and the 3,242,724-byte ASAR. The ASAR contains only the remote main entry, remote page and its assets, package metadata and license. The executable manifest requests `asInvoker`. The ZIP passed CRC checks and the extracted ASAR passed the two-host regression journey in hidden Linux Electron.

Under Wine 11 and Xvfb, a CDP smoke check reached the remote landing page with the test-only flags `--no-sandbox --disable-gpu` and found no desktop preload API. Without these flags the GPU process exited with code 34 and the check could not confirm a ready page. The ZIP supplies neither flag. Keep the sandbox enabled in normal use.

## Windows x64 test installer

Use a fresh checkout of `codex/remote-only-client` at the commit you want to test. Install Node.js 24 and the pnpm version pinned in `package.json` (12.18.0). From the repository root in PowerShell, run

```powershell
$env:ORCA_PNPM_GLOBAL_VIRTUAL_STORE = '0'
pnpm install --frozen-lockfile --ignore-scripts
pnpm rebuild bun
pnpm build:win:remote-only
```

The install step skips the full desktop's native postinstall. Use a separate checkout for ordinary desktop development. The first build needs network access for Electron and the Electron Builder tools. On Linux x64, use the same pnpm commands with `export ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0` and Wine with 32-bit support on `PATH`. On a headless builder, run the last command under `xvfb-run -a`.

Copy `dist/remote-only-win/orca-remote-windows-<version>-x64-setup.exe` to Windows and run it. This is an unsigned, per-user NSIS test build. Windows may warn about an unknown publisher. Launch **Orca Remote** from Start after installation. No environment variable is needed. Confirm that the desktop opens without connecting, then follow **Connect** below. To remove it, select **Orca Remote** under **Settings → Apps → Installed apps**.

The command rebuilds the workspace packages and Electron Vite outputs from the checkout. It packages `main/remote-only.js` directly with the remote page and its Vite dependencies. It checks the packaged ASAR against the staged files and verifies the installer archive. The app has a separate identity, profile and shortcuts. It omits the local runtime, desktop preload, host installation hooks and updater. Rebuild and reinstall to test another revision.

## Desktop layout

Orca Remote uses the desktop shell frame, 36 px header, 40 px app rail, collapsible left sidebar, workspace card, status bar and built-in light and dark themes. It follows the system appearance. The native window frame remains visible. The app uses the desktop landing brand, rail buttons and keyboard navigation, sidebar card geometry and Settings groups without mounting the desktop store or window controls.

- **Workspaces** opens the sidebar. Select a bot for **Chats**, **Tasks** or **Workers**, or a workspace for **Terminals** and **Sessions**. **All terminals** lists terminals across the selected host. Use the header arrow to go back and the sidebar button to hide or show the list.
- **Tasks** opens a full-width page for the selected bot or asks you to choose a bot. Switch between **Chats**, **Tasks** and **Workers** in the pane header.
- **Settings** at the foot of the rail opens **Remote hosts**. **Host settings** shows a read-only snapshot once connected. The host button in the header and the server segment in the status bar also open host management.
- Until a host is verified, tasks and host settings are unavailable. There is no local host, project picker, file explorer, browser panel, process launcher, plugin theme, updater or desktop preload. Chat and terminal panes present text snapshots. There is no local fallback.

## Windows x64 reconnect and key cleanup build (1.4.214)

Compared with `24d15c0e`, the unsigned installer grew from 96,510,975 to 96,511,895 bytes (+920). Its SHA-256 is `8151b9edf15f695d420b8e90ddc4dd6c494314e2a41b10dbc0aa067c6656cf9b`. The expanded payload is 337,268,519 bytes. Both the ASAR (3,242,724 bytes) and the initial renderer JavaScript (974,579 bytes) grew by 214 bytes. The main entry is byte-identical. The payload still has 31 files and 14 Chromium language packs.

The standalone journey below passed against the built entry and the ASAR extracted from the installer, both in hidden Linux Electron. Windows installation, execution and removal remain untested.

## Windows x64 desktop layout build (1.4.214)

Compared with the trimmed client at `d0385ffd`, the unsigned setup file changed from 96,475,364 to 96,510,975 bytes (+35,611 bytes). Its SHA-256 changed from `bf463cb3c9cd4c0974545108303154398e17721985a26c4d3e6655988257ed3e` to `54723f9cff28a17f6a619f9e28fb46b668d4d05bd3053c9b289c999d60ca5281`. Rebuilding can change the installer hash.

| Component                   | Trimmed client | Desktop layout |
| --------------------------- | -------------: | -------------: |
| Expanded payload            |    337,139,732 |    337,268,305 |
| app.asar                    |      3,113,937 |      3,242,510 |
| Initial renderer JavaScript |        858,615 |        974,365 |

The archive retains 31 payload files and 14 Chromium languages. The remote graph has 39 Vite modules and 43 renderer files including HTML. The desktop settings subsection heading is shared separately so the form controls and window-close coordinator stay out of this build. The Linux memory measurements below describe the earlier trimmed build.

## Earlier Windows x64 package audit (1.4.214)

Compared with the installer from `8fcf7c91`. Sizes are bytes. The payload is the extracted NSIS 7z archive, before installation. Rows inside the payload overlap.

| Component                        |                 Before |                  After |
| -------------------------------- | ---------------------: | ---------------------: |
| NSIS installer                   |            105,975,938 |             96,475,364 |
| Embedded 7z                      |            105,384,472 |             95,883,887 |
| Expanded payload                 | 398,532,137 (73 files) | 337,139,732 (31 files) |
| Chromium locale packs            |        51,194,848 (55) |        10,213,288 (14) |
| Updater elevation helper         |                107,520 |                      0 |
| app.asar                         |             23,417,262 |              3,113,937 |
| Desktop translation JSON in ASAR |        20,306,334 (10) |                      0 |
| Initial renderer JavaScript      |              1,015,589 |                858,615 |

The installer shrank by 9,500,574 bytes (8.96%). The remote page uses inline English and its protocol excludes JSON. The build identifies desktop catalogs by Vite source path. Chromium keeps native menu resources for Orca's supported languages and regional variants. Other system languages can fall back to English. The per-user test build has no updater. These packaging choices apply only to the dedicated Windows client.

The largest retained files are `Orca Remote.exe` (250,944,000), `dxcompiler.dll` (25,784,320), `resources.pak` (13,225,363) and `icudtl.dat` (10,824,576). Keep the engine, GPU and software rendering libraries, Unicode data, licenses and shared UI assets, including the symbol font (1,177,916) for terminal glyphs and shared CSS (831,655). Both archives had zero host entry points, desktop preloads, installed dependency trees, source maps, tests, development docs or duplicate files by content. The desktop and web HTML entries were already excluded. Pairing and session panels now load on demand. Total JavaScript grows by 4,777 bytes with the additional chunks and paging controls.

To audit a build, resolve 7-Zip with `node config/scripts/archives/seven-zip/resolve-7za-path.mjs` and use its `l -t7z -slt` and `x -t7z` commands on the installer. The outer NSIS container can produce a trailing-data warning. Inspect the extracted `resources/app.asar` with `@electron/asar`, compare the executable and ASAR with `win-unpacked`, and follow static imports from `remote-only.html` in `out/renderer/.vite/manifest.json` for startup JS. Include dynamic imports for the full graph.

## Linux memory comparison

One run per ASAR extracted from the Windows installers, in Electron 45.8.2 on Linux x64, with separate clean profiles and hidden 1120 × 760 renderers under Xvfb. The isolated test used `--no-sandbox` for the Linux harness only, Playwright CDP and two synthetic WebSocket hosts using the project's encrypted channel with a 75 ms response delay. No Windows installation or native Windows memory test was run.

Each stage had six processes. Values are median MiB across three samples one second apart, starting 1.7 seconds after the view was ready. The harness summed `Rss` and `Pss` in `/proc/<pid>/smaps_rollup` for the exact executable. The PowerShell collector was independently checked against the Linux process count.

| Stage                 | RSS before | RSS after | PSS before | PSS after |
| --------------------- | ---------: | --------: | ---------: | --------: |
| Idle                  |      610.5 |     604.8 |      283.5 |     286.7 |
| Connected             |      631.3 |     632.6 |      306.8 |     310.0 |
| Chats (1,200 rows)    |      650.1 |     634.8 |      324.9 |     311.7 |
| Chat (60 items)       |      667.1 |     643.5 |      341.9 |     320.4 |
| Workspaces (100 rows) |      637.5 |     644.7 |      311.5 |     321.7 |
| Terminal              |      648.8 |     649.6 |      322.6 |     326.5 |
| Switched              |      647.8 |     634.3 |      321.7 |     310.2 |
| Disconnected          |      645.5 |     629.3 |      319.4 |     305.2 |

The chat list dropped from 4,875 to 484 DOM elements. The terminal stress fixture returned 121 lines including a final marker. The rendered tail fell from 491,783 to 65,536 UTF-16 code units with the marker intact. The client still receives the RPC response before cropping it. The new run also exercised Next and Previous before opening the chat. Both runs had one live socket after switching and zero after disconnect. Some stages used more memory. Garbage collection, shared pages and the extra navigation affect these samples, so they do not establish a general memory reduction.

## Measure the installed client

Use 64-bit Windows PowerShell 5.1 or PowerShell 7. Install the build first and close Orca Remote. In the Start shortcut's properties, copy the target path to `Orca Remote.exe`. Run from the repository root and enter that path without quotes.

```powershell
$exe = Read-Host 'Full path to the installed Orca Remote.exe'
$measure = '.\config\scripts\desktop-distribution\windows\measure-remote-only.ps1'
& $measure -ExecutablePath $exe | Export-Csv -NoTypeInformation -Encoding UTF8 .\remote-memory.csv
Import-Csv .\remote-memory.csv | Format-Table Stage, Sample, ProcessCount, WorkingSetBytes, PrivateBytes
```

The script only observes. Press Enter at each prompt after performing the action. Start closed, launch to the desktop, connect to A, open the chat list and a chat, open Workspaces and a terminal, switch to B, then disconnect. Use two test hosts and the same data, window size, display scale and GPU settings across builds. Keep DevTools closed. To repeat a single stage with the client already in position, run

```powershell
& $measure -ExecutablePath $exe -Stage Disconnected -SettleSeconds 30 -Samples 5 -IntervalSeconds 2
```

- `InstalledBytes` sums file lengths in the install directory, including the uninstaller when present. It excludes the user profile and filesystem allocation overhead. The closed sample has no memory readings.
- The default waits five seconds per running stage and takes three snapshots one second apart. Compare medians and process counts. Each row sums processes running the exact executable, including renderer, GPU and utility processes. Other installs and separate helper binaries are excluded. The CSV contains process IDs and measurements, with no command lines, pairing data or screen content.
- Windows `PrivateBytes` measures private committed memory. `WorkingSetBytes` includes shared pages and can double count them across processes. For Linux checks use PowerShell 7.2 or later with a dedicated extracted Electron executable next to `resources/app.asar`. The script uses Linux RSS for the working set and reports proportional resident memory as `PssBytes` in place of Windows private bytes. Compare like metrics on the same platform.

## Ordinary desktop build

Build from this checkout with the Node and pnpm versions in `package.json`. With the workspace dependencies installed, run the following commands from the repository root.

```sh
pnpm build:packages
pnpm exec electron-vite build
ORCA_REMOTE_ONLY=1 pnpm exec electron .
```

In PowerShell set `$env:ORCA_REMOTE_ONLY = '1'` before launching Electron or the ordinary `Orca.exe` built from this branch with `pnpm build:win`. Only the exact value `1` enables the mode in the ordinary desktop. Quit, run `Remove-Item Env:ORCA_REMOTE_ONLY` and relaunch for normal desktop mode. Both dedicated **Orca Remote** builds always start the client. Launch the built desktop directly. Development launchers may start other services.

## Connect

1. On a trusted remote Orca host, generate a runtime access link. Use a reachable WebSocket address, preferably WSS. Mobile-only QR codes, loopback addresses and SSH tunnel setup are unavailable.
2. Choose **Add remote host** on the landing page or in **Settings → Remote hosts**, name it, paste the pairing URL or code and select **Connect**. The client verifies the remote status before adding it.
3. Use **Connect** or **Switch** in **Remote hosts**. **Disconnect** closes the selected connection. **Forget → Remove** clears that pairing. Revoke the device on the server to end server-side authorization.

A fresh profile opens the desktop landing page. Saved hosts appear in Settings on startup. Connections require explicit selection. It uses separate Chromium storage. The pairing code stays in memory. Hosts supporting persistent device keys can be remembered after key registration. A **Session only** pairing must be added again after quitting.

## Scope

View remote bots, text chats, tasks, worker progress, workspace sessions, terminal output and selected host settings. Use **Refresh** or enable **Auto-refresh** to see new replies and output. Sending text requires a writable chat at the latest page and a session fence from the host.

When terminals have the same name, check the workspace path and choose the one marked **Writable**. Sending a line also sends Enter on that host. The client requires a running, writable terminal with a unique handle and an incarnation ID. A duplicate handle stays unavailable even if the workspace filter hides the other match. If the terminal exits, refreshing its output makes the view read only. After an interrupted send, check the remote session before resending.

Lists display up to 100 rows per page. Use Previous and Next for the rest of the returned snapshot. Chat requests take up to 60 items per page. Terminal snapshots keep the newest 120 lines within 65,536 UTF-16 code units and indicate partial results. It omits rich attachments, live streaming, task and settings edits, new workspaces and new processes. It has no local host, desktop preload, daemon, file picker, shell, browser, agent, model, tool or automation controls. The window reads bundled assets and its own pairing data. It does not scan projects or start a local Orca service.

## Desktop regression checks

After `pnpm build:packages` and `pnpm exec electron-vite build`, run this standalone journey on a Linux builder with Xvfb. It launches only the built remote entry with a disposable profile. It does not need the desktop E2E setup or a running Orca host.

```sh
ORCA_BACKGROUND_LAUNCH=1 timeout 75s xvfb-run -a pnpm exec tsx tests/e2e/golden-journeys/golden-remote-only.ts
```

After building the installer, append `--packaged` to the journey command to run against `dist/remote-only-win/win-unpacked/resources/app.asar` in the same isolated Linux harness.

The two encrypted fixtures accept the pairing code only until device registration. The journey checks fresh settings values before taking each screenshot. A small CDP screencast keeps the hidden renderer painting during clicks and screenshots. Frames are discarded. After automatic recovery, the fixture stalls the next handshake until **Reconnect** replaces it. The journey checks for one live connection, then reloads, signs in with saved keys, cancels a removal and verifies that the IndexedDB count falls from two to one to zero across removals and reloads.

Use a clean test profile and two synthetic hosts with different names and the same bot and workspace IDs. Keep the window hidden under an isolated display with `ORCA_BACKGROUND_LAUNCH=1` and use Playwright CDP. Never enter real pairing data in test fixtures or screenshots.

1. At 1120 × 760 and 720 × 480, check both system themes, collapse and restore the sidebar, and use the arrow keys on the rail. Verify that Tasks and Host settings cannot open before pairing. Check that a loopback offer is rejected and Escape leaves the form.
2. Connect A and navigate from a bot to tasks and chats. With 1,200 chat summaries, page forward and back and open a chat. Verify text input goes to A. Check a read-only terminal and a writable one with the same title. Verify the latest output marker survives truncation and input disappears after exit and refresh.
3. Switch to B while A has a pending read. Check that A's content and draft disappear, only one connection remains and the next refresh reads B. Interrupt B and allow automatic recovery. Interrupt it again and hold the automatic handshake open while clicking **Reconnect**. Reload, reconnect with the saved device key, cancel a removal, then remove each host. Verify that each removal clears only its own device key and disconnect leaves no open sockets.
