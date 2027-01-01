import type { CaptureDetail } from '@reqbug/contracts'
import { useState, type FormEvent } from 'react'

import type { InboxClient } from '../inbox-client'
import { createReplay, type Replay } from '../replay'
import { saveFile } from '../save-file'
import { CopyButton } from './CopyButton'

interface LocalReplayProps {
  readonly client: InboxClient
  readonly detail: CaptureDetail
}

export function LocalReplay({ client, detail }: LocalReplayProps) {
  const [replay, setReplay] = useState<Replay | null>(null)
  const [failed, setFailed] = useState(false)

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const form = new FormData(event.currentTarget)

    setFailed(false)

    try {
      setReplay(
        createReplay({
          detail,
          body: await client.readBody(detail.id),
          target: new URL(String(form.get('target'))),
        }),
      )
    } catch {
      setFailed(true)
    }
  }

  return (
    <section>
      <h2>Replay locally</h2>
      <form onSubmit={generate} onChange={() => setReplay(null)}>
        <label>
          Local URL
          <input
            name="target"
            type="url"
            defaultValue="http://localhost:3000"
            pattern="https?://.+"
            title="An http or https URL"
            required
          />
        </label>
        <button type="submit">Generate</button>
      </form>
      {failed && (
        <p className="error" role="alert">
          The replay could not be generated.
        </p>
      )}
      {replay !== null && (
        <>
          <pre>{replay.curl}</pre>
          <div className="section-heading">
            <CopyButton label="Copy curl" value={replay.curl} />
            <button
              type="button"
              onClick={() => saveFile(`${detail.id}.http`, replay.http)}
            >
              Download .http
            </button>
          </div>
          {detail.bodyBytes > 0 && (
            <p className="muted">
              The .http file reads its body from {detail.id}.bin. Download the
              body into the same folder.
            </p>
          )}
          {replay.omittedHeaders.length > 0 && (
            <p className="muted">
              Left out because they cannot be replayed safely:{' '}
              {replay.omittedHeaders.join(', ')}
            </p>
          )}
        </>
      )}
      <p className="muted">
        You run the replay yourself; ReqBug never sends it. Handlers may reject
        signatures with a timestamp after 5 minutes.
      </p>
    </section>
  )
}
