import type {
  CaptureRetry,
  CaptureSource,
  CaptureSummary,
} from '@reqbug/contracts'

const sourceNames: Record<CaptureSource['kind'], string | null> = {
  github: 'GitHub',
  stripe: 'Stripe',
  shopify: 'Shopify',
  paystack: 'Paystack',
  flutterwave: 'Flutterwave',
  generic: null,
  unknown: null,
}

function describeSource(source: CaptureSource): string | null {
  return sourceNames[source.kind]
}

function describeRepeat(retry: CaptureRetry): string | null {
  const position = `${retry.attempt} of ${retry.groupSize}`

  switch (retry.classification) {
    case 'unique':
      return null

    case 'probable':
      return `Possible repeat ${position}`

    case 'definite':
      return `Delivery ${position}`
  }
}

export function describeCapture(capture: CaptureSummary): string | null {
  const labels = [
    describeSource(capture.source),
    describeRepeat(capture.retry),
  ].filter((label) => label !== null)

  return labels.length === 0 ? null : labels.join(' · ')
}

export function describeDelivery(
  capture: CaptureSummary,
): readonly { readonly name: string; readonly value: string }[] {
  const fields: readonly (readonly [string, string | null])[] = [
    ['Provider', describeSource(capture.source)],
    ['Delivery ID', capture.deliveryId],
    ['Event ID', capture.eventId],
    ['Repeat', describeRepeat(capture.retry)],
  ]

  return fields.flatMap(([name, value]) =>
    value === null ? [] : [{ name, value }],
  )
}
