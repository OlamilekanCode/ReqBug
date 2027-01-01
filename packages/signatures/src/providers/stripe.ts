import { verifyHmacSha256 } from '../core/hmac.js'

import {
  verifyTimestampedSignature,
  type TimestampedSignatureFailureReason,
  type TimestampedSignatureVerificationResult,
  type VerifyTimestampedSignatureInput,
} from '../core/timestamped-signature.js'

export const DEFAULT_STRIPE_TOLERANCE_SECONDS = 300

export type StripeSignatureFailureReason =
  TimestampedSignatureFailureReason

export type StripeSignatureVerificationResult =
  TimestampedSignatureVerificationResult

export type VerifyStripeSignatureInput =
  VerifyTimestampedSignatureInput

export function verifyStripeSignature(
  input: VerifyStripeSignatureInput,
): Promise<StripeSignatureVerificationResult> {
  return verifyTimestampedSignature(input, {
    verifyHmac: verifyHmacSha256,
    signatureByteLength: 32,
    toleranceSeconds: DEFAULT_STRIPE_TOLERANCE_SECONDS,
  })
}
