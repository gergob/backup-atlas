import { expect, test } from 'vitest'
import { complete } from './licenses'

const start = '# Licenses\n\n## a - 1.0.0 (MIT)\n\nText of a\n\n## b - 2.0.0 (MIT)\n'

test('fills in a library without a text, and adds those that are not in the list', () => {
  const all = complete(start, { b: 'Text of b\n', c: 'Text of c\n' })
  expect(all).toBe('# Licenses\n\n## a - 1.0.0 (MIT)\n\nText of a\n\n## b - 2.0.0 (MIT)\n\nText of b\n\n## c\n\nText of c\n')
})

test('a library without a text stops the build', () => {
  expect(() => complete(start, { c: 'Text of c' })).toThrow(/b - 2\.0\.0/)
})
