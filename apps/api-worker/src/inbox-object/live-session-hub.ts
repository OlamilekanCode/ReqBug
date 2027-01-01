import {
  LIVE_CLOSE_CODES,
  LIVE_HEARTBEAT_REQUEST,
  LIVE_HEARTBEAT_RESPONSE,
  LIVE_PROTOCOL_VERSION,
  LIVE_SUBPROTOCOL,
  LiveEventSchema,
  type CaptureSummary,
  type LiveEvent,
} from '@reqbug/contracts'

import type {
  InboxLifecycleNotifier,
  InboxTerminationReason,
} from '@reqbug/core'

type LiveEventPayload =
  LiveEvent extends infer Event
    ? Event extends LiveEvent
      ? Pick<Event, 'type' | 'data'>
      : never
    : never

function serializeEvent(
  payload: LiveEventPayload,
  occurredAtMs: number,
): string {
  return JSON.stringify(
    LiveEventSchema.parse({
      version: LIVE_PROTOCOL_VERSION,
      occurredAt:
        toIsoString(occurredAtMs),
      ...payload,
    }),
  )
}

function toIsoString(
  timestampMs: number,
): string {
  return new Date(
    timestampMs,
  ).toISOString()
}

/**
 * Owns the live WebSocket connections of one inbox. Sockets use the
 * hibernation API, so open dashboards do not keep the object in memory and
 * the connected set is always read back from the runtime.
 */
export class LiveSessionHub
  implements InboxLifecycleNotifier {
  constructor(
    private readonly ctx:
      DurableObjectState,
  ) {
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(
        LIVE_HEARTBEAT_REQUEST,
        LIVE_HEARTBEAT_RESPONSE,
      ),
    )
  }

  /**
   * Counting and accepting happen without awaiting, so concurrent upgrades
   * cannot exceed the connection limit.
   */
  open({
    inboxId,
    expiresAtMs,
    lastSequence,
    occurredAtMs,
    connectionLimit,
  }: {
    readonly inboxId: string
    readonly expiresAtMs: number
    readonly lastSequence: number
    readonly occurredAtMs: number
    readonly connectionLimit: number
  }): Response {
    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]

    if (
      this.openSockets().length >=
      connectionLimit
    ) {
      // Browsers hide failed upgrade responses, so explain over the socket.
      server.accept()

      server.send(
        serializeEvent(
          {
            type: 'session.error',
            data: {
              code: 'LIVE_CONNECTION_LIMIT_REACHED',
              message:
                'This webhook inbox has reached its live-connection limit.',
            },
          },
          occurredAtMs,
        ),
      )

      server.close(
        LIVE_CLOSE_CODES
          .connectionLimitReached,
        'live connection limit reached',
      )
    } else {
      this.ctx.acceptWebSocket(server)

      server.send(
        serializeEvent(
          {
            type: 'session.ready',
            data: {
              inboxId,
              expiresAt:
                toIsoString(expiresAtMs),
              lastSequence,
            },
          },
          occurredAtMs,
        ),
      )
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: {
        'Sec-WebSocket-Protocol':
          LIVE_SUBPROTOCOL,
      },
    })
  }

  publishRequestCreated({
    capture,
    occurredAtMs,
  }: {
    readonly capture: CaptureSummary
    readonly occurredAtMs: number
  }): void {
    this.broadcast(
      {
        type: 'request.created',
        data: capture,
      },
      occurredAtMs,
    )
  }

  publishInboxExpiring({
    expiresAtMs,
    occurredAtMs,
  }: {
    readonly expiresAtMs: number
    readonly occurredAtMs: number
  }): void {
    this.broadcast(
      {
        type: 'inbox.expiring',
        data: {
          expiresAt:
            toIsoString(expiresAtMs),
        },
      },
      occurredAtMs,
    )
  }

  async publishInboxCleared({
    clearedAtMs,
  }: {
    readonly clearedAtMs: number
  }): Promise<void> {
    this.broadcast(
      {
        type: 'inbox.cleared',
        data: {
          clearedAt:
            toIsoString(clearedAtMs),
        },
      },
      clearedAtMs,
    )
  }

  async terminateInbox({
    reason,
    occurredAtMs,
  }: {
    readonly reason:
      InboxTerminationReason
    readonly occurredAtMs: number
  }): Promise<void> {
    this.broadcast(
      reason === 'deleted'
        ? {
            type: 'inbox.deleted',
            data: {
              deletedAt:
                toIsoString(occurredAtMs),
            },
          }
        : {
            type: 'session.error',
            data: {
              code: 'INBOX_GONE',
              message:
                'This webhook inbox has expired.',
            },
          },
      occurredAtMs,
    )

    for (const socket of this.openSockets()) {
      socket.close(
        LIVE_CLOSE_CODES.inboxGone,
        `inbox ${reason}`,
      )
    }
  }

  /** The live protocol is server-to-client apart from heartbeats. */
  rejectMessage(
    socket: WebSocket,
  ): void {
    socket.close(
      LIVE_CLOSE_CODES
        .unsupportedMessage,
      'client messages are not supported',
    )
  }

  completeClose(
    socket: WebSocket,
  ): void {
    try {
      socket.close()
    } catch {
      // The runtime may already have completed the closing handshake.
    }
  }

  private openSockets(): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter(
        (socket) =>
          socket.readyState ===
          WebSocket.OPEN,
      )
  }

  private broadcast(
    payload: LiveEventPayload,
    occurredAtMs: number,
  ): void {
    const sockets = this.openSockets()

    if (sockets.length === 0) {
      return
    }

    const message =
      serializeEvent(
        payload,
        occurredAtMs,
      )

    for (const socket of sockets) {
      try {
        socket.send(message)
      } catch {
        // One broken connection must not stop delivery to the others.
      }
    }
  }
}
