import type { CaptureSummary, LiveEvent } from '@reqbug/contracts'
import { describe, expect, it } from 'vitest'

import {
  inboxReducer,
  initialInboxState,
  type InboxAction,
  type InboxMetadata,
  type InboxState,
} from '../src/inbox-state'

const metadata: InboxMetadata = {
  inboxId: 'ibx_test',
  createdAt: '2027-01-01T10:00:00.000Z',
  expiresAt: '2027-01-02T10:00:00.000Z',
  status: 'active',
  storedRequestCount: 0,
  lifetimeRequestCount: 0,
  requestLimit: 50,
  bodyByteLimit: 262_144,
}

function at(second: number): string {
  return new Date(Date.UTC(2027, 0, 1, 11, 0, second)).toISOString()
}

/** Received `sequence` seconds past the hour. */
function capture(sequence: number): CaptureSummary {
  return {
    id: `whr_${sequence}`,
    sequence,
    receivedAt: at(sequence),
    method: 'POST',
    path: '/',
    contentType: null,
    bodyBytes: 0,
    bodySha256: 'x'.repeat(43),
    source: { kind: 'unknown', confidence: null, evidence: [] },
    deliveryId: null,
    eventId: null,
    retry: {
      groupKey: `key-${sequence}`,
      classification: 'unique',
      attempt: 1,
      groupSize: 1,
    },
  }
}

function live(event: Pick<LiveEvent, 'type' | 'data'>): InboxAction {
  return {
    type: 'live-event',
    event: { version: 1, occurredAt: at(0), ...event } as LiveEvent,
  }
}

const created = (sequence: number) =>
  live({ type: 'request.created', data: capture(sequence) })

const cleared = (second: number) =>
  live({ type: 'inbox.cleared', data: { clearedAt: at(second) } })

const synced = (...sequences: number[]): InboxAction => ({
  type: 'synced',
  metadata,
  captures: sequences.map(capture),
})

const syncStarted: InboxAction = { type: 'sync-started' }

function reduce(...actions: InboxAction[]): InboxState {
  return actions.reduce(inboxReducer, initialInboxState)
}

function sequences(state: InboxState): number[] {
  return state.captures.map(({ sequence }) => sequence)
}

describe('inboxReducer', () => {
  it('orders captures newest first without duplicates', () => {
    const state = reduce(
      syncStarted,
      synced(2, 1),
      created(4),
      created(3),
      created(4),
    )

    expect(sequences(state)).toEqual([4, 3, 2, 1])
  })

  it('keeps captures that arrive while a sync is running', () => {
    const state = reduce(syncStarted, created(3), synced(2, 1))

    expect(sequences(state)).toEqual([3, 2, 1])
  })

  it('updates earlier captures when a repeat arrives', () => {
    const repeat = (sequence: number, attempt: number): CaptureSummary => ({
      ...capture(sequence),
      retry: {
        groupKey: 'repeated',
        classification: attempt === 1 ? 'unique' : 'definite',
        attempt,
        groupSize: attempt,
      },
    })
    const announce = (data: CaptureSummary) =>
      live({ type: 'request.created', data })

    const state = reduce(
      syncStarted,
      announce(repeat(1, 1)),
      announce(capture(2)),
      announce(repeat(3, 2)),
      synced(),
    )

    expect(
      state.captures.map(({ retry }) => [
        retry.classification,
        retry.attempt,
        retry.groupSize,
      ]),
    ).toEqual([
      ['definite', 2, 2],
      ['unique', 1, 1],
      ['definite', 1, 2],
    ])
  })

  it('drops captures that were cleared while disconnected', () => {
    const state = reduce(syncStarted, synced(2, 1), syncStarted, synced())

    expect(sequences(state)).toEqual([])
  })

  it('ignores listed captures older than a clear', () => {
    const state = reduce(
      syncStarted,
      created(2),
      cleared(3),
      created(4),
      synced(2, 1),
    )

    expect(sequences(state)).toEqual([4])
  })

  it('keeps the current captures when a sync fails', () => {
    const state = reduce(syncStarted, synced(1), syncStarted, {
      type: 'sync-failed',
    })

    expect(sequences(state)).toEqual([1])
    expect(state.syncFailed).toBe(true)
    expect(inboxReducer(state, synced(1)).syncFailed).toBe(false)
  })

  it('flags an upcoming expiry', () => {
    const state = reduce(
      live({
        type: 'inbox.expiring',
        data: { expiresAt: metadata.expiresAt },
      }),
    )

    expect(state.expiring).toBe(true)
  })

  it('never leaves the ended status', () => {
    const state = reduce(
      { type: 'live-status', status: 'ended' },
      { type: 'live-status', status: 'reconnecting' },
    )

    expect(state.live).toBe('ended')
  })
})
