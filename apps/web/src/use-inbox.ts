import { useCallback, useEffect, useReducer, useRef } from 'react'

import { isInboxGone, type InboxClient } from './inbox-client'
import { inboxReducer, initialInboxState } from './inbox-state'
import { connectLive } from './live-connection'

export function useInbox(client: InboxClient) {
  const [state, dispatch] = useReducer(inboxReducer, initialInboxState)
  const currentSync = useRef<AbortController>(null)

  const sync = useCallback(async () => {
    currentSync.current?.abort()

    const controller = new AbortController()
    const { signal } = controller
    currentSync.current = controller

    dispatch({ type: 'sync-started' })

    try {
      const [metadata, captures] = await Promise.all([
        client.readMetadata(signal),
        client.listCaptures(signal),
      ])

      if (!signal.aborted) {
        dispatch({ type: 'synced', metadata, captures })
      }
    } catch (error) {
      if (!signal.aborted) {
        dispatch(
          isInboxGone(error)
            ? { type: 'live-status', status: 'ended' }
            : { type: 'sync-failed' },
        )
      }
    }
  }, [client])

  useEffect(() => {
    void sync()

    const disconnect = connectLive({
      openSocket: client.openLiveSocket,
      onStatus: (status) => dispatch({ type: 'live-status', status }),
      onEvent: (event) => {
        dispatch({ type: 'live-event', event })

        // Events are not replayed, so catch up after every connection.
        if (event.type === 'session.ready') {
          void sync()
        }
      },
    })

    return () => {
      disconnect()
      currentSync.current?.abort()
    }
  }, [client, sync])

  return { state, sync }
}
