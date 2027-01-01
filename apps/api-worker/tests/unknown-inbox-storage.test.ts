import {
  runInDurableObject,
} from 'cloudflare:test'

import {
  env,
  exports,
} from 'cloudflare:workers'

import {
  describe,
  expect,
  it,
} from 'vitest'

import {
  authorizedRequest,
  createTestInbox,
} from './support/api-worker-fixtures.js'

const token = 't'.repeat(43)

function requestsFor(inboxId: string) {
  const api =
    `https://reqbug.test/api/v1/inboxes/${inboxId}`

  return [
    new Request(
      `https://reqbug.test/h/${inboxId}/${token}`,
      { method: 'POST', body: 'late' },
    ),
    authorizedRequest(api, token),
    authorizedRequest(`${api}/requests`, token),
    new Request(`${api}/live-tickets`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }),
    new Request(`${api}/live?ticket=${token}`, {
      headers: {
        Upgrade: 'websocket',
        'Sec-WebSocket-Protocol': 'reqbug.v1',
      },
    }),
    new Request(api, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }),
  ]
}

async function expectNothingStored(
  inboxId: string,
): Promise<void> {
  for (const request of requestsFor(inboxId)) {
    const response =
      await exports.default.fetch(request)

    expect(response.status).toBe(404)
  }

  await runInDurableObject(
    env.INBOXES.getByName(inboxId),
    (_instance, state) => {
      expect(
        state.storage.sql
          .exec('SELECT name FROM sqlite_master')
          .toArray(),
      ).toEqual([])
    },
  )
}

describe('storage for unavailable inboxes', () => {
  it('stores nothing for an unknown inbox', async () => {
    await expectNothingStored('u'.repeat(22))
  })

  it('stores nothing after an inbox is deleted', async () => {
    const inbox = await createTestInbox()

    await exports.default.fetch(
      new Request(
        `https://reqbug.test/api/v1/inboxes/${inbox.inboxId}`,
        {
          method: 'DELETE',
          headers: {
            Authorization:
              `Bearer ${inbox.readToken}`,
          },
        },
      ),
    )

    await expectNothingStored(inbox.inboxId)
  })
})
