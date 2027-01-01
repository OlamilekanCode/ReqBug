import { describe, expect, it } from 'vitest'

import { verifyPaystackSignature } from '../src/providers/paystack.js'

const encoder = new TextEncoder()

const secret = 'whsec_test_secret'
const timestamp = 1_700_000_000

const payload = encoder.encode(
  '{"event":"charge.success","data":{"reference":"reqbug-001"}}',
)

// Generated with: openssl dgst -sha512 -hmac <secret>
const validSignature =
  '44f102d86f9f03b9cb9308cd5c5a3676' +
  'e71ab5093aa6d4e5463b1ee380cf31aa' +
  'a4c9252111a838f49789f5381967ef54' +
  'bcf7974f7aaa6ed4abbcefe5a323335c'

const otherSignature = '0'.repeat(128)

function verify(
  signatureHeader: string | null,
  overrides: Partial<
    Parameters<typeof verifyPaystackSignature>[0]
  > = {},
) {
  return verifyPaystackSignature({
    secret,
    payload,
    signatureHeader,
    currentTimeSeconds: timestamp,
    ...overrides,
  })
}

describe('verifyPaystackSignature', () => {
  it.each([
    ['a key ID', `t=${timestamp},v1=whk_1:${validSignature}`],
    ['no key ID', `t=${timestamp},v1=${validSignature}`],
    [
      'two secrets during a rotation',
      `t=${timestamp},v1=whk_1:${otherSignature},v1=whk_2:${validSignature}`,
    ],
    [
      'unknown fields',
      `t=${timestamp}, v2=later, v1=whk_1:${validSignature}`,
    ],
  ])('accepts a signature with %s', async (_, header) => {
    expect(await verify(header)).toEqual({
      verified: true,
      timestamp,
      ageSeconds: 0,
    })
  })

  const validHeader = `t=${timestamp},v1=whk_1:${validSignature}`

  it.each([
    ['payload', validHeader, { payload: encoder.encode('{}') }],
    ['secret', validHeader, { secret: 'whsec_other' }],
    [
      'timestamp',
      validHeader.replace(`${timestamp}`, `${timestamp + 1}`),
      {},
    ],
  ])('rejects an altered %s', async (_, header, overrides) => {
    expect(await verify(header, overrides)).toEqual({
      verified: false,
      reason: 'signature-mismatch',
    })
  })

  it('accepts timestamps up to five minutes away', async () => {
    for (const offset of [-300, 300]) {
      expect(
        await verify(validHeader, {
          currentTimeSeconds: timestamp + offset,
        }),
      ).toMatchObject({ verified: true })
    }

    for (const offset of [-301, 301]) {
      expect(
        await verify(validHeader, {
          currentTimeSeconds: timestamp + offset,
        }),
      ).toEqual({
        verified: false,
        reason: 'timestamp-outside-tolerance',
        timestamp,
        ageSeconds: 301,
      })
    }
  })

  it.each([
    ['a legacy signature', validSignature],
    ['no timestamp', `v1=whk_1:${validSignature}`],
    ['no signature', `t=${timestamp}`],
    ['a short signature', `t=${timestamp},v1=whk_1:00`],
    ['a repeated timestamp', `t=1,${validHeader}`],
  ])('rejects a header with %s', async (_, header) => {
    expect(await verify(header)).toEqual({
      verified: false,
      reason: 'invalid-signature-format',
    })
  })

  it('reports a missing secret or signature', async () => {
    expect(await verify(validHeader, { secret: '' })).toEqual({
      verified: false,
      reason: 'missing-secret',
    })

    expect(await verify(null)).toEqual({
      verified: false,
      reason: 'missing-signature',
    })
  })
})
