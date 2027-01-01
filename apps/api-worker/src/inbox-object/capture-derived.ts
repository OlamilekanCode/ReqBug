import {
  CaptureBodyViewSchema,
  type CaptureBodyView,
  type RetryClassification,
} from '@reqbug/contracts'

import type {
  DeliveryIdentity,
} from '../capture/identify-delivery.js'

import type {
  PreparedCaptureRequest,
} from '../capture/prepare-capture-request.js'

import {
  bytesToBase64Url,
  sha256Bytes,
} from '../platform/crypto.js'

const textEncoder = new TextEncoder()

const fatalUtf8Decoder =
  new TextDecoder(
    'utf-8',
    {
      fatal: true,
      ignoreBOM: false,
    },
  )

export interface RetryGroup {
  readonly key: string
  /** How every capture in the group is classified once it repeats. */
  readonly repeatClassification:
    Exclude<RetryClassification, 'unique'>
}

/**
 * Provider IDs identify a repeat with certainty. Without one, an identical
 * request is only a probable repeat.
 */
export async function createRetryGroup(
  capture: PreparedCaptureRequest,
  bodySha256: Uint8Array,
  identity: DeliveryIdentity,
): Promise<RetryGroup> {
  const id =
    identity.deliveryId ??
    identity.eventId

  const digest = async (
    parts: readonly string[],
  ) =>
    bytesToBase64Url(
      await sha256Bytes(
        textEncoder.encode(
          parts.join('\n'),
        ),
      ),
    )

  if (id !== null) {
    return {
      key:
        'delivery:' +
        await digest([
          identity.source.kind,
          id,
        ]),
      repeatClassification: 'definite',
    }
  }

  return {
    key:
      'fingerprint:' +
      await digest([
        capture.method,
        capture.path,
        JSON.stringify(capture.query),
        bytesToBase64Url(bodySha256),
      ]),
    repeatClassification: 'probable',
  }
}

export function createCaptureBodyView(
  body: Uint8Array,
  downloadUrl: string,
): CaptureBodyView {
  let text: string

  try {
    text =
      fatalUtf8Decoder.decode(body)
  } catch {
    return CaptureBodyViewSchema.parse({
      encoding: 'binary',
      downloadUrl,
    })
  }

  try {
    const json: unknown =
      JSON.parse(text)

    return CaptureBodyViewSchema.parse({
      encoding: 'utf-8',
      text,
      json,
      jsonDerived: true,
      downloadUrl,
    })
  } catch {
    return CaptureBodyViewSchema.parse({
      encoding: 'utf-8',
      text,
      jsonDerived: false,
      downloadUrl,
    })
  }
}
