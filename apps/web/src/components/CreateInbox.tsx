import { useState } from 'react'

import { ApiError, createInbox } from '../inbox-client'

interface CreateInboxProps {
  readonly onCreated: (dashboardUrl: string, ingestUrl: string) => void
}

export function CreateInbox({ onCreated }: CreateInboxProps) {
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    setCreating(true)
    setError(null)

    try {
      const inbox = await createInbox()
      onCreated(inbox.dashboardUrl, inbox.ingestUrl)
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 429
          ? error.message
          : 'The inbox could not be created. Try again.',
      )
      setCreating(false)
    }
  }

  return (
    <main className="create">
      <h1>ReqBug</h1>
      <p>
        Create a temporary URL, point a webhook at it, and inspect each request
        as it arrives.
      </p>
      <button
        type="button"
        className="primary"
        disabled={creating}
        onClick={create}
      >
        {creating ? 'Creating…' : 'Create inbox'}
      </button>
      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        Inboxes hold 50 requests and are deleted after 24 hours. Use test data
        only.
      </p>
    </main>
  )
}
