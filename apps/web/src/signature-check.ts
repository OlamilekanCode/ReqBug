import type { CapturedHeader } from '@reqbug/contracts'
import {
  SIGNATURE_PROVIDERS,
  verifyFlutterwaveSignature,
  verifyGenericHmacSha256Signature,
  verifyGitHubSignature,
  verifyPaystackLegacySignature,
  verifyPaystackSignature,
  verifyShopifySignature,
  verifyStripeSignature,
  type GenericHmacSignatureEncoding,
  type SignatureProviderId,
  type StripeSignatureFailureReason,
} from '@reqbug/signatures'

export interface GenericSignatureOptions {
  readonly headerName: string
  readonly encoding: GenericHmacSignatureEncoding
  readonly prefix: string
}

interface SignatureCheckInput {
  readonly providerId: SignatureProviderId
  readonly secret: string
  readonly payload: Uint8Array
  readonly headers: readonly CapturedHeader[]
  readonly receivedAt: string
  readonly generic: GenericSignatureOptions
}

export type SignatureCheckResult =
  | { readonly verified: true }
  | {
      readonly verified: false
      readonly reason: StripeSignatureFailureReason
    }

function findHeader(
  headers: readonly CapturedHeader[],
  name: string | null,
): string | null {
  const header = headers.find(
    (candidate) => candidate.name === name?.trim().toLowerCase(),
  )

  return header?.value ?? null
}

/** Picks the provider whose signature header the request carries. */
export function detectProvider(
  headers: readonly CapturedHeader[],
): SignatureProviderId {
  const match = SIGNATURE_PROVIDERS.find(
    (provider) => findHeader(headers, provider.signatureHeader) !== null,
  )

  return match?.id ?? 'generic-hmac-sha256'
}

export function checkSignature({
  providerId,
  secret,
  payload,
  headers,
  receivedAt,
  generic,
}: SignatureCheckInput): Promise<SignatureCheckResult> {
  const provider = SIGNATURE_PROVIDERS.find(({ id }) => id === providerId)
  const input = {
    secret,
    payload,
    signatureHeader: findHeader(headers, provider?.signatureHeader ?? null),
  }
  // Judge freshness at delivery, not at the time of inspection.
  const timestampedInput = {
    ...input,
    currentTimeSeconds: Math.floor(Date.parse(receivedAt) / 1000),
  }

  switch (providerId) {
    case 'github':
      return verifyGitHubSignature(input)

    case 'stripe':
      return verifyStripeSignature(timestampedInput)

    case 'shopify':
      return verifyShopifySignature(input)

    case 'paystack':
      return verifyPaystackSignature(timestampedInput)

    case 'paystack-legacy':
      return verifyPaystackLegacySignature(input)

    case 'flutterwave':
      return verifyFlutterwaveSignature(input)

    case 'generic-hmac-sha256':
      return verifyGenericHmacSha256Signature({
        ...input,
        signatureHeader: findHeader(headers, generic.headerName),
        encoding: generic.encoding,
        signaturePrefix: generic.prefix,
      })
  }
}
