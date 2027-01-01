import type { CaptureSummary } from '@reqbug/contracts'

import { describeCapture } from '../capture-labels'
import { formatBytes, formatTime } from '../format'

interface RequestListProps {
  readonly captures: readonly CaptureSummary[]
  readonly loading: boolean
  readonly selectedId: string | null
  readonly onSelect: (requestId: string) => void
}

export function RequestList({
  captures,
  loading,
  selectedId,
  onSelect,
}: RequestListProps) {
  if (captures.length === 0) {
    return (
      <p className="empty muted">
        {loading ? 'Loading requests…' : 'Waiting for the first request.'}
      </p>
    )
  }

  return (
    <nav className="requests" aria-label="Captured requests">
      <ul>
        {captures.map((capture) => (
          <li key={capture.id}>
            <button
              type="button"
              aria-current={capture.id === selectedId}
              onClick={() => onSelect(capture.id)}
            >
              <span className="request-line">
                <strong>{capture.method}</strong> {capture.path}
              </span>
              <span className="muted">
                #{capture.sequence} · {formatTime(capture.receivedAt)} ·{' '}
                {formatBytes(capture.bodyBytes)}
              </span>
              {describeCapture(capture) !== null && (
                <span className="muted">{describeCapture(capture)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
