import { createHmac } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { checkSignature, detectProvider } from '../src/signature-check'

const secret = 'test-secret'
const receivedAt = '2027-01-01T10:00:00.000Z'
const receivedAtSeconds = Date.parse(receivedAt) / 1000
const payload = new Uint8Array([0, 255, 10, 123])
const generic = {
  headerName: 'X-Signature',
  encoding: 'hex',
  prefix: 'v0=',
} as const

function sign(
  algorithm: 'sha256' | 'sha512',
  encoding: 'hex' | 'base64',
  data: Uint8Array = payload,
): string {
  return createHmac(algorithm, secret).update(data).digest(encoding)
}

function timestamped(
  algorithm: 'sha256' | 'sha512',
  timestamp: number,
  keyId = '',
): string {
  const signed = Buffer.concat([Buffer.from(`${timestamp}.`), payload])

  return `t=${timestamp},v1=${keyId}${sign(algorithm, 'hex', signed)}`
}

const base = { secret, payload, receivedAt, generic }

describe('signature checks', () => {
  it.each([
    ['github', 'x-hub-signature-256', `sha256=${sign('sha256', 'hex')}`],
    [
      'stripe',
      'stripe-signature',
      timestamped('sha256', receivedAtSeconds),
    ],
    ['shopify', 'x-shopify-hmac-sha256', sign('sha256', 'base64')],
    [
      'paystack',
      'paystack-signature',
      timestamped('sha512', receivedAtSeconds, 'whk_1:'),
    ],
    ['paystack-legacy', 'x-paystack-signature', sign('sha512', 'hex')],
    ['flutterwave', 'flutterwave-signature', sign('sha256', 'base64')],
    ['generic-hmac-sha256', 'x-signature', `v0=${sign('sha256', 'hex')}`],
  ] as const)('detects and verifies %s', async (providerId, name, value) => {
    const headers = [{ name, value }]

    expect(detectProvider(headers)).toBe(providerId)

    await expect(
      checkSignature({ ...base, providerId, headers }),
    ).resolves.toMatchObject({ verified: true })

    await expect(
      checkSignature({ ...base, providerId, headers, secret: 'wrong' }),
    ).resolves.toEqual({ verified: false, reason: 'signature-mismatch' })

    await expect(
      checkSignature({ ...base, providerId, headers: [] }),
    ).resolves.toEqual({ verified: false, reason: 'missing-signature' })
  })

  it('prefers the current Paystack scheme when both are sent', () => {
    expect(
      detectProvider([
        { name: 'x-paystack-signature', value: 'legacy' },
        { name: 'paystack-signature', value: 'current' },
      ]),
    ).toBe('paystack')
  })

  it.each([
    ['stripe', 'stripe-signature', 'sha256'],
    ['paystack', 'paystack-signature', 'sha512'],
  ] as const)(
    'rejects a %s timestamp that was stale on arrival',
    async (providerId, name, algorithm) => {
      const value = timestamped(algorithm, receivedAtSeconds - 301)

      await expect(
        checkSignature({ ...base, providerId, headers: [{ name, value }] }),
      ).resolves.toMatchObject({
        verified: false,
        reason: 'timestamp-outside-tolerance',
      })
    },
  )
})
