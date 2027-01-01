import type {
  CaptureRetry,
  CaptureSummary,
  InboxMetadataResponse,
  LiveEvent,
} from '@reqbug/contracts'

import type { LiveStatus } from './live-connection'

export type InboxMetadata = InboxMetadataResponse['data']

export interface InboxState {
  readonly metadata: InboxMetadata | null
  /** Newest first. */
  readonly captures: readonly CaptureSummary[]
  /** Captures announced while a sync is running; null when none is. */
  readonly arrivedDuringSync: readonly CaptureSummary[] | null
  readonly clearedAt: string | null
  readonly expiring: boolean
  readonly live: LiveStatus
  readonly syncFailed: boolean
}

export type InboxAction =
  | { readonly type: 'sync-started' }
  | {
      readonly type: 'synced'
      readonly metadata: InboxMetadata
      readonly captures: readonly CaptureSummary[]
    }
  | { readonly type: 'sync-failed' }
  | { readonly type: 'live-status'; readonly status: LiveStatus }
  | { readonly type: 'live-event'; readonly event: LiveEvent }

export const initialInboxState: InboxState = {
  metadata: null,
  captures: [],
  arrivedDuringSync: null,
  clearedAt: null,
  expiring: false,
  live: 'connecting',
  syncFailed: false,
}

function mergeCaptures(
  ...lists: readonly (readonly CaptureSummary[])[]
): readonly CaptureSummary[] {
  const bySequence = new Map(
    lists.flat().map((capture) => [capture.sequence, capture]),
  )
  const captures = [...bySequence.values()].sort(
    (left, right) => right.sequence - left.sequence,
  )

  // Only the newest capture of a repeat group knows the group's full size.
  const newestRetries = new Map<string, CaptureRetry>()

  for (const { retry } of captures) {
    if (!newestRetries.has(retry.groupKey)) {
      newestRetries.set(retry.groupKey, retry)
    }
  }

  return captures.map((capture) => {
    const { classification, groupSize } =
      newestRetries.get(capture.retry.groupKey) ?? capture.retry

    return {
      ...capture,
      retry: { ...capture.retry, classification, groupSize },
    }
  })
}

function applyEvent(state: InboxState, event: LiveEvent): InboxState {
  switch (event.type) {
    case 'request.created':
      return {
        ...state,
        captures: mergeCaptures(state.captures, [event.data]),
        arrivedDuringSync: state.arrivedDuringSync && [
          ...state.arrivedDuringSync,
          event.data,
        ],
      }

    case 'inbox.cleared':
      return {
        ...state,
        captures: [],
        arrivedDuringSync: state.arrivedDuringSync && [],
        clearedAt: event.data.clearedAt,
      }

    case 'inbox.expiring':
      return { ...state, expiring: true }

    default:
      return state
  }
}

export function inboxReducer(
  state: InboxState,
  action: InboxAction,
): InboxState {
  switch (action.type) {
    case 'sync-started':
      return { ...state, arrivedDuringSync: [] }

    case 'synced': {
      // The list may have been read just before a clear was announced.
      const clearedAtMs = Date.parse(state.clearedAt ?? '')
      const listed = action.captures.filter(
        (capture) => !(Date.parse(capture.receivedAt) <= clearedAtMs),
      )

      return {
        ...state,
        metadata: action.metadata,
        captures: mergeCaptures(listed, state.arrivedDuringSync ?? []),
        arrivedDuringSync: null,
        syncFailed: false,
      }
    }

    case 'sync-failed':
      return { ...state, arrivedDuringSync: null, syncFailed: true }

    case 'live-status':
      return state.live === 'ended'
        ? state
        : { ...state, live: action.status }

    case 'live-event':
      return applyEvent(state, action.event)
  }
}
