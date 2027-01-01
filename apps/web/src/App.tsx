import { useEffect, useState } from 'react'

import { CreateInbox } from './components/CreateInbox'
import { InboxView } from './components/InboxView'
import { readInboxLink } from './inbox-link'

export function App() {
  const [href, setHref] = useState(window.location.href)

  useEffect(() => {
    const update = () => setHref(window.location.href)

    window.addEventListener('popstate', update)

    return () => window.removeEventListener('popstate', update)
  }, [])

  const link = readInboxLink(href)

  function openInbox(dashboardUrl: string, ingestUrl: string) {
    // History state survives a reload without putting the URL in storage.
    window.history.pushState({ ingestUrl }, '', dashboardUrl)
    setHref(window.location.href)
  }

  return link === null ? (
    <CreateInbox onCreated={openInbox} />
  ) : (
    <InboxView key={href} inboxId={link.inboxId} readToken={link.readToken} />
  )
}
