import type { CaptureDetail } from '@reqbug/contracts'
import { useEffect, useState } from 'react'

import { describeDelivery } from '../capture-labels'
import { formatBytes, formatTime } from '../format'
import type { InboxClient } from '../inbox-client'
import { LocalReplay } from './LocalReplay'
import { RequestBody } from './RequestBody'
import { SignatureCheck } from './SignatureCheck'

interface RequestDetailProps {
  readonly client: InboxClient
  readonly requestId: string
}

interface FieldTableProps {
  readonly title: string
  readonly fields: readonly { readonly name: string; readonly value: string }[]
}

function FieldTable({ title, fields }: FieldTableProps) {
  if (fields.length === 0) {
    return null
  }

  return (
    <section>
      <h2>{title}</h2>
      <table>
        <tbody>
          {fields.map(({ name, value }, index) => (
            // Names can repeat and the order never changes.
            <tr key={index}>
              <th scope="row">{name}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function RequestDetail({ client, requestId }: RequestDetailProps) {
  const [detail, setDetail] = useState<CaptureDetail | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    client.readCapture(requestId, controller.signal).then(setDetail, () => {
      if (!controller.signal.aborted) {
        setFailed(true)
      }
    })

    return () => controller.abort()
  }, [client, requestId])

  if (detail === null) {
    return (
      <p className="detail muted" role={failed ? 'alert' : undefined}>
        {failed ? 'This request could not be loaded.' : 'Loading request…'}
      </p>
    )
  }

  return (
    <article className="detail">
      <h1>
        {detail.method} {detail.path}
      </h1>
      <p className="muted">
        {formatTime(detail.receivedAt)} · {formatBytes(detail.bodyBytes)}
        {detail.contentType !== null && ` · ${detail.contentType}`}
      </p>

      <RequestBody client={client} detail={detail} />
      <FieldTable title="Delivery" fields={describeDelivery(detail)} />
      <FieldTable title="Query" fields={detail.query} />
      <FieldTable title="Headers" fields={detail.headers} />
      <SignatureCheck client={client} detail={detail} />
      <LocalReplay client={client} detail={detail} />
    </article>
  )
}
