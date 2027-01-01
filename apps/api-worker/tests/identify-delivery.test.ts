import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  identifyDelivery,
} from '../src/capture/identify-delivery.js'

function identify(
  headers: Record<string, string>,
  body = '',
) {
  return identifyDelivery({
    headers: Object.entries(headers).map(
      ([name, value]) => ({ name, value }),
    ),
    body: new TextEncoder().encode(body),
  })
}

describe('identifyDelivery', () => {
  it.each([
    ['github', 'x-hub-signature-256'],
    ['stripe', 'stripe-signature'],
    ['shopify', 'x-shopify-hmac-sha256'],
    ['paystack', 'paystack-signature'],
    ['paystack', 'x-paystack-signature'],
    ['flutterwave', 'flutterwave-signature'],
  ])('detects %s from %s', (kind, header) => {
    expect(
      identify({ [header]: 'value' }).source,
    ).toEqual({
      kind,
      confidence: 'high',
      evidence: [`${header} header`],
    })
  })

  it('is less confident without a signature header', () => {
    expect(
      identify({ 'x-github-event': 'push' })
        .source,
    ).toMatchObject({
      kind: 'github',
      confidence: 'medium',
    })
  })

  it('reports unknown senders without evidence', () => {
    expect(
      identify(
        { 'user-agent': 'GitHub-Hookshot' },
        '{"id":"evt_1"}',
      ),
    ).toEqual({
      source: {
        kind: 'unknown',
        confidence: null,
        evidence: [],
      },
      deliveryId: null,
      eventId: null,
    })
  })

  it.each([
    'x-github-delivery',
    'x-shopify-webhook-id',
    'shopify-webhook-id',
    'webhook-id',
    'svix-id',
  ])('reads the delivery ID from %s', (header) => {
    expect(
      identify({ [header]: 'id-1' })
        .deliveryId,
    ).toBe('id-1')
  })

  it('reads the Shopify event ID', () => {
    expect(
      identify({
        'x-shopify-webhook-id': 'delivery',
        'x-shopify-event-id': 'event',
      }),
    ).toMatchObject({
      deliveryId: 'delivery',
      eventId: 'event',
    })
  })

  it.each([
    ['{"id":"evt_1AbC"}', 'evt_1AbC'],
    ['{"id":"cus_1"}', null],
    ['{"id":1}', null],
    ['{"id":"evt_1"', null],
    ['null', null],
    ['', null],
  ])(
    'reads the Stripe event ID from %s',
    (body, eventId) => {
      expect(
        identify(
          { 'stripe-signature': 't=1,v1=a' },
          body,
        ).eventId,
      ).toBe(eventId)
    },
  )

  it('ignores identifiers the contract does not allow', () => {
    for (const id of [
      '',
      'x'.repeat(257),
      'tab\tinside',
    ]) {
      expect(
        identify({ 'x-github-delivery': id })
          .deliveryId,
      ).toBeNull()
    }
  })
})
