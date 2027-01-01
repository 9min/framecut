import test from 'node:test'
import assert from 'node:assert/strict'
import { handoff, position, repeatedSound } from '../src/repeat.ts'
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

test('새 반복 범위는 같은 오디오 시각에 현재 프레임이나 새 IN으로 이어진다', () => {
  const ranges = [undefined, { a: 3, b: 68 }, { a: 15, b: 16 }, { a: 15, b: 30 }, { a: 450, b: 850 }]
  for (const before of ranges)
    for (const after of ranges) {
      const epoch = -12.5
      for (const boundary of [before?.a ?? 0, before?.b ?? 15, 720, 1201, 109003]) {
        const r = handoff(boundary, epoch, before, after)
        const current = position(boundary, before)
        assert.ok(Math.abs(r.epoch + r.from / FPS - r.at) < 1e-9)
        assert.equal(r.at, epoch + boundary / FPS)
        if (after && (current < after.a || current >= after.b)) assert.equal(r.from, after.a)
        else assert.equal(r.from, current)
        if (before) assert.equal(r.cycles * (before.b - before.a) + current, boundary)
        else assert.equal(r.cycles, 0)
      }
    }
})
