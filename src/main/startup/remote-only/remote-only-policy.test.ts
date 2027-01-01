import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { createMainEntryShim } from '../../../../config/build-plugins/main-cjs-entry-shim'
import { allowRemoteRequest, bundledRemoteAsset } from './remote-only-policy'

describe('remote-only startup', () => {
  it('boots without the host module or any host dependencies, and only on explicit opt-in', () => {
    function start(value: string | undefined, available: string): string {
      const entry = { exports: '' }
      runInNewContext(createMainEntryShim(), {
        process: { env: { ORCA_REMOTE_ONLY: value } },
        module: entry,
        require(name: string) {
          if (name !== available) {
            throw new Error(`Unavailable module: ${name}`)
          }
          return name
        }
      })
      return entry.exports
    }
    expect(start('1', './remote-only.js')).toBe('./remote-only.js')
    expect(start(undefined, './main-runtime.js')).toBe('./main-runtime.js')
    expect(start('0', './main-runtime.js')).toBe('./main-runtime.js')
    expect(() => start('1', './main-runtime.js')).toThrow('Unavailable module: ./remote-only.js')
  })

  it('serves the host picker and bundled assets without exposing paths or desktop pages', () => {
    const origin = 'orca-remote://client'
    expect(allowRemoteRequest(`${origin}/remote-only.html`, 'mainFrame')).toBe(true)
    expect(bundledRemoteAsset(`${origin}/assets/client-123.js`)).toBe('assets/client-123.js')
    for (const path of [
      '/index.html',
      '/assets/../main.js',
      '/assets/%2e%2e%2fmain.js',
      '/assets/c:/test.js'
    ]) {
      expect(bundledRemoteAsset(`${origin}${path}`)).toBeNull()
    }
    expect(allowRemoteRequest('file:///workspace/private.txt', 'xhr')).toBe(false)
    expect(allowRemoteRequest('https://example.org/', 'mainFrame')).toBe(false)
    expect(allowRemoteRequest(`${origin}/remote-only.html`, 'subFrame')).toBe(false)
  })

  it('refuses local execution endpoints even after URL canonicalization', () => {
    for (const endpoint of [
      'ws://localhost.',
      'ws://localhost..',
      'ws://host.localhost..',
      'ws://127.1..',
      'ws://0.0.0.0..',
      'ws://[::ffff:0:127.0.0.1]',
      'ws://host.localhost',
      'ws://127.1',
      'wss://0x7f000001',
      'ws://[::1]',
      'ws://[::ffff:127.0.0.1]',
      'ws://0.0.0.0',
      'file:///test',
      'invalid'
    ]) {
      expect(allowRemoteRequest(endpoint, 'webSocket')).toBe(false)
    }
    expect(allowRemoteRequest('wss://remote.example.org/connect', 'webSocket')).toBe(true)
    expect(allowRemoteRequest('ws://192.168.1.2:6060', 'webSocket')).toBe(true)
  })
})
