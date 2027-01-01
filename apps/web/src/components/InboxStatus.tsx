import { useEffect, useState } from 'react'

import { formatRemaining } from '../format'
import type { InboxState } from '../inbox-state'
import type { LiveStatus } from '../live-connection'

const liveLabels: Record<LiveStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  limited: 'Not live: open in 3 other tabs',
  ended: 'Ended',
}

export function InboxStatus({ state }: { readonly state: InboxState }) {
  const [now, setNow] = useState(Date.now)
  const { captures, expiring, live, metadata } = state

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)

    return () => clearInterval(timer)
  }, [])

  return (
    <div className="status">
      <span className="live" data-status={live} role="status">
        {liveLabels[live]}
      </span>
      {metadata !== null && (
        <>
          <span>
            {/* Sequences count every capture, including cleared ones. */}
            {Math.max(
              metadata.lifetimeRequestCount,
              captures[0]?.sequence ?? 0,
            )}
            /{metadata.requestLimit} requests used
          </span>
          <span className={expiring ? 'error' : undefined}>
            Expires in {formatRemaining(Date.parse(metadata.expiresAt) - now)}
          </span>
        </>
      )}
    </div>
  )
}
