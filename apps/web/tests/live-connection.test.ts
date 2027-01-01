import { LIVE_CLOSE_CODES, type LiveEvent } from '@reqbug/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '../src/inbox-client'
import {
  connectLive,
  HEARTBEAT_INTERVAL_MS,
  MAX_RETRY_DELAY_MS,
  type LiveStatus,
} from '../src/live-connection'

class FakeSocket extends EventTarget {
  readyState: number = WebSocket.OPEN
  readonly sent: string[] = []

  send(message: string) {
    this.sent.push(message)
  }

  close() {
    this.readyState = WebSocket.CLOSED
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }

  drop(code: number) {
    this.readyState = WebSocket.CLOSED
    this.dispatchEvent(Object.assign(new Event('close'), { code }))
  }
}

const ready = JSON.stringify({
  version: 1,
  type: 'session.ready',
  occurredAt: '2027-01-01T10:00:00.000Z',
  data: {
    inboxId: 'ibx_test',
    expiresAt: '2027-01-02T10:00:00.000Z',
    lastSequence: 0,
  },
})

function connect(openSocket?: () => Promise<WebSocket>) {
  const sockets: FakeSocket[] = []
  const statuses: LiveStatus[] = []
  const events: LiveEvent[] = []

  const open = vi.fn(
    openSocket ??
      (async () => {
        const socket = new FakeSocket()
        sockets.push(socket)

        return socket as unknown as WebSocket
      }),
  )

  const stop = connectLive({
    openSocket: open,
    onStatus: (status) => statuses.push(status),
    onEvent: (event) => events.push(event),
  })

  return { events, open, sockets, statuses, stop }
}

describe('connectLive', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('is live once the session is ready', async () => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)

    expect(live.statuses).toEqual(['connecting'])

    live.sockets[0]!.receive('not json')
    live.sockets[0]!.receive('{"type":"unknown"}')
    live.sockets[0]!.receive(ready)

    expect(live.statuses).toEqual(['connecting', 'live'])
    expect(live.events.map(({ type }) => type)).toEqual(['session.ready'])
  })

  it('opens nothing when stopped immediately', async () => {
    const live = connect()
    live.stop()
    await vi.runAllTimersAsync()

    expect(live.open).not.toHaveBeenCalled()
  })

  it('closes a socket that opens after stopping', async () => {
    const socket = new FakeSocket()
    let finishOpening = (_socket: WebSocket) => {}
    const live = connect(
      () =>
        new Promise((resolve) => {
          finishOpening = resolve
        }),
    )
    await vi.advanceTimersByTimeAsync(0)

    live.stop()
    finishOpening(socket as unknown as WebSocket)
    await vi.runAllTimersAsync()

    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })

  it('backs off between failures and resets after a session', async () => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)

    live.sockets[0]!.drop(1006)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(live.sockets).toHaveLength(2)

    live.sockets[1]!.drop(1006)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(live.sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(live.sockets).toHaveLength(3)

    live.sockets[2]!.receive(ready)
    live.sockets[2]!.drop(1006)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(live.sockets).toHaveLength(4)
  })

  it('caps the delay while the API is unreachable', async () => {
    const live = connect(async () => {
      throw new TypeError('Failed to fetch')
    })
    await vi.advanceTimersByTimeAsync(10 * MAX_RETRY_DELAY_MS)
    const attempts = live.open.mock.calls.length

    await vi.advanceTimersByTimeAsync(MAX_RETRY_DELAY_MS)

    expect(live.open).toHaveBeenCalledTimes(attempts + 1)
    expect(live.statuses.at(-1)).toBe('reconnecting')
  })

  it('reports the connection limit and retries slowly', async () => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)
    live.sockets[0]!.drop(LIVE_CLOSE_CODES.connectionLimitReached)

    expect(live.statuses.at(-1)).toBe('limited')

    await vi.advanceTimersByTimeAsync(MAX_RETRY_DELAY_MS - 1)
    expect(live.sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(live.sockets).toHaveLength(2)
  })

  it.each([404, 410])(
    'ends without retrying when the API answers %i',
    async (status) => {
      const live = connect(async () => {
        throw new ApiError(status, 'gone')
      })
      await vi.runAllTimersAsync()

      expect(live.open).toHaveBeenCalledOnce()
      expect(live.statuses).toEqual(['connecting', 'ended'])
    },
  )

  it('ends when the server closes a finished inbox', async () => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)
    live.sockets[0]!.drop(LIVE_CLOSE_CODES.inboxGone)
    await vi.runAllTimersAsync()

    expect(live.sockets).toHaveLength(1)
    expect(live.statuses.at(-1)).toBe('ended')
  })

  it.each([
    ['inbox.deleted', { deletedAt: '2027-01-01T11:00:00.000Z' }],
    ['session.error', { code: 'INBOX_GONE', message: 'Expired.' }],
  ])('ends on a final %s event without a close', async (type, data) => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)
    const socket = live.sockets[0]!
    socket.receive(ready)
    socket.receive(
      JSON.stringify({
        version: 1,
        type,
        occurredAt: '2027-01-01T11:00:00.000Z',
        data,
      }),
    )
    await vi.runAllTimersAsync()

    expect(live.sockets).toHaveLength(1)
    expect(socket.readyState).toBe(WebSocket.CLOSED)
    expect(live.events.at(-1)?.type).toBe(type)
    expect(live.statuses.at(-1)).toBe('ended')
  })

  it('reconnects when a heartbeat goes unanswered', async () => {
    const live = connect()
    await vi.advanceTimersByTimeAsync(0)
    const socket = live.sockets[0]!
    socket.receive(ready)

    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS)
    socket.receive('pong')
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS)
    expect(socket.sent).toEqual(['ping', 'ping'])
    expect(live.statuses.at(-1)).toBe('live')

    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS)
    expect(socket.readyState).toBe(WebSocket.CLOSED)
    expect(live.statuses.at(-1)).toBe('reconnecting')
  })
})
