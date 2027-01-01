import type { CaptureDetail } from '@reqbug/contracts'
import {
  getSignatureProviderMetadata,
  isSignatureProviderId,
  SIGNATURE_PROVIDERS,
} from '@reqbug/signatures'
import { useState, type FormEvent } from 'react'

import type { InboxClient } from '../inbox-client'
import {
  checkSignature,
  detectProvider,
  type SignatureCheckResult,
} from '../signature-check'

interface SignatureCheckProps {
  readonly client: InboxClient
  readonly detail: CaptureDetail
}

type FailureReason = Extract<
  SignatureCheckResult,
  { verified: false }
>['reason']

const failureMessages: Record<FailureReason, string> = {
  'missing-secret': 'Enter the signing secret.',
  'missing-signature': 'The request has no signature header.',
  'invalid-signature-format': 'The signature header is malformed.',
  'signature-mismatch': 'The signature does not match this body and secret.',
  'timestamp-outside-tolerance':
    'The signature matches, but it was over 5 minutes old on arrival.',
}

export function SignatureCheck({ client, detail }: SignatureCheckProps) {
  const [providerId, setProviderId] = useState(() =>
    detectProvider(detail.headers),
  )
  const [message, setMessage] = useState<string | null>(null)
  const provider = getSignatureProviderMetadata(providerId)

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')

    try {
      const result = await checkSignature({
        providerId,
        secret: field('secret'),
        payload: await client.readBody(detail.id),
        headers: detail.headers,
        receivedAt: detail.receivedAt,
        generic: {
          headerName: field('header'),
          encoding: field('encoding') === 'base64' ? 'base64' : 'hex',
          prefix: field('prefix'),
        },
      })

      setMessage(
        result.verified
          ? 'The signature is valid.'
          : failureMessages[result.reason],
      )
    } catch {
      setMessage('The signature could not be checked.')
    }
  }

  return (
    <section>
      <h2>Verify signature</h2>
      <form onSubmit={verify} onChange={() => setMessage(null)}>
        <label>
          Provider
          <select
            value={providerId}
            onChange={({ target }) => {
              if (isSignatureProviderId(target.value)) {
                setProviderId(target.value)
              }
            }}
          >
            {SIGNATURE_PROVIDERS.map(({ id, displayName }) => (
              <option key={id} value={id}>
                {displayName}
              </option>
            ))}
          </select>
        </label>
        {provider.signatureHeader === null && (
          <>
            <label>
              Signature header
              <input name="header" placeholder="x-signature" required />
            </label>
            <label>
              Encoding
              <select name="encoding">
                <option value="hex">Hex</option>
                <option value="base64">Base64</option>
              </select>
            </label>
            <label>
              Prefix (optional)
              <input name="prefix" placeholder="sha256=" />
            </label>
          </>
        )}
        <label>
          {provider.secretLabel}
          <input name="secret" type="password" autoComplete="off" required />
        </label>
        <button type="submit">Verify</button>
      </form>
      <p role="status">{message}</p>
      <p className="muted">
        The secret never leaves this browser. {provider.warning}
      </p>
    </section>
  )
}
