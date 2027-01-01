import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { CaptureDetail } from '@reqbug/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createReplay } from '../src/replay'

type ReplayDetail = Parameters<typeof createReplay>[0]['detail']

function replay(
  overrides: Partial<ReplayDetail> = {},
  body: Uint8Array = new Uint8Array(),
  target = 'http://localhost:3000',
) {
  return createReplay({
    detail: {
      id: 'whr_1',
      method: 'POST',
      path: '/',
      query: [],
      headers: [],
      ...overrides,
    },
    body,
    target: new URL(target),
  })
}

function requestLine(
  overrides: Partial<ReplayDetail>,
  target?: string,
): string | undefined {
  return replay(overrides, undefined, target).http.split('\n')[0]
}

describe('replay URL', () => {
  it('adds the captured path and query to the target', () => {
    const query = [
      { name: 'a', value: '1 2' },
      { name: 'a', value: "'&#{{x}}" },
    ]

    expect(requestLine({ path: '/events', query })).toBe(
      'POST http://localhost:3000/events?a=1+2&a=%27%26%23%7B%7Bx%7D%7D',
    )
    expect(
      requestLine({ path: '/events' }, 'http://localhost:3000/hooks/'),
    ).toBe('POST http://localhost:3000/hooks/events')
    expect(requestLine({}, 'http://localhost:3000/hooks')).toBe(
      'POST http://localhost:3000/hooks',
    )
  })

  it.each(['//evil.test/x', '/\\evil.test', '/@evil.test', '/../..//evil.test'])(
    'keeps the target host for the path %s',
    (path) => {
      const url = requestLine({ path })?.slice('POST '.length) ?? ''

      expect(new URL(url).host).toBe('localhost:3000')
    },
  )
})

describe('.http replay', () => {
  it('reads the body from the downloaded file', () => {
    const { http } = replay(
      { headers: [{ name: 'content-type', value: 'application/json' }] },
      new Uint8Array([1]),
    )

    expect(http).toBe(
      'POST http://localhost:3000/\n' +
        'content-type: application/json\n' +
        '\n' +
        '< ./whr_1.bin\n',
    )
  })

  it('leaves out connection headers and reports unsafe ones', () => {
    const { curl, http, omittedHeaders } = replay({
      headers: [
        { name: 'host', value: 'reqbug.test' },
        { name: 'content-length', value: '1' },
        { name: 'cf-ray', value: 'ray' },
        { name: '###', value: 'new request' },
        { name: 'x-template', value: '{{$processEnv SECRET}}' },
        { name: 'x-escape', value: '\u001b[201~' },
        { name: 'x-kept', value: 'yes' },
      ],
    })

    expect(http).toBe('POST http://localhost:3000/\nx-kept: yes\n')
    expect(curl.match(/--header .*/gu)).toEqual(["--header 'x-kept: yes'"])
    expect(omittedHeaders).toEqual(['###', 'x-template', 'x-escape'])
  })
})

describe.skipIf(process.platform === 'win32')('curl replay', () => {
  const directory = mkdtempSync(join(tmpdir(), 'reqbug-replay-'))
  let server: Server
  let origin: string
  let received: {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
    body: Uint8Array
  }

  beforeAll(async () => {
    server = createServer(async (request, response) => {
      const chunks: Buffer[] = []

      for await (const chunk of request) {
        chunks.push(chunk)
      }

      const { method, url, headers } = request

      received = {
        method,
        url,
        headers,
        body: new Uint8Array(Buffer.concat(chunks)),
      }
      response.end()
    })

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(() => {
    server.close()
    rmSync(directory, { recursive: true })
  })

  async function run(
    overrides: Partial<ReplayDetail>,
    body?: Uint8Array,
  ) {
    // Standard input, like a pasted command, has no argument size limit.
    const { curl } = replay(overrides, body, origin)
    const shell = promisify(execFile)('sh', ['-s'], { cwd: directory })

    shell.child.stdin?.end(curl)
    await shell

    return received
  }

  it.each([
    ['binary', Uint8Array.from({ length: 256 }, (_, index) => index)],
    ['quoted', new TextEncoder().encode(`{"a":"'\\"$(x)\`%s\\\\"}\r\n`)],
    ['largest', new Uint8Array(256 * 1024).fill(39)],
  ])('sends the exact %s body', async (_, body) => {
    const request = await run({ path: '/events' }, body)

    expect(request.method).toBe('POST')
    expect(request.url).toBe('/events')
    expect(Buffer.compare(request.body, body)).toBe(0)
    expect(request.headers).not.toHaveProperty('content-type')
  })

  it('never lets captured values reach the shell', async () => {
    const attack = `'; touch pwned; '$(touch pwned)\`touch pwned\``

    const request = await run(
      {
        path: `/${attack}[1-3]`,
        query: [{ name: attack, value: attack }],
        headers: [
          { name: 'x-attack', value: attack },
          { name: "x-'quoted'", value: 'yes' },
          { name: 'x-empty', value: '' },
        ],
      },
      new TextEncoder().encode(attack),
    )

    expect(existsSync(join(directory, 'pwned'))).toBe(false)
    expect(request.headers).toMatchObject({
      'x-attack': attack,
      "x-'quoted'": 'yes',
      'x-empty': '',
    })
    expect(
      new URL(request.url ?? '', origin).searchParams.get(attack),
    ).toBe(attack)
  })

  it.each(['GET', 'HEAD', 'PUT', 'DELETE'] as CaptureDetail['method'][])(
    'replays %s without a body',
    async (method) => {
      const request = await run({ method })

      expect(request.method).toBe(method)
      expect(request.body).toHaveLength(0)
    },
  )
})
