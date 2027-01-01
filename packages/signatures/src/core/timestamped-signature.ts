import { concatBytes, hexToBytes } from './bytes.js'
import type { VerifyHmacInput } from './hmac.js'

export type TimestampedSignatureFailureReason =
  | 'missing-secret'
  | 'missing-signature'
  | 'invalid-signature-format'
  | 'signature-mismatch'
  | 'timestamp-outside-tolerance'

export type TimestampedSignatureVerificationResult =
  | {
      readonly verified: true
      readonly timestamp: number
      readonly ageSeconds: number
    }
  | {
      readonly verified: false
      readonly reason: Exclude<
        TimestampedSignatureFailureReason,
        'timestamp-outside-tolerance'
      >
    }
  | {
      readonly verified: false
      readonly reason: 'timestamp-outside-tolerance'
      readonly timestamp: number
      readonly ageSeconds: number
    }

export interface VerifyTimestampedSignatureInput {
  readonly secret: string
  readonly payload: Uint8Array
  readonly signatureHeader: string | null
  readonly currentTimeSeconds?: number
}

export interface TimestampedSignatureScheme {
  readonly verifyHmac: (input: VerifyHmacInput) => Promise<boolean>
  readonly signatureByteLength: number
  readonly toleranceSeconds: number
}

interface ParsedSignatureHeader {
  readonly timestamp: number
  readonly signatures: readonly Uint8Array[]
}

function parseSignatureHeader(
  header: string,
  signatureByteLength: number,
): ParsedSignatureHeader | null {
  let timestamp: number | null = null
  const signatures: Uint8Array[] = []

  for (const part of header.split(',')) {
    const segment = part.trim()
    const separatorIndex = segment.indexOf('=')

    if (separatorIndex <= 0) {
      continue
    }

    const key = segment.slice(0, separatorIndex)
    const value = segment.slice(separatorIndex + 1)

    if (key === 't') {
      if (timestamp !== null || !/^\d+$/.test(value)) {
        return null
      }

      const parsedTimestamp = Number(value)

      if (!Number.isSafeInteger(parsedTimestamp)) {
        return null
      }

      timestamp = parsedTimestamp
    }

    if (key === 'v1') {
      // Paystack puts the signing key's ID before the signature.
      const signature = hexToBytes(
        value.slice(value.lastIndexOf(':') + 1),
      )

      if (signature?.length === signatureByteLength) {
        signatures.push(signature)
      }
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return null
  }

  return {
    timestamp,
    signatures,
  }
}

/** Verifies `t=<unix seconds>,v1=<hex>` over `<t>.<raw body>`. */
export async function verifyTimestampedSignature(
  {
    secret,
    payload,
    signatureHeader,
    currentTimeSeconds,
  }: VerifyTimestampedSignatureInput,
  {
    verifyHmac,
    signatureByteLength,
    toleranceSeconds,
  }: TimestampedSignatureScheme,
): Promise<TimestampedSignatureVerificationResult> {
  if (secret.length === 0) {
    return {
      verified: false,
      reason: 'missing-secret',
    }
  }

  if (signatureHeader === null || signatureHeader.length === 0) {
    return {
      verified: false,
      reason: 'missing-signature',
    }
  }

  const parsedHeader = parseSignatureHeader(
    signatureHeader,
    signatureByteLength,
  )

  if (parsedHeader === null) {
    return {
      verified: false,
      reason: 'invalid-signature-format',
    }
  }

  const encoder = new TextEncoder()

  const signedPayload = concatBytes(
    encoder.encode(`${parsedHeader.timestamp}.`),
    payload,
  )

  const secretBytes = encoder.encode(secret)
  let signatureMatches = false

  for (const signature of parsedHeader.signatures) {
    const matches = await verifyHmac({
      secret: secretBytes,
      payload: signedPayload,
      signature,
    })

    if (matches) {
      signatureMatches = true
      break
    }
  }

  if (!signatureMatches) {
    return {
      verified: false,
      reason: 'signature-mismatch',
    }
  }

  const now =
    currentTimeSeconds ?? Math.floor(Date.now() / 1000)

  const ageSeconds = Math.abs(now - parsedHeader.timestamp)

  if (ageSeconds > toleranceSeconds) {
    return {
      verified: false,
      reason: 'timestamp-outside-tolerance',
      timestamp: parsedHeader.timestamp,
      ageSeconds,
    }
  }

  return {
    verified: true,
    timestamp: parsedHeader.timestamp,
    ageSeconds,
  }
}
