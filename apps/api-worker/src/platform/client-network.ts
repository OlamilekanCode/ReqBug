/**
 * Identifies the network a client connects from. An IPv6 client can usually
 * rotate through a whole /64, so its address is reduced to that prefix.
 */
export function getClientNetwork(
  address: string,
): string {
  if (!address.includes(':')) {
    return address
  }

  const [start = '', end] =
    address.split('::')

  const groups =
    start.split(':').filter(Boolean)

  if (end !== undefined) {
    const endLength =
      end.split(':').filter(Boolean).length

    while (groups.length + endLength < 8) {
      groups.push('0')
    }
  }

  return `${groups.slice(0, 4).join(':')}::/64`
}
