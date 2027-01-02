import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, type Page } from '@playwright/test'
import nacl from 'tweetnacl'
import { WebSocketServer } from 'ws'
import { detachedDesktopSession } from '../../../config/scripts/test-runtime/environment/detached-desktop-session.mjs'
import { E2EEChannel } from '../../../src/main/runtime/rpc/mobile/e2ee/e2ee-channel'
import { DEVICE_KEY_RUNTIME_CAPABILITY } from '#shared/remote-runtime/pairing/device-key-capability'
import { verifyDeviceProof } from '#shared/remote-runtime/pairing/device-key-proof'
import { REMOTE_SERVER_UPDATE_CAPABILITY } from '#shared/remote-runtime/host-catalog/remote-server-update'
import { RUNTIME_PROTOCOL_VERSION } from '#shared/remote-runtime/protocol/protocol-version'

import { sessions } from './remote-only-sessions'

async function startHost(name: string) {
  const read = sessions(name)
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const keys = nacl.box.keyPair()
  const deviceToken = randomUUID()
  const device = {
    deviceId: randomUUID(),
    scope: 'runtime' as const,
    clientId: name,
    callerFingerprint: name,
    credentialRevision: 0
  }
  let devicePublicKeyB64: string | undefined
  let holdNext = false
  let keyed = 0
  let snapshot = 0
  server.on('connection', (ws) => {
    if (holdNext) {
      holdNext = false
      return
    }
    const channel = new E2EEChannel(ws, {
      serverSecretKey: keys.secretKey,
      resolveAuthenticatedDevice: (token) =>
        token === deviceToken && !devicePublicKeyB64 ? { ...device, deviceToken } : null,
      resolveAuthenticatedDeviceKey: (id) =>
        id === device.deviceId && devicePublicKeyB64
          ? { kind: 'found', device, devicePublicKeyB64 }
          : { kind: 'unknown' },
      onReady: (_, principal) => {
        if (!principal.deviceToken) {
          keyed++
        }
      },
      onError: (code) => ws.close(code)
    })
    channel.onMessage((raw, reply) => {
      const { id, method, params } = JSON.parse(raw)
      let result
      switch (method) {
        case 'status.get':
          result = {
            runtimeId: name,
            rendererGraphEpoch: 0,
            graphStatus: 'ready',
            authoritativeWindowId: null,
            liveTabCount: 0,
            liveLeafCount: 0,
            runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
            appVersion: '1.4.329',
            hostPlatform: 'linux',
            capabilities:
              name === 'Alpha'
                ? [DEVICE_KEY_RUNTIME_CAPABILITY, REMOTE_SERVER_UPDATE_CAPABILITY]
                : [DEVICE_KEY_RUNTIME_CAPABILITY]
          }
          break
        case 'pairing.registerDeviceKey':
          assert(channel.transcriptHashB64 && !devicePublicKeyB64)
          assert(
            verifyDeviceProof({
              purpose: 'register',
              transcriptHashB64: channel.transcriptHashB64,
              devicePublicKeyB64: params.devicePublicKeyB64,
              deviceProofB64: params.deviceProofB64
            })
          )
          devicePublicKeyB64 = params.devicePublicKeyB64
          result = { deviceId: device.deviceId }
          break
        case 'bots.list':
          result = { bots: [{ id: 'bot', name: `Bot ${name}` }] }
          break
        case 'worktree.list':
          result = {
            worktrees: [
              { id: 'workspace', displayName: `Workspace ${name}`, git: { path: '/fixture' } }
            ]
          }
          break
        case 'settings.get':
          snapshot++
          result = {
            settings: {
              machineName: `${name} snapshot ${snapshot}`,
              defaultTuiAgent: 'codex',
              botsEnabled: true
            }
          }
          break
        default:
          result = read(method, params)
      }
      const respond = () =>
        reply(JSON.stringify({ id, ok: true, result, _meta: { runtimeId: name } }))
      if (method === 'agentSession.history') {
        setTimeout(() => {
          if (ws.readyState === ws.OPEN) {
            respond()
          }
        }, 90)
      } else {
        respond()
      }
    })
    ws.on('message', (data: Buffer, binary) =>
      channel.handleRawMessage(binary ? data : data.toString())
    )
    ws.once('close', () => channel.destroy())
  })
  const offer = {
    v: 2,
    deviceToken,
    publicKeyB64: Buffer.from(keys.publicKey).toString('base64'),
    endpoint: `ws://fixture.test:${address.port}`
  }
  return {
    name,
    server,
    code: Buffer.from(JSON.stringify(offer)).toString('base64url'),
    keyed: () => keyed,
    interrupt: () => {
      for (const socket of server.clients) {
        socket.terminate()
      }
    },
    async stallRetry() {
      holdNext = true
      const next = once(server, 'connection', { signal: AbortSignal.timeout(8000) })
      this.interrupt()
      await next
    },
    async close() {
      this.interrupt()
      server.close()
      await once(server, 'close')
    }
  }
}

