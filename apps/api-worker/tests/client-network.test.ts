import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  getClientNetwork,
} from '../src/platform/client-network.js'

describe('getClientNetwork', () => {
  it('keeps IPv4 addresses', () => {
    expect(
      getClientNetwork('203.0.113.7'),
    ).toBe('203.0.113.7')
  })

  it.each([
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::6', '2001:db8:1:2::/64'],
    ['2001:db8::3:4:5:6', '2001:db8:0:0::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8::', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('reduces %s to %s', (address, network) => {
    expect(getClientNetwork(address)).toBe(
      network,
    )
  })
})
