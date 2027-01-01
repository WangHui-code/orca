// Keep this leaf independent of the desktop host graph. URL normalizes numeric and shortened IPv4.
export function isRemoteOnlyEndpoint(input: string): boolean {
  const endpoint = URL.parse(input)
  if (
    !endpoint ||
    (endpoint.protocol !== 'ws:' && endpoint.protocol !== 'wss:') ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  ) {
    return false
  }
  const host = endpoint.hostname.replace(/\.$/, '')
  return (
    Boolean(host) &&
    !endpoint.hostname.includes('..') &&
    ![
      'localhost',
      'localhost.localdomain',
      'localhost6',
      'localhost6.localdomain6',
      'ip6-localhost',
      'ip6-loopback',
      '0.0.0.0',
      '[::]',
      '[::1]',
      '[::ffff:0:0]'
    ].includes(host) &&
    !host.endsWith('.localhost') &&
    !/^127\.\d+\.\d+\.\d+$/.test(host) &&
    !/^\[::(?:ffff:(?:0:)?)?7f[\da-f]{2}:[\da-f]+\]$/.test(host)
  )
}
