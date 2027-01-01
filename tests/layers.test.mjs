import test from 'node:test'
import assert from 'node:assert/strict'
import { frames } from '../src/media.ts'
import { blank, clip } from '../src/model.ts'
const assets = ['a', 'b', 'c'].map((id) => ({ kind: 'video', frames: 20, id, name: id }))
const p = {
  ...blank(),
  assets,
  tracks: { order: ['V3', 'V2', 'V1', 'A1'], names: {} },
  clips: assets.map((a, i) => clip(a, 0, 'V' + (i + 1))),
}
function readers({ fail, failReturn }) {
  const opened = [],
    freed = [],
    returned = []
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const bank = {
    async video(asset) {
      const { id } = asset
      return {
        origin: 0,
        video: {
          samplesAtTimestamps() {
            return {
              async next() {
                opened.push(id)
                if (id === 'c') release()
                if (id === fail) throw Error('decode error')
                await pending
                return { value: { close: () => freed.push(id) } }
              },
              async return() {
                returned.push(id)
                if (failReturn === id) throw Error('cleanup error')
                return { done: true }
              },
            }
          },
        },
      }
    },
  }
  return { bank, opened, freed, returned }
}
test(
  'independent decoders start concurrently and late sample results are closed after a peer fails',
  { timeout: 1500 },
  async () => {
    const { bank, opened, freed, returned } = readers({ fail: 'b' })
    await assert.rejects(frames(p, bank, 0, 1).next(), /decode error/)
    assert.deepEqual(opened, ['a', 'b', 'c'])
    assert.deepEqual(freed, ['a', 'c'])
    assert.deepEqual(returned, ['a', 'b', 'c'])
  },
)
test(
  'early cancellation attempts every reader cleanup even when the first reader throws',
  { timeout: 1500 },
  async () => {
    const { bank, freed, returned } = readers({ failReturn: 'a' })
    const source = frames(p, bank, 0, 10)
    const { value } = await source.next()
    value.close()
    await assert.rejects(source.return(), /cleanup error/)
    assert.deepEqual(freed, ['a', 'b', 'c'])
    assert.deepEqual(returned, ['a', 'b', 'c'])
  },
)
