import { verifyHmacSha512 } from '../core/hmac.js'

import {
  verifyTimestampedSignature,
  type TimestampedSignatureFailureReason,
  type TimestampedSignatureVerificationResult,
  type VerifyTimestampedSignatureInput,
} from '../core/timestamped-signature.js'

export const DEFAULT_PAYSTACK_TOLERANCE_SECONDS = 300

export type PaystackSignatureFailureReason =
  TimestampedSignatureFailureReason

export type PaystackSignatureVerificationResult =
  TimestampedSignatureVerificationResult

export type VerifyPaystackSignatureInput =
  VerifyTimestampedSignatureInput

export function verifyPaystackSignature(
  input: VerifyPaystackSignatureInput,
): Promise<PaystackSignatureVerificationResult> {
  return verifyTimestampedSignature(input, {
    verifyHmac: verifyHmacSha512,
    signatureByteLength: 64,
    toleranceSeconds: DEFAULT_PAYSTACK_TOLERANCE_SECONDS,
  })
}
