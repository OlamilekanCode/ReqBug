import { useMemo, useState } from 'react'

import { createInboxClient } from '../inbox-client'
import { readIngestUrl, type InboxLink } from '../inbox-link'
import { useInbox } from '../use-inbox'
import { CopyButton } from './CopyButton'
import { InboxStatus } from './InboxStatus'
import { RequestDetail } from './RequestDetail'
import { RequestList } from './RequestList'

export function InboxView({ inboxId, readToken }: InboxLink) {
  const client = useMemo(
    () => createInboxClient(inboxId, readToken),
    [inboxId, readToken],
  )
  const { state, sync } = useInbox(client)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ingestUrl = readIngestUrl()

  // Follow the newest request until one is picked.
  const selected =
    state.captures.find((capture) => capture.id === selectedId) ??
    state.captures[0]

  async function run(action: () => Promise<unknown>, failure: string) {
    setError(null)

    try {
      await action()
      await sync()
    } catch {
      setError(failure)
    }
  }

  function clearRequests() {
    if (window.confirm('Delete every captured request in this inbox?')) {
      void run(client.clearCaptures, 'The requests could not be cleared.')
    }
  }

  function deleteInbox() {
    if (window.confirm('Delete this inbox? Its webhook URL stops working.')) {
      void run(client.deleteInbox, 'The inbox could not be deleted.')
    }
  }

  async function sendTestRequest(url: string) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'test', sentAt: new Date() }),
    })

    if (!response.ok) {
      throw new Error(`The test request returned ${response.status}.`)
    }
  }

  if (state.live === 'ended') {
    return (
      <main className="create">
        <h1>This inbox is gone</h1>
        <p>It expired, was deleted, or the link is wrong.</p>
        <a href="/">Create a new inbox</a>
      </main>
    )
  }

  const message =
    error ??
    (state.syncFailed ? 'The latest requests could not be loaded.' : null)

  return (
    <div className="inbox">
      <header>
        <a className="brand" href="/">
          ReqBug
        </a>
        <InboxStatus state={state} />
        <div className="actions">
          {state.live !== 'live' && (
            <button type="button" onClick={() => void sync()}>
              Refresh
            </button>
          )}
          <CopyButton label="Copy private link" value={window.location.href} />
          <button
            type="button"
            disabled={state.captures.length === 0}
            onClick={clearRequests}
          >
            Clear
          </button>
          <button type="button" className="danger" onClick={deleteInbox}>
            Delete inbox
          </button>
        </div>
      </header>

      <section className="endpoint" aria-label="Webhook URL">
        {ingestUrl === null ? (
          <p className="muted">
            The webhook URL is only shown in the tab that created this inbox.
          </p>
        ) : (
          <>
            <code>{ingestUrl}</code>
            <CopyButton label="Copy webhook URL" value={ingestUrl} />
            <button
              type="button"
              onClick={() =>
                void run(
                  () => sendTestRequest(ingestUrl),
                  'The test request was not accepted.',
                )
              }
            >
              Send test request
            </button>
          </>
        )}
      </section>

      {message !== null && (
        <p className="error banner" role="alert">
          {message}
        </p>
      )}

      <main className="panes">
        <RequestList
          captures={state.captures}
          loading={state.metadata === null}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
        />
        {selected !== undefined && (
          <RequestDetail
            key={selected.id}
            client={client}
            requestId={selected.id}
          />
        )}
      </main>
    </div>
  )
}
