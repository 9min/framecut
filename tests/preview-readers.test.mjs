import assert from 'node:assert/strict'
import test from 'node:test'
import { Bank } from '../src/media.ts'
test('proxy files stay live until both viewing and seeking stop, even after successive replacements', () => {
  const bank = new Bank()
  const released = []
  const old = (n) => ({
    dispose() {
      released.push(n)
    },
  })
  bank.retirePreview(old(0))
  assert.deepEqual(released, [0])
  const timeline = bank.holdPreview(),
    multicam = bank.holdPreview()
  bank.retirePreview(old(1))
  timeline()
  timeline()
  const seek = bank.holdPreview()
  bank.retirePreview(old(2))
  multicam()
  assert.deepEqual(released, [0])
  assert.equal(bank.retired.length, 2)
  seek()
  assert.equal(bank.retired.length, 0)
  assert.deepEqual(released, [0, 1, 2])
  bank.retirePreview(old(3))
  assert.deepEqual(released, [0, 1, 2, 3])
})
