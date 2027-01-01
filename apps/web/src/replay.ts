import type { CaptureDetail } from '@reqbug/contracts'

/** Headers that describe the original connection rather than the webhook. */
const connectionHeaders = new Set([
  'accept-encoding',
  'cdn-loop',
  'cf-connecting-ip',
  'cf-connecting-ipv6',
  'cf-ew-via',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'connection',
  'content-length',
  'expect',
  'host',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-real-ip',
])

const printableAsciiPattern = /^[ -~]*$/u

interface ReplayInput {
  readonly detail: Pick<
    CaptureDetail,
    'id' | 'method' | 'path' | 'query' | 'headers'
  >
  readonly body: Uint8Array
  readonly target: URL
}

export interface Replay {
  readonly curl: string
  readonly http: string
  /** Headers left out because a terminal or editor could misread them. */
  readonly omittedHeaders: readonly string[]
}

/** Terminals act on control characters; .http editors expand `{{…}}`. */
function isSafeHeader(name: string, value: string): boolean {
  return (
    !name.startsWith('#') &&
    printableAsciiPattern.test(value) &&
    !value.includes('{{')
  )
}

/** Assigning URL parts, unlike resolving a path, cannot change the host. */
function createReplayUrl({ detail, target }: ReplayInput): string {
  const url = new URL(target)

  if (detail.path !== '/') {
    url.pathname = url.pathname.replace(/\/$/u, '') + detail.path
  }

  for (const { name, value } of detail.query) {
    url.searchParams.append(name, value)
  }

  url.hash = ''

  return url.href
}

function quote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

function toBase64(bytes: Uint8Array): string {
  return btoa(
    Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''),
  )
}

export function createReplay(input: ReplayInput): Replay {
  const { id, method } = input.detail
  const url = createReplayUrl(input)
  const hasBody = input.body.length > 0 && method !== 'HEAD'
  const candidates = input.detail.headers.filter(
    ({ name }) => !connectionHeaders.has(name),
  )
  const headers = candidates.filter(({ name, value }) =>
    isSafeHeader(name, value),
  )

  // In curl, `name;` sends an empty header and `name:` removes a default one.
  const curlHeaders = headers.map(({ name, value }) =>
    value === '' ? `${name};` : `${name}: ${value}`,
  )

  if (hasBody && !headers.some(({ name }) => name === 'content-type')) {
    curlHeaders.push('content-type:')
  }

  const curl = [
    `curl --globoff --include ${method === 'HEAD' ? '--head' : `--request ${method}`}`,
    `--url ${quote(url)}`,
    ...curlHeaders.map((header) => `--header ${quote(header)}`),
    ...(hasBody ? ['--data-binary @-'] : []),
  ].join(' \\\n  ')

  const http = [
    `${method} ${url}`,
    ...headers.map(({ name, value }) => `${name}: ${value}`),
    '',
    ...(hasBody ? [`< ./${id}.bin`, ''] : []),
  ].join('\n')

  return {
    curl: hasBody
      ? `printf %s ${quote(toBase64(input.body))} |\n  base64 --decode |\n  ${curl}`
      : curl,
    http,
    omittedHeaders: candidates
      .filter(({ name, value }) => !isSafeHeader(name, value))
      .map(({ name }) => name),
  }
}
