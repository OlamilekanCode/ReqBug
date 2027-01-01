import {
  ApiErrorResponseSchema,
  CreateInboxResponseSchema,
} from '@reqbug/contracts'

import {
  listDurableObjectIds,
} from 'cloudflare:test'

import {
  env,
  exports,
} from 'cloudflare:workers'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  captureWebhook,
} from './support/api-worker-fixtures.js'

const LIMIT = 10

function createFrom(
  address: string,
): Promise<Response> {
  return exports.default.fetch(
    new Request(
      'https://reqbug.test/api/v1/inboxes',
      {
        method: 'POST',
        headers: {
          'cf-connecting-ip': address,
        },
      },
    ),
  )
}

/** The window can roll over once, which doubles what is accepted. */
async function createUntilLimited(
  address: string,
) {
  const accepted: Response[] = []

  while (accepted.length <= LIMIT * 2) {
    const response =
      await createFrom(address)

    if (response.status !== 201) {
      return { accepted, limited: response }
    }

    accepted.push(response)
  }

  throw new Error('The limit never applied.')
}

describe('inbox creation limit', () => {
  it('rejects excess inboxes without creating them', async () => {
    const { accepted, limited } =
      await createUntilLimited('203.0.113.1')

    expect(
      accepted.length,
    ).toBeGreaterThanOrEqual(LIMIT)

    expect(limited.status).toBe(429)
    expect(
      limited.headers.get('retry-after'),
    ).toBe('60')
    expect(
      ApiErrorResponseSchema.parse(
        await limited.json(),
      ).error.code,
    ).toBe('INBOX_CREATION_LIMITED')

    expect(
      await listDurableObjectIds(env.INBOXES),
    ).toHaveLength(accepted.length)
  })

  it('keeps existing inboxes and other networks working', async () => {
    const { accepted } =
      await createUntilLimited('203.0.113.2')

    const inbox =
      CreateInboxResponseSchema.parse(
        await accepted[0]?.json(),
      ).data

    await expect(
      captureWebhook({
        ingestUrl: inbox.ingestUrl,
        headers: {
          'cf-connecting-ip': '203.0.113.2',
        },
        body: 'still accepted',
      }),
    ).resolves.toMatch(/^whr_/u)

    expect(
      (await createFrom('203.0.113.3')).status,
    ).toBe(201)
  })

  it('treats an IPv6 /64 as one network', async () => {
    await createUntilLimited('2001:db8::1')

    expect(
      (await createFrom('2001:db8::2:0:0:1'))
        .status,
    ).toBe(429)
    expect(
      (await createFrom('2001:db8:0:1::1'))
        .status,
    ).toBe(201)
  })
})
