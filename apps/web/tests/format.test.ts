import { describe, expect, it } from 'vitest'

import { formatJson, formatRemaining } from '../src/format'

describe('formatJson', () => {
  it('matches JSON.stringify for ordinary values', () => {
    const value = {
      text: 'a "quoted" {brace}, [bracket]: \\ \n ü',
      empty: { object: {}, array: [], string: '' },
      list: [1, -2.5, true, null, { nested: [[]] }],
    }

    expect(formatJson(JSON.stringify(value))).toBe(
      JSON.stringify(value, null, 2),
    )
    expect(formatJson(JSON.stringify(value, null, 7))).toBe(
      JSON.stringify(value, null, 2),
    )
    expect(formatJson('"text"')).toBe('"text"')
  })

  it('keeps values that parsing would change', () => {
    expect(
      formatJson('{"id":12345678901234567890,"a":1.0,"a":"\\u00e9"}'),
    ).toBe('{\n  "id": 12345678901234567890,\n  "a": 1.0,\n  "a": "\\u00e9"\n}')
  })
})

describe('formatRemaining', () => {
  it.each([
    [24 * 3_600_000, '24h 0m'],
    [3_600_000 - 1, '1h 0m'],
    [90_000, '2m'],
    [-5, '0m'],
  ])('formats %i ms as %s', (milliseconds, expected) => {
    expect(formatRemaining(milliseconds)).toBe(expected)
  })
})
