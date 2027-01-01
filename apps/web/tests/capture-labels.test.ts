import type { CaptureSummary } from '@reqbug/contracts'
import { describe, expect, it } from 'vitest'

import { describeCapture, describeDelivery } from '../src/capture-labels'

function capture(overrides: Partial<CaptureSummary> = {}): CaptureSummary {
  return {
    id: 'whr_1',
    sequence: 1,
    receivedAt: '2026-08-01T00:00:00.000Z',
    method: 'POST',
    path: '/',
    contentType: null,
    bodyBytes: 0,
    bodySha256: 'a'.repeat(43),
    source: { kind: 'unknown', confidence: null, evidence: [] },
    deliveryId: null,
    eventId: null,
    retry: {
      groupKey: 'key',
      classification: 'unique',
      attempt: 1,
      groupSize: 1,
    },
    ...overrides,
  }
}

describe('capture labels', () => {
  it('says nothing about an unknown, unique request', () => {
    expect(describeCapture(capture())).toBeNull()
    expect(describeDelivery(capture())).toEqual([])
  })

  it('separates definite repeats from possible ones', () => {
    const retry = { groupKey: 'key', attempt: 2, groupSize: 3 }

    expect(
      describeCapture(
        capture({
          source: {
            kind: 'github',
            confidence: 'high',
            evidence: ['x-hub-signature-256 header'],
          },
          retry: { ...retry, classification: 'definite' },
        }),
      ),
    ).toBe('GitHub · Delivery 2 of 3')

    expect(
      describeCapture(
        capture({ retry: { ...retry, classification: 'probable' } }),
      ),
    ).toBe('Possible repeat 2 of 3')
  })

  it('lists only the identifiers a provider sent', () => {
    expect(describeDelivery(capture({ eventId: 'evt_1' }))).toEqual([
      { name: 'Event ID', value: 'evt_1' },
    ])
  })
})
