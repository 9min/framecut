import test from 'node:test'
import assert from 'node:assert/strict'
import { OutputPictures } from '../src/output-pictures.ts'
const image = (width = 960, height = 540) => ({
  width,
  height,
  closed: 0,
  close() {
    this.closed++
    this.width = this.height = 0
  },
})
test('six recently inspected frames survive revisits and older bitmaps are closed exactly once', () => {
  const frames = Array.from({ length: 8 }, () => image())
  const bank = new OutputPictures()
  for (let i = 0; i < 6; i++) bank.keep(i, frames[i])
  assert.equal(bank.read(0), frames[0])
  bank.keep(6, frames[6])
  assert.equal(frames[1].closed, 1)
  assert.equal(bank.read(1), undefined)
  assert.equal(bank.read(0), frames[0])
  bank.keep(0, frames[7])
  assert.equal(frames[0].closed, 1)
  bank.clear()
  bank.clear()
  assert.ok(frames.every((p) => p.closed === 1))
})
test('decoded pixel budget limits mixed sizes including portrait and oversized frames', () => {
  const a = image(540, 960),
    b = image(540, 540),
    c = image(3840, 2160)
  const bank = new OutputPictures(3 * 1024 * 1024)
  bank.keep(0, a)
  bank.keep(1, b)
  assert.equal(a.closed, 1)
  assert.equal(bank.read(1), b)
  bank.keep(2, c)
  assert.equal(bank.read(2), undefined)
  assert.equal(c.closed, 1)
  bank.clear()
  assert.equal(b.closed, 1)
})
