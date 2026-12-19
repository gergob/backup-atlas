import { expect, test } from 'vitest'
import { dayFromInput, dayToInput } from '@/lib/filters'

test('a date field gives a day, but not while its year is half typed', () => {
  expect(dayFromInput('2024-07-14')).toEqual(new Date(2024, 6, 14))
  expect(dayToInput(new Date(2024, 6, 14).getTime())).toBe('2024-07-14')
  expect(dayFromInput('')).toBe(null)
  for (const half of ['0002-07-14', '0020-07-14', '0202-07-14']) expect(dayFromInput(half)).toBe(null)
})
