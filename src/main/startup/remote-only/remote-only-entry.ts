import { app, BrowserWindow, Menu, net, protocol, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowRemoteRequest, bundledRemoteAsset, remoteHome } from './remote-only-policy'

// Keep the profile, instance lock and Chromium storage separate from the desktop host.
app.setPath('userData', `${app.getPath('userData')}-remote-only`)
protocol.registerSchemesAsPrivileged([
  { scheme: 'orca-remote', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

function startClient(): void {
  const client = session.fromPartition('persist:remote-only')
  client.protocol.handle('orca-remote', (request) => {
    const asset = bundledRemoteAsset(request.url)
    if (!asset) {
      return new Response(null, { status: 403 })
    }
    return net.fetch(pathToFileURL(join(__dirname, '../renderer', asset)).href)
  })
  client.webRequest.onBeforeRequest((request, reply) => {
    reply({ cancel: !allowRemoteRequest(request.url, request.resourceType) })
  })
  client.setPermissionCheckHandler(() => false)
  client.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
  client.on('will-download', (event) => event.preventDefault())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu' },
      { role: 'windowMenu' }
    ])
  )
  const window = new BrowserWindow({
    title: 'Orca Remote',
    width: 1120,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    autoHideMenuBar: true,
    show: process.env.ORCA_BACKGROUND_LAUNCH !== '1',
    webPreferences: {
      session: client,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      navigateOnDragDrop: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  void window.loadURL(remoteHome).catch(() => {
    console.error('Cannot load the bundled Orca Remote client.')
    app.exit(1)
  })
}

if (app.requestSingleInstanceLock()) {
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(startClient)
} else {
  app.quit()
}
