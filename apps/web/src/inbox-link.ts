import { CapabilityTokenSchema, InboxIdSchema } from '@reqbug/contracts'

export interface InboxLink {
  readonly inboxId: string
  readonly readToken: string
}

/** Reads `/inboxes/:inboxId#access=:readToken`. */
export function readInboxLink(href: string): InboxLink | null {
  const url = new URL(href)
  const inboxId = InboxIdSchema.safeParse(
    /^\/inboxes\/([^/]+)\/?$/u.exec(url.pathname)?.[1],
  )
  const readToken = CapabilityTokenSchema.safeParse(
    new URLSearchParams(url.hash.slice(1)).get('access'),
  )

  return inboxId.success && readToken.success
    ? { inboxId: inboxId.data, readToken: readToken.data }
    : null
}

/** The ingest URL is only known to the tab that created the inbox. */
export function readIngestUrl(): string | null {
  const state: unknown = window.history.state

  return typeof state === 'object' &&
    state !== null &&
    'ingestUrl' in state &&
    typeof state.ingestUrl === 'string'
    ? state.ingestUrl
    : null
}
