import type { SQLiteNamedQueryParams, SQLiteValue } from '../types'

function values(params: SQLiteNamedQueryParams): SQLiteValue[] {
  return Object.values(params)
}

function entries(params: SQLiteNamedQueryParams): [string, SQLiteValue][] {
  return Object.entries(params)
}

it('keeps named records compatible with standard object enumeration', () => {
  const params: SQLiteNamedQueryParams = { ':value': 7, ':empty': null }
  expect(values(params)).toEqual([7, null])
  expect(entries(params)).toEqual([
    [':value', 7],
    [':empty', null],
  ])
})
