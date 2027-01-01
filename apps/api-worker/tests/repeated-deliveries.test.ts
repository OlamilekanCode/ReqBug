import {
  CaptureDetailSchema,
  CaptureListResponseSchema,
} from '@reqbug/contracts'

import {
  exports,
} from 'cloudflare:workers'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  authorizedRequest,
  captureWebhook,
  createTestInbox,
} from './support/api-worker-fixtures.js'

type TestInbox =
  Awaited<ReturnType<typeof createTestInbox>>

function requestsUrl(
  inbox: TestInbox,
  suffix = '',
): string {
  return `https://reqbug.test/api/v1/inboxes/${inbox.inboxId}/requests${suffix}`
}

async function send(
  inbox: TestInbox,
  headers: Record<string, string>,
  body: string,
): Promise<string> {
  return captureWebhook({
    ingestUrl: inbox.ingestUrl,
    headers,
    body,
  })
}

/** Oldest first, as [classification, attempt, groupSize]. */
async function readRetries(
  inbox: TestInbox,
) {
  const response =
    await exports.default.fetch(
      authorizedRequest(
        requestsUrl(inbox),
        inbox.readToken,
      ),
    )

  return CaptureListResponseSchema
    .parse(await response.json())
    .data
    .map(({ retry }) => [
      retry.classification,
      retry.attempt,
      retry.groupSize,
    ])
    .reverse()
}

describe('repeated deliveries', () => {
  it('groups captures that share a delivery ID', async () => {
    const inbox = await createTestInbox()
    const headers = {
      'x-github-event': 'push',
      'x-github-delivery': 'delivery-1',
    }

    await send(inbox, headers, 'first')

    expect(await readRetries(inbox)).toEqual([
      ['unique', 1, 1],
    ])

    await send(inbox, headers, 'second')
    await send(inbox, headers, 'third')

    expect(await readRetries(inbox)).toEqual([
      ['definite', 1, 3],
      ['definite', 2, 3],
      ['definite', 3, 3],
    ])
  })

  it('never groups different delivery IDs', async () => {
    const inbox = await createTestInbox()

    for (const id of ['one', 'two']) {
      await send(
        inbox,
        { 'x-github-delivery': id },
        'same body',
      )
    }

    await send(
      inbox,
      { 'webhook-id': 'one' },
      'same body',
    )

    expect(await readRetries(inbox)).toEqual([
      ['unique', 1, 1],
      ['unique', 1, 1],
      ['unique', 1, 1],
    ])
  })

  it('groups Stripe retries by event ID', async () => {
    const inbox = await createTestInbox()

    // Stripe signs every attempt again, so the header differs.
    for (const signature of ['t=1', 't=2']) {
      await send(
        inbox,
        { 'stripe-signature': signature },
        '{"id":"evt_1"}',
      )
    }

    expect(await readRetries(inbox)).toEqual([
      ['definite', 1, 2],
      ['definite', 2, 2],
    ])
  })

  it('marks identical requests without an ID as probable', async () => {
    const inbox = await createTestInbox()
    const headers = {
      'x-paystack-signature': 'signature',
    }

    await send(inbox, headers, 'same')
    await send(inbox, headers, 'different')
    await send(inbox, headers, 'same')

    expect(await readRetries(inbox)).toEqual([
      ['probable', 1, 2],
      ['unique', 1, 1],
      ['probable', 2, 2],
    ])
  })

  it('does not group requests with different queries', async () => {
    const inbox = await createTestInbox()

    for (const query of ['?page=1', '?page=2']) {
      await exports.default.fetch(
        new Request(inbox.ingestUrl + query, {
          method: 'POST',
          body: 'same',
        }),
      )
    }

    expect(await readRetries(inbox)).toEqual([
      ['unique', 1, 1],
      ['unique', 1, 1],
    ])
  })

  it('exposes the source and IDs in the detail', async () => {
    const inbox = await createTestInbox()

    const requestId = await send(
      inbox,
      {
        'x-github-event': 'push',
        'x-github-delivery': 'delivery-1',
      },
      '{}',
    )

    const response =
      await exports.default.fetch(
        authorizedRequest(
          requestsUrl(inbox, `/${requestId}`),
          inbox.readToken,
        ),
      )

    expect(
      CaptureDetailSchema.parse(
        await response.json(),
      ),
    ).toMatchObject({
      source: {
        kind: 'github',
        confidence: 'medium',
      },
      deliveryId: 'delivery-1',
      eventId: null,
    })
  })

  it('starts counting again after a clear', async () => {
    const inbox = await createTestInbox()
    const headers = { 'webhook-id': 'msg_1' }

    await send(inbox, headers, 'before')

    await exports.default.fetch(
      new Request(requestsUrl(inbox), {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${inbox.readToken}`,
        },
      }),
    )

    await send(inbox, headers, 'after')

    expect(await readRetries(inbox)).toEqual([
      ['unique', 1, 1],
    ])
  })
})
