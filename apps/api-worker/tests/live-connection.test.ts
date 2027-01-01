import {
  ApiErrorResponseSchema,
  CaptureListResponseSchema,
  LIVE_CLOSE_CODES,
  LIVE_SUBPROTOCOL,
  LiveEventSchema,
  LiveTicketResponseSchema,
  type LiveEvent,
} from '@reqbug/contracts'

import {
  runInDurableObject,
} from 'cloudflare:test'

import {
  env,
  exports,
} from 'cloudflare:workers'

import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import type {
  ReqBugInbox,
} from '../src/inbox-object/reqbug-inbox.js'

import {
  authorizedRequest,
  captureWebhook,
  createTestInbox,
} from './support/api-worker-fixtures.js'

type TestInbox =
  Awaited<ReturnType<typeof createTestInbox>>

function inboxUrl(
  inboxId: string,
  suffix = '',
): string {
  return `https://reqbug.test/api/v1/inboxes/${inboxId}${suffix}`
}

async function issueTicket(
  inbox: TestInbox,
): Promise<string> {
  const response =
    await exports.default.fetch(
      new Request(
        inboxUrl(inbox.inboxId, '/live-tickets'),
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${inbox.readToken}`,
          },
        },
      ),
    )

  expect(response.status).toBe(201)

  return LiveTicketResponseSchema.parse(
    await response.json(),
  ).data.ticket
}

function upgrade(
  inboxId: string,
  ticket: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return exports.default.fetch(
    new Request(
      inboxUrl(inboxId, `/live?ticket=${ticket}`),
      {
        headers: {
          Upgrade: 'websocket',
          'Sec-WebSocket-Protocol':
            LIVE_SUBPROTOCOL,
          ...headers,
        },
      },
    ),
  )
}

interface LiveClient {
  readonly socket: WebSocket
  readonly raw: string[]
  readonly closes: number[]
  events(): LiveEvent[]
  waitFor(type: LiveEvent['type']): Promise<LiveEvent>
  waitForClose(): Promise<number>
}

function listen(
  response: Response,
): LiveClient {
  expect(response.status).toBe(101)

  const socket = response.webSocket

  if (socket === null) {
    throw new Error('The upgrade returned no WebSocket.')
  }

  const raw: string[] = []
  const closes: number[] = []

  socket.addEventListener('message', (event) => {
    raw.push(String(event.data))
  })

  socket.addEventListener('close', (event) => {
    closes.push(event.code)
  })

  socket.accept()

  const events = () =>
    raw
      .filter((message) => message !== 'pong')
      .map((message) =>
        LiveEventSchema.parse(JSON.parse(message)),
      )

  return {
    socket,
    raw,
    closes,
    events,

    waitFor: (type) =>
      vi.waitFor(() => {
        const event = events().find(
          (candidate) => candidate.type === type,
        )

        if (event === undefined) {
          throw new Error(`No ${type} event yet.`)
        }

        return event
      }),

    waitForClose: () =>
      vi.waitFor(() => {
        const code = closes[0]

        if (code === undefined) {
          throw new Error('The socket is still open.')
        }

        return code
      }),
  }
}

async function connect(
  inbox: TestInbox,
): Promise<LiveClient> {
  const client = listen(
    await upgrade(
      inbox.inboxId,
      await issueTicket(inbox),
    ),
  )

  await client.waitFor('session.ready')

  return client
}

async function expectError(
  response: Response,
  status: number,
  code: string,
): Promise<string> {
  expect(response.status).toBe(status)

  const body = await response.text()

  expect(
    ApiErrorResponseSchema.parse(
      JSON.parse(body),
    ).error.code,
  ).toBe(code)

  return body
}

describe('GET /api/v1/inboxes/:inboxId/live', () => {
  it('negotiates the protocol and announces the session', async () => {
    const inbox = await createTestInbox()

    await captureWebhook({
      ingestUrl: inbox.ingestUrl,
      body: 'before connecting',
    })

    const response = await upgrade(
      inbox.inboxId,
      await issueTicket(inbox),
      {
        'Sec-WebSocket-Protocol':
          `other, ${LIVE_SUBPROTOCOL}`,
      },
    )

    expect(
      response.headers.get('sec-websocket-protocol'),
    ).toBe(LIVE_SUBPROTOCOL)

    const client = listen(response)

    expect(
      await client.waitFor('session.ready'),
    ).toMatchObject({
      data: {
        inboxId: inbox.inboxId,
        expiresAt: inbox.expiresAt,
        lastSequence: 1,
      },
    })
  })

  it('accepts a ticket only once', async () => {
    const inbox = await createTestInbox()
    const ticket = await issueTicket(inbox)

    const responses = await Promise.all([
      upgrade(inbox.inboxId, ticket),
      upgrade(inbox.inboxId, ticket),
    ])

    expect(
      responses
        .map((response) => response.status)
        .sort(),
    ).toEqual([101, 404])

    await expectError(
      await upgrade(inbox.inboxId, ticket),
      404,
      'NOT_FOUND',
    )
  })

  it('rejects anything other than a ticket for this inbox', async () => {
    const inbox = await createTestInbox()
    const otherInbox = await createTestInbox()
    const otherTicket = await issueTicket(otherInbox)

    for (const ticket of [
      '',
      'short',
      'x'.repeat(43),
      inbox.readToken,
      otherTicket,
    ]) {
      const body = await expectError(
        await upgrade(inbox.inboxId, ticket),
        404,
        'NOT_FOUND',
      )

      if (ticket !== '') {
        expect(body).not.toContain(ticket)
      }
    }
  })

  it('rejects an expired ticket', async () => {
    const inbox = await createTestInbox()
    const ticket = await issueTicket(inbox)

    await runInDurableObject(
      env.INBOXES.getByName(inbox.inboxId),
      (_instance: ReqBugInbox, state) => {
        state.storage.sql.exec(
          'UPDATE live_tickets SET expires_at_ms = ?',
          Date.now() - 1,
        )
      },
    )

    await expectError(
      await upgrade(inbox.inboxId, ticket),
      404,
      'NOT_FOUND',
    )
  })

  it('requires an upgrade that offers the live protocol', async () => {
    const inbox = await createTestInbox()
    const ticket = await issueTicket(inbox)

    await expectError(
      await exports.default.fetch(
        new Request(
          inboxUrl(
            inbox.inboxId,
            `/live?ticket=${ticket}`,
          ),
        ),
      ),
      426,
      'UPGRADE_REQUIRED',
    )

    await expectError(
      await upgrade(inbox.inboxId, ticket, {
        'Sec-WebSocket-Protocol': 'other',
      }),
      400,
      'UNSUPPORTED_LIVE_PROTOCOL',
    )

    // Neither rejection used up the ticket.
    listen(await upgrade(inbox.inboxId, ticket))
  })

  it('limits concurrent connections and frees closed ones', async () => {
    const inbox = await createTestInbox()

    const tickets = [
      await issueTicket(inbox),
      await issueTicket(inbox),
      await issueTicket(inbox),
    ]

    const clients = (
      await Promise.all(
        tickets.map((ticket) =>
          upgrade(inbox.inboxId, ticket),
        ),
      )
    ).map(listen)

    for (const client of clients) {
      await client.waitFor('session.ready')
    }

    const rejected = listen(
      await upgrade(
        inbox.inboxId,
        await issueTicket(inbox),
      ),
    )

    expect(
      await rejected.waitFor('session.error'),
    ).toMatchObject({
      data: {
        code: 'LIVE_CONNECTION_LIMIT_REACHED',
      },
    })

    expect(await rejected.waitForClose()).toBe(
      LIVE_CLOSE_CODES.connectionLimitReached,
    )

    clients[0]!.socket.close(1000, 'done')
    await clients[0]!.waitForClose()

    await connect(inbox)
  })
})

describe('live events', () => {
  it('publishes the stored summary to every connection', async () => {
    const inbox = await createTestInbox()
    const first = await connect(inbox)
    const second = await connect(inbox)

    const requestId = await captureWebhook({
      ingestUrl: inbox.ingestUrl,
      path: '/orders?secret=query-value',
      body: '{"card":"body-value"}',
      contentType: 'application/json',
      headers: {
        'x-signature': 'header-value',
      },
    })

    const feed = CaptureListResponseSchema.parse(
      await (
        await exports.default.fetch(
          authorizedRequest(
            inboxUrl(inbox.inboxId, '/requests'),
            inbox.readToken,
          ),
        )
      ).json(),
    )

    for (const client of [first, second]) {
      const event =
        await client.waitFor('request.created')

      expect(event.data).toEqual(feed.data[0])
      expect(event.data).toMatchObject({
        id: requestId,
        sequence: 1,
      })

      const messages = client.raw.join('\n')

      for (const secret of [
        'query-value',
        'body-value',
        'header-value',
        inbox.readToken,
      ]) {
        expect(messages).not.toContain(secret)
      }
    }
  })

  it('does not publish to other inboxes', async () => {
    const inbox = await createTestInbox()
    const otherInbox = await createTestInbox()
    const client = await connect(inbox)
    const otherClient = await connect(otherInbox)

    await captureWebhook({
      ingestUrl: inbox.ingestUrl,
      body: 'private',
    })

    await client.waitFor('request.created')

    expect(
      otherClient.events().map((event) => event.type),
    ).toEqual(['session.ready'])
  })

  it('publishes clears and keeps the connection open', async () => {
    const inbox = await createTestInbox()
    const client = await connect(inbox)

    const response = await exports.default.fetch(
      new Request(
        inboxUrl(inbox.inboxId, '/requests'),
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${inbox.readToken}`,
          },
        },
      ),
    )

    expect(response.status).toBe(204)

    await client.waitFor('inbox.cleared')

    await captureWebhook({
      ingestUrl: inbox.ingestUrl,
      body: 'after clearing',
    })

    await client.waitFor('request.created')
    expect(client.closes).toEqual([])
  })

  it('announces deletion and closes the connection', async () => {
    const inbox = await createTestInbox()
    const client = await connect(inbox)

    await exports.default.fetch(
      new Request(inboxUrl(inbox.inboxId), {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${inbox.readToken}`,
        },
      }),
    )

    await client.waitFor('inbox.deleted')

    expect(await client.waitForClose()).toBe(
      LIVE_CLOSE_CODES.inboxGone,
    )
  })

  it('warns before expiry, then closes at expiry', async () => {
    const inbox = await createTestInbox()
    const client = await connect(inbox)

    const stub =
      env.INBOXES.getByName(inbox.inboxId)

    const expireAt = (expiresAtMs: number) =>
      runInDurableObject(
        stub,
        async (instance: ReqBugInbox, state) => {
          state.storage.sql.exec(
            `
              UPDATE inbox_meta
              SET
                created_at_ms = ?,
                expires_at_ms = ?
            `,
            expiresAtMs - 1_000,
            expiresAtMs,
          )

          await instance.alarm()

          return state.storage.getAlarm()
        },
      )

    const expiresAtMs = Date.now() + 60_000

    expect(await expireAt(expiresAtMs)).toBe(
      expiresAtMs,
    )

    expect(
      await client.waitFor('inbox.expiring'),
    ).toMatchObject({
      data: {
        expiresAt:
          new Date(expiresAtMs).toISOString(),
      },
    })

    await expireAt(Date.now() - 1)

    expect(
      await client.waitFor('session.error'),
    ).toMatchObject({
      data: { code: 'INBOX_GONE' },
    })

    expect(await client.waitForClose()).toBe(
      LIVE_CLOSE_CODES.inboxGone,
    )
  })

  it('answers heartbeats and rejects other client messages', async () => {
    const inbox = await createTestInbox()
    const client = await connect(inbox)

    client.socket.send('ping')

    await vi.waitFor(() => {
      expect(client.raw).toContain('pong')
    })

    client.socket.send('{"type":"subscribe"}')

    expect(await client.waitForClose()).toBe(
      LIVE_CLOSE_CODES.unsupportedMessage,
    )
  })
})
