import test from 'node:test'
import assert from 'node:assert/strict'
import { position, repeatedSound } from '../src/repeat.ts'
import { blank, SPF, FPS } from '../src/model.ts'
test('queue clock stays absolute when a read starts inside a repeat range', () => {
  for (const length of [1, 2, 7, 15, 31, 75]) {
    const span = { a: 121, b: 121 + length }
    for (let i = 0; i < length * 7; i++) assert.equal(position(i + 121, span), 121 + (i % length))
    assert.equal(position(765), 765)
  }
})
test('partial first passes feed the exact next loop without inserting padding', async () => {
  for (const length of [1, 2, 11, 12, 13, 59, 60, 61, 311]) {
    const span = { a: 46, b: 46 + length }
    const start = span.b - Math.min(5, length)
    const stream = repeatedSound(blank(), {}, start, span)
    let cursor = start
    for await (const part of stream) {
      assert.equal(Math.round(part.timestamp * FPS), cursor)
      const size = part.samples.length / (SPF * 2)
      assert.ok(size > 0 && Number.isInteger(size))
      if (part.cycle) {
        assert.equal(part.cycle, length)
        assert.equal(position(cursor, span), span.a)
        break
      }
      cursor += size
      if (cursor > span.b + length * 2) {
        assert.ok(length > 60)
        break
      }
    }
  }
})
