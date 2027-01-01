import { describe, expect, it } from 'vitest'

import { readInboxLink } from '../src/inbox-link'

const token = 'a'.repeat(43)

describe('readInboxLink', () => {
  it('reads the inbox and its access token', () => {
    expect(
      readInboxLink(`https://reqbug.test/inboxes/ibx_1#access=${token}`),
    ).toEqual({ inboxId: 'ibx_1', readToken: token })
  })

  it.each([
    '/',
    '/inboxes/ibx_1',
    '/inboxes/ibx_1#access=short',
    `/inboxes/ibx_1?access=${token}`,
    `/inboxes/ibx%201#access=${token}`,
    `/inboxes/ibx_1/more#access=${token}`,
  ])('rejects %s', (path) => {
    expect(readInboxLink(`https://reqbug.test${path}`)).toBeNull()
  })
})
