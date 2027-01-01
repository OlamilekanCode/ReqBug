import {
  ExtractedIdentifierSchema,
  type CaptureSource,
  type CaptureSourceKind,
} from '@reqbug/contracts'

import type {
  PreparedCaptureRequest,
} from './prepare-capture-request.js'

export interface DeliveryIdentity {
  readonly source: CaptureSource
  readonly deliveryId: string | null
  readonly eventId: string | null
}

interface ProviderHeaders {
  readonly kind: CaptureSourceKind
  readonly signature: readonly string[]
  readonly other: readonly string[]
}

const PROVIDER_HEADERS: readonly ProviderHeaders[] = [
  {
    kind: 'github',
    signature: [
      'x-hub-signature-256',
    ],
    other: [
      'x-github-event',
      'x-github-delivery',
    ],
  },
  {
    kind: 'stripe',
    signature: ['stripe-signature'],
    other: [],
  },
  {
    kind: 'shopify',
    signature: [
      'x-shopify-hmac-sha256',
    ],
    other: [
      'x-shopify-topic',
      'x-shopify-webhook-id',
      'shopify-webhook-id',
    ],
  },
  {
    kind: 'paystack',
    signature: [
      'paystack-signature',
      'x-paystack-signature',
    ],
    other: [],
  },
  {
    kind: 'flutterwave',
    signature: [
      'flutterwave-signature',
    ],
    other: ['verif-hash'],
  },
]

/** Headers whose value stays the same when a delivery is retried. */
const DELIVERY_ID_HEADERS = [
  'x-github-delivery',
  'x-shopify-webhook-id',
  'shopify-webhook-id',
  'webhook-id',
  'svix-id',
] as const

const EVENT_ID_HEADERS = [
  'x-shopify-event-id',
  'shopify-event-id',
] as const

const stripeEventIdPattern =
  /^evt_[A-Za-z0-9_]+$/u

function toIdentifier(
  value: unknown,
): string | null {
  return ExtractedIdentifierSchema
    .safeParse(value).data ?? null
}

function detectSource(
  headers: ReadonlyMap<string, string>,
): CaptureSource {
  for (const provider of PROVIDER_HEADERS) {
    const signatures =
      provider.signature.filter(
        (name) => headers.has(name),
      )

    const evidence = [
      ...signatures,
      ...provider.other.filter(
        (name) => headers.has(name),
      ),
    ]

    if (evidence.length > 0) {
      return {
        kind: provider.kind,
        confidence:
          signatures.length > 0
            ? 'high'
            : 'medium',
        evidence: evidence.map(
          (name) => `${name} header`,
        ),
      }
    }
  }

  return {
    kind: 'unknown',
    confidence: null,
    evidence: [],
  }
}

function readStripeEventId(
  body: Uint8Array,
): string | null {
  try {
    const event: unknown = JSON.parse(
      new TextDecoder().decode(body),
    )

    return typeof event === 'object' &&
      event !== null &&
      'id' in event &&
      typeof event.id === 'string' &&
      stripeEventIdPattern.test(event.id)
      ? toIdentifier(event.id)
      : null
  } catch {
    return null
  }
}

/**
 * Describes who appears to have sent a request and how they identify it.
 * Headers are claims, not proof; only signature verification is proof.
 */
export function identifyDelivery(
  capture: Pick<
    PreparedCaptureRequest,
    'headers' | 'body'
  >,
): DeliveryIdentity {
  const headers = new Map(
    capture.headers.map(
      ({ name, value }) => [name, value],
    ),
  )

  const readFirst = (
    names: readonly string[],
  ): string | null =>
    names
      .map((name) =>
        toIdentifier(headers.get(name)),
      )
      .find((id) => id !== null) ?? null

  const source = detectSource(headers)

  return {
    source,
    deliveryId:
      readFirst(DELIVERY_ID_HEADERS),
    eventId:
      source.kind === 'stripe'
        ? readStripeEventId(capture.body)
        : readFirst(EVENT_ID_HEADERS),
  }
}
