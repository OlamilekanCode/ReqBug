import type { CaptureDetail } from '@reqbug/contracts'
import { useState } from 'react'

import { formatJson } from '../format'
import type { InboxClient } from '../inbox-client'

interface RequestBodyProps {
  readonly client: InboxClient
  readonly detail: CaptureDetail
}

export function RequestBody({ client, detail }: RequestBodyProps) {
  const [raw, setRaw] = useState(false)
  const [downloadFailed, setDownloadFailed] = useState(false)
  const { body, bodyBytes, id } = detail
  const isJson = body.encoding === 'utf-8' && body.jsonDerived

  async function download() {
    setDownloadFailed(false)

    try {
      // A generic type keeps the browser from ever rendering captured HTML.
      const url = URL.createObjectURL(
        new Blob([await client.readBody(id)], {
          type: 'application/octet-stream',
        }),
      )
      const link = document.createElement('a')

      link.href = url
      link.download = `${id}.bin`
      link.click()
      URL.revokeObjectURL(url)
    } catch {
      setDownloadFailed(true)
    }
  }

  function renderContent() {
    if (bodyBytes === 0) {
      return <p className="muted">No body.</p>
    }

    if (body.encoding === 'binary') {
      return <p className="muted">Binary data. Download it to inspect it.</p>
    }

    return <pre>{isJson && !raw ? formatJson(body.text) : body.text}</pre>
  }

  return (
    <section>
      <div className="section-heading">
        <h2>Body</h2>
        {isJson && (
          <button
            type="button"
            aria-pressed={raw}
            onClick={() => setRaw(!raw)}
          >
            Raw
          </button>
        )}
        {bodyBytes > 0 && (
          <button type="button" onClick={download}>
            Download
          </button>
        )}
      </div>
      {downloadFailed && (
        <p className="error" role="alert">
          The body could not be downloaded.
        </p>
      )}
      {renderContent()}
    </section>
  )
}
