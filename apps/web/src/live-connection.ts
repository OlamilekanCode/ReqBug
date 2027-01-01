import {
  LIVE_CLOSE_CODES,
  LIVE_HEARTBEAT_REQUEST,
  LIVE_HEARTBEAT_RESPONSE,
  LiveEventSchema,
  type LiveEvent,
} from '@reqbug/contracts'

import { isInboxGone } from './inbox-client'

export const HEARTBEAT_INTERVAL_MS = 25_000
export const MAX_RETRY_DELAY_MS = 30_000

const BASE_RETRY_DELAY_MS = 1_000

export type LiveStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'limited'
  | 'ended'

interface LiveConnectionOptions {
  readonly openSocket: () => Promise<WebSocket>
  readonly onEvent: (event: LiveEvent) => void
  readonly onStatus: (status: LiveStatus) => void
}

function parseEvent(data: unknown): LiveEvent | null {
  try {
    return LiveEventSchema.parse(JSON.parse(String(data)))
  } catch {
    return null
  }
}

/** The server's last word on an inbox; the close that follows can lag. */
function isFinalEvent(event: LiveEvent): boolean {
  return (
    event.type === 'inbox.deleted' ||
    (event.type === 'session.error' && event.data.code === 'INBOX_GONE')
  )
}

/**
 * Keeps one live connection open until the inbox ends or the returned
 * function is called. Every attempt opens a new socket with a new ticket.
 */
export function connectLive({
  openSocket,
  onEvent,
  onStatus,
}: LiveConnectionOptions): () => void {
  let stopped = false
  let failedAttempts = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let closeCurrent: (() => void) | undefined

  function stop() {
    stopped = true
    clearTimeout(retryTimer)
    closeCurrent?.()
  }

  function end() {
    stop()
    onStatus('ended')
  }

  function retry(status: 'reconnecting' | 'limited') {
    const backoff = Math.min(
      BASE_RETRY_DELAY_MS * 2 ** failedAttempts,
      MAX_RETRY_DELAY_MS,
    )

    failedAttempts += 1
    onStatus(status)

    retryTimer = setTimeout(
      open,
      status === 'limited'
        ? MAX_RETRY_DELAY_MS
        : backoff * (0.5 + Math.random() / 2),
    )
  }

  async function open() {
    try {
      const socket = await openSocket()

      if (stopped) {
        socket.close()
      } else {
        attach(socket)
      }
    } catch (error) {
      if (stopped) {
        return
      }

      if (isInboxGone(error)) {
        end()
      } else {
        retry('reconnecting')
      }
    }
  }

  function attach(socket: WebSocket) {
    const listeners = new AbortController()
    let heardSinceHeartbeat = true

    const detach = () => {
      listeners.abort()
      clearInterval(heartbeat)
      closeCurrent = undefined
      socket.close()
    }

    const heartbeat = setInterval(() => {
      if (!heardSinceHeartbeat) {
        detach()
        retry('reconnecting')
      } else if (socket.readyState === WebSocket.OPEN) {
        heardSinceHeartbeat = false
        socket.send(LIVE_HEARTBEAT_REQUEST)
      }
    }, HEARTBEAT_INTERVAL_MS)

    closeCurrent = detach

    socket.addEventListener(
      'message',
      ({ data }) => {
        heardSinceHeartbeat = true

        const event =
          data === LIVE_HEARTBEAT_RESPONSE ? null : parseEvent(data)

        if (event === null) {
          return
        }

        if (event.type === 'session.ready') {
          failedAttempts = 0
          onStatus('live')
        }

        onEvent(event)

        if (isFinalEvent(event)) {
          end()
        }
      },
      { signal: listeners.signal },
    )

    socket.addEventListener(
      'close',
      ({ code }) => {
        detach()

        if (code === LIVE_CLOSE_CODES.inboxGone) {
          end()
        } else {
          retry(
            code === LIVE_CLOSE_CODES.connectionLimitReached
              ? 'limited'
              : 'reconnecting',
          )
        }
      },
      { signal: listeners.signal },
    )
  }

  onStatus('connecting')

  // Deferred so that an immediate stop never spends one of the few tickets.
  retryTimer = setTimeout(open, 0)

  return stop
}