async function keyCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolveCount, reject) => {
        const open = indexedDB.open('orca-web-device-keys')
        open.onupgradeneeded = () => open.transaction?.abort()
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          try {
            const tx = db.transaction('keys')
            const count = tx.objectStore('keys').count()
            tx.oncomplete = () => resolveCount(count.result)
            tx.onabort = () => reject(tx.error)
          } finally {
            db.close()
          }
        }
      })
  )
}

async function replay(page: Page, a: Awaited<ReturnType<typeof startHost>>, b: typeof a) {
  page.setDefaultTimeout(8000)
  await page.setViewportSize({ width: 1120, height: 760 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const row = (name: string) =>
    page.locator('[data-settings-row]').filter({ has: page.getByText(name, { exact: true }) })
  const connected = async (host: typeof a) => {
    const remoteName = host.name
    await page.getByText(`Bot ${remoteName}`, { exact: true }).waitFor()
    await page.getByText(`Workspace ${remoteName}`, { exact: true }).waitFor()
    await expect
      .poll(() => [a.server.clients.size, b.server.clients.size])
      .toEqual(host === a ? [1, 0] : [0, 1])
  }
  const pair = async (host: typeof a) => {
    await button('Add remote host').click()
    await page.getByLabel('Server name').fill(host.name)
    await page.getByLabel('Pairing URL or code').fill(host.code)
    await button('Connect').click()
    await connected(host)
    assert.equal(host.keyed(), 1)
  }
  const settings = async (host: typeof a) => {
    await button('Settings').click()
    await button('Host settings').click()
    const main = page.getByRole('main')
    await main.getByText(`${host.name} snapshot 1`, { exact: true }).waitFor()
    await main.getByRole('button', { name: 'Refresh', exact: true }).click()
    await main.getByText(`${host.name} snapshot 2`, { exact: true }).waitFor()
    await expect(main.getByText('codex', { exact: true })).toBeVisible()
    await expect(main.getByText('Enabled', { exact: true })).toBeVisible()
    await expect(
      main.getByText(host === a ? 'Update available · 1.4.330' : 'Not reported by this host', {
        exact: true
      })
    ).toBeVisible()
    console.log(`Settings RPC and refresh passed for ${host.name}`)
    const screenshot = await page.screenshot({ timeout: 5000, scale: 'css' })
    assert.equal(screenshot.readUInt32BE(16), 1120)
    assert.equal(screenshot.readUInt32BE(20), 760)
    console.log(`Hidden settings capture passed for ${host.name}`)
    await page
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('button', { name: 'Remote hosts' })
      .click()
  }
  const main = page.getByRole('main')
  const input = page.getByLabel('Remote input')
  const text = (value: string) => main.getByText(value, { exact: true })
  const message = (value: string) => main.getByRole('article').filter({ hasText: value })
  const open = async (label: string) => page.getByText(label, { exact: true }).click()
  await pair(a)
  await open('Bot Alpha')
  await main.getByRole('button', { name: 'Next' }).click()
  await text('Discussion 100').waitFor()
  await main.getByRole('button', { name: 'Previous' }).click()
  await page.getByLabel('Filter chats').fill('discussion 1199')
  await expect(text('Discussion 1199')).toBeVisible()
  await expect(text('Discussion 0')).toHaveCount(0)
  await page.getByLabel('Filter chats').fill('')
  await open('Discussion 0')
  await message('Latest on Alpha').waitFor()
  await button('Auto-refresh').click()
  await message('Fresh reply').waitFor()
  await button('Stop auto-refresh').click()
  await input.fill('Hello Alpha')
  await button('Older messages').click()
  await message('Earlier answer').waitFor()
  await expect(input).toHaveCount(0)
  await button('Latest messages').click()
  await expect(input).toHaveValue('Hello Alpha')
  await button('Send').click()
  await message('Delivered on Alpha').waitFor()
  await button('Back').click()
  await button('Workers').click()
  await main.getByText('Compiling on Alpha').waitFor()
  await main.getByRole('button', { name: 'Tasks', exact: true }).click()
  await button('Older closed tasks').click()
  await main.getByText('Archived work').waitFor()
  await button('Current tasks').click()
  await open('#3 · Check release')
  await text('All checks pass').waitFor()
  await button('Open chat').click()
  await message('Delivered on Alpha').waitFor()
  await page.setViewportSize({ width: 720, height: 480 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await open('Workspace Alpha')
  await button('Sessions').click()
  await text('Workspace conversation').waitFor()
  await expect(main.getByText(/Filtered browser|Filtered file/)).toHaveCount(0)
  await open('Workspace conversation')
  await message('Delivered on Alpha').waitFor()
  await expect(input).toHaveCount(0)
  await button('Back').click()
  await button('Terminals').click()
  await main.getByRole('button', { name: /Shell.*Read only/ }).click()
  await expect(main.locator('pre')).toContainText('Output on Alpha')
  await expect(input).toHaveCount(0)
  await button('Back').click()
  await main.getByRole('button', { name: /Shell.*Writable/ }).click()
  await expect(main.locator('pre')).toContainText('Output on Alpha')
  assert.equal((await main.locator('pre').innerText()).length, 65536)
  await input.fill('fixture input')
  await button('Send').click()
  await expect(main.locator('pre')).toContainText('Exited')
  await expect(input).toHaveCount(0)
  await page.setViewportSize({ width: 1120, height: 760 })
  await page.emulateMedia({ colorScheme: 'light' })
  console.log(
    'Paging, filtered chat, history, send, workers, tasks, workspace sessions and fenced terminal passed'
  )
  await settings(a)
  await pair(b)
  await settings(b)
  assert.equal(await keyCount(page), 2)
  await row(b.name).getByRole('button', { name: 'Rename' }).click()
  await page.getByLabel('Name on this device').fill('Beta renamed')
  await button('Save').click()
  const alias = 'Beta renamed'
  await row(a.name).getByRole('button', { name: 'Switch' }).click()
  await connected(a)
  const previous = a.keyed()
  a.interrupt()
  await expect.poll(a.keyed).toBe(previous + 1)
  await connected(a)
  console.log('Automatic recovery passed')
  await a.stallRetry()
  await row(a.name).getByRole('button', { name: 'Reconnect', exact: true }).click()
  await connected(a)
  assert.equal(a.keyed(), previous + 2)
  console.log('Manual reconnect replaced stalled automatic handshake')
  await page.reload()
  await expect(row(a.name)).toContainText('Saved')
  await expect(row(alias)).toContainText('Saved')
  await expect.poll(() => a.server.clients.size).toBe(0)
  assert.equal(await keyCount(page), 2)
  await row(alias).getByRole('button', { name: 'Connect', exact: true }).click()
  await connected(b)
  await button('Settings').click()
  const remove = async (host: typeof a, action: 'Cancel' | 'Remove', expected: number) => {
    await row(host === b ? alias : host.name)
      .getByRole('button', { name: 'Forget' })
      .click()
    await row(host === b ? alias : host.name)
      .getByRole('button', { name: action })
      .click()
    await expect.poll(() => keyCount(page)).toBe(expected)
  }
  await remove(a, 'Cancel', 2)
  await remove(b, 'Remove', 1)
  await expect.poll(() => b.server.clients.size).toBe(0)
  await page.reload()
  await expect(row(alias)).toHaveCount(0)
  await row(a.name).getByRole('button', { name: 'Connect', exact: true }).click()
  await connected(a)
  await button('Settings').click()
  await button('Disconnect').click()
  await expect.poll(() => a.server.clients.size).toBe(0)
  await remove(a, 'Remove', 0)
  await page.reload()
  await button('Add remote host').waitFor()
  assert.equal(await keyCount(page), 0)
  console.log('Reload, key-only sign-in, cancel, removal and reload passed (2 → 2 → 1 → 0)')
}

async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'remote-only-'))
  const hosts: Awaited<ReturnType<typeof startHost>>[] = []
  try {
    hosts.push(await startHost('Alpha'))
    hosts.push(await startHost('Beta'))
    const app = await _electron.launch({
      args: [
        `--user-data-dir=${join(profile, 'profile')}`,
        '--host-resolver-rules=MAP fixture.test 127.0.0.1',
        '--no-proxy-server',
        resolve(
          process.argv.includes('--packaged')
            ? 'dist/remote-only-win/win-unpacked/resources/app.asar'
            : 'out/main/remote-only.js'
        )
      ],
      env: {
        ...process.env,
        ...detachedDesktopSession(process.env),
        HOME: profile,
        ORCA_BACKGROUND_LAUNCH: '1'
      },
      timeout: 15000
    })
    try {
      const page = await app.firstWindow({ timeout: 10000 })
      await app.evaluate(({ BrowserWindow }) => {
        const [win] = BrowserWindow.getAllWindows()
        if (win.isVisible()) {
          throw new Error('Expected a hidden remote-only window')
        }
        win.webContents.setBackgroundThrottling(false)
      })
      await page.waitForURL('orca-remote://client/remote-only.html', { timeout: 10000 })
      assert.equal(await page.evaluate(() => 'api' in window), false)
      // Keep hidden Chromium painting for Playwright's actionability checks. Discard the frames.
      const cdp = await page.context().newCDPSession(page)
      cdp.on('Page.screencastFrame', ({ sessionId }) => {
        void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      })
      await cdp.send('Page.startScreencast', { maxWidth: 16, maxHeight: 16 })
      try {
        await replay(page, hosts[0], hosts[1])
      } finally {
        await cdp.detach()
      }
    } finally {
      await app.close()
    }
  } finally {
    await Promise.all(hosts.map((host) => host.close()))
    await rm(profile, { recursive: true, force: true })
  }
}
void main()
