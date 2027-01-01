import { isRemoteOnlyEndpoint } from '#shared/remote-runtime/pairing/remote-only-endpoint'

const origin = 'orca-remote://client/'
export const remoteHome = `${origin}remote-only.html`

// No decoding or path resolution on renderer input. Only the entry and emitted assets are served.
export function bundledRemoteAsset(url: string): string | null {
  if (url === remoteHome) {
    return 'remote-only.html'
  }
  const asset = url.slice(origin.length)
  return url.startsWith(origin) &&
    /^assets\/[\w.-]+\.(?:css|js|woff2?|webp|png|svg|wasm)$/.test(asset)
    ? asset
    : null
}

export function allowRemoteRequest(url: string, resourceType: string): boolean {
  if (resourceType === 'mainFrame') {
    return url === remoteHome
  }
  if (resourceType === 'webSocket') {
    return isRemoteOnlyEndpoint(url)
  }
  return resourceType !== 'subFrame' && bundledRemoteAsset(url) !== null
}
