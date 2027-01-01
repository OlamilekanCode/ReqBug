import {
  ApiErrorResponseSchema,
  CaptureDetailSchema,
  CaptureListResponseSchema,
  CreateInboxResponseSchema,
  InboxMetadataResponseSchema,
  LIVE_SUBPROTOCOL,
  LiveTicketResponseSchema,
  MAX_CAPTURE_LIST_PAGE_SIZE,
} from '@reqbug/contracts'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** The API answers 404 for unknown inboxes and 410 for expired ones. */
export function isInboxGone(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 404 || error.status === 410)
  )
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init)

  if (response.ok) {
    return response
  }

  const body: unknown = await response.json().catch(() => null)
  const parsed = ApiErrorResponseSchema.safeParse(body)

  throw new ApiError(
    response.status,
    parsed.success
      ? parsed.data.error.message
      : `The request failed with status ${response.status}.`,
  )
}

export async function createInbox() {
  const response = await request('/api/v1/inboxes', { method: 'POST' })

  return CreateInboxResponseSchema.parse(await response.json()).data
}

export function createInboxClient(inboxId: string, readToken: string) {
  const inboxPath = `/api/v1/inboxes/${encodeURIComponent(inboxId)}`

  const send = (path: string, init?: RequestInit) =>
    request(`${inboxPath}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${readToken}` },
    })

  const requestPath = (requestId: string) =>
    `/requests/${encodeURIComponent(requestId)}`

  return {
    async readMetadata(signal?: AbortSignal) {
      const response = await send('', { signal })

      return InboxMetadataResponseSchema.parse(await response.json()).data
    },

    async listCaptures(signal?: AbortSignal) {
      // One page holds every capture an inbox can store.
      const response = await send(
        `/requests?limit=${MAX_CAPTURE_LIST_PAGE_SIZE}`,
        { signal },
      )

      return CaptureListResponseSchema.parse(await response.json()).data
    },

    async readCapture(requestId: string, signal?: AbortSignal) {
      const response = await send(requestPath(requestId), { signal })

      return CaptureDetailSchema.parse(await response.json())
    },

    async readBody(requestId: string) {
      const response = await send(`${requestPath(requestId)}/body`)

      return new Uint8Array(await response.arrayBuffer())
    },

    async clearCaptures() {
      await send('/requests', { method: 'DELETE' })
    },

    async deleteInbox() {
      await send('', { method: 'DELETE' })
    },

    async openLiveSocket() {
      const response = await send('/live-tickets', { method: 'POST' })
      const { ticket } = LiveTicketResponseSchema.parse(
        await response.json(),
      ).data

      const url = new URL(`${inboxPath}/live`, window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('ticket', ticket)

      return new WebSocket(url, LIVE_SUBPROTOCOL)
    },
  }
}

export type InboxClient = ReturnType<typeof createInboxClient>
