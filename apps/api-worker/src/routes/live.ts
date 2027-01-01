import {
  CapabilityTokenSchema,
  InboxIdSchema,
  LIVE_SUBPROTOCOL,
} from '@reqbug/contracts'

import type {
  Hono,
} from 'hono'

import type {
  AppEnvironment,
} from '../app-environment.js'

import {
  captureError,
} from '../http/responses.js'

function offersLiveProtocol(
  request: Request,
): boolean {
  return (
    request.headers
      .get('sec-websocket-protocol') ?? ''
  )
    .split(',')
    .some(
      (protocol) =>
        protocol.trim() ===
        LIVE_SUBPROTOCOL,
    )
}

export function registerLiveRoutes(
  app: Hono<AppEnvironment>,
): void {
  app.get(
    '/api/v1/inboxes/:inboxId/live',
    async (context) => {
      const request =
        context.req.raw

      if (
        request.headers
          .get('upgrade')
          ?.toLowerCase() !==
        'websocket'
      ) {
        return captureError(
          request.method,
          426,
          'UPGRADE_REQUIRED',
          'This route only accepts WebSocket connections.',
          {
            Upgrade: 'websocket',
          },
        )
      }

      if (!offersLiveProtocol(request)) {
        return captureError(
          request.method,
          400,
          'UNSUPPORTED_LIVE_PROTOCOL',
          'The live connection must offer the reqbug.v1 protocol.',
        )
      }

      const inboxId =
        InboxIdSchema.safeParse(
          context.req.param('inboxId'),
        )

      const ticket =
        CapabilityTokenSchema.safeParse(
          context.req.query('ticket'),
        )

      if (
        !inboxId.success ||
        !ticket.success
      ) {
        return captureError(
          request.method,
          404,
          'NOT_FOUND',
          'The requested live connection was not found.',
        )
      }

      const target =
        new URL('https://inbox/live')

      target.searchParams.set(
        'inboxId',
        inboxId.data,
      )

      target.searchParams.set(
        'ticket',
        ticket.data,
      )

      try {
        return await context.env.INBOXES
          .getByName(inboxId.data)
          .fetch(
            target.href,
            {
              headers: {
                Upgrade: 'websocket',
              },
            },
          )
      } catch {
        return captureError(
          request.method,
          503,
          'INBOX_UNAVAILABLE',
          'The webhook inbox is temporarily unavailable.',
        )
      }
    },
  )
}
