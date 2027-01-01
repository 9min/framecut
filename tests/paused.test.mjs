import test from 'node:test'
import assert from 'node:assert/strict'
import { PausedFrames, PausedPosition } from '../src/paused-frames.ts'
import { blank, clip, edit } from '../src/model.ts'
import { frames } from '../src/media.ts'

function source() {
  const live = new Set(),
    decoded = []
  function sample(time, w = 1920, h = 1080) {
    const item = {
      codedWidth: w,
      codedHeight: h,
      time,
      close() {
        assert.ok(live.delete(item), 'released twice')
      },
      clone() {
        assert.ok(live.has(item))
        return sample(time, w, h)
      },
    }
    live.add(item)
    return item
  }
  const sink = {
    async getSample(time) {
      decoded.push(time)
      return sample(time)
    },
  }
  return { sample, sink, live, decoded }
}
test('one active paused position, cloned readers outlive eviction, late decode is never retained', () => {
  const pos = new PausedPosition()
  const { sample, sink, live } = source()
  assert.equal(pos.request('a', 25), undefined)
  const cache = pos.request('a', 25)
  const first = sample(0)
  cache.put(sink, 0, first)
  cache.put(sink, 0, first)
  first.close()
  assert.equal(live.size, 1)
  assert.equal(cache.get({}, 0), undefined)
  assert.equal(cache.get(sink, 0.01), undefined)
  const view = cache.get(sink, 0)
  assert.equal(live.size, 2)
  assert.equal(pos.request('b', 25), undefined)
  assert.equal(live.size, 1)
  const late = sample(1)
  cache.put(sink, 1, late)
  late.close()
  view.close()
  assert.equal(live.size, 0)
  const next = pos.request('b', 25)
  const frame = sample(0)
  next.put(sink, 0, frame)
  frame.close()
  assert.equal(pos.request('b', 26), undefined)
  assert.equal(live.size, 0)
  pos.reset()
})
test('budget fits four 1080p pictures, one UHD picture or at most eight small pictures', () => {
  for (const [w, h, expected] of [
    [1920, 1080, 4],
    [3840, 2160, 1],
    [7680, 4320, 0],
    [96, 54, 8],
  ]) {
    const { sample, sink, live } = source()
    const cache = new PausedFrames()
    for (let i = 0; i < 10; i++) {
      const item = sample(i, w, h)
      cache.put(sink, i, item)
      item.close()
    }
    assert.equal(live.size, expected)
    cache.release()
    cache.release()
    assert.equal(live.size, 0)
  }
})
test('decoder clone rejection falls back to new samples without closing the caller’s frame', () => {
  const { sink, live, sample } = source()
  const cache = new PausedFrames()
  const item = sample(2)
  const fail = () => {
    throw Error('clone unavailable')
  }
  cache.put(sink, 2, { ...item, clone: fail })
  assert.equal(live.size, 1)
  assert.equal(cache.get(sink, 2), undefined)
  const ref = sample(2)
  ref.clone = fail
  cache.put(sink, 2, { ...item, clone: () => ref })
  assert.equal(cache.get(sink, 2), undefined)
  assert.deepEqual([...live], [item])
  item.close()
  cache.release()
})
test('nested grade redraws reuse raw samples, slip and proxy swaps request new samples', async () => {
  const { sink, live, decoded } = source()
  const proxy = source()
  let video = sink
  const p = blank()
  p.assets = [{ id: 'a', kind: 'video', name: 'A.mp4', frames: 300, hasSound: false }]
  p.clips = [{ ...clip(p.assets[0], 0), len: 90 }]
  const nested = edit(p, { type: 'nest', ids: [p.clips[0].id] })
  const cache = new PausedFrames()
  const bank = { video: async () => ({ video, origin: 0 }) }
  const read = async (p) => {
    let count = 0
    for await (const frame of frames(p, bank, 29, 30, false, 1, cache)) {
      count++
      frame.close()
    }
    assert.equal(count, 1)
  }
  await read(nested)
  await read(edit(nested, { type: 'change', id: nested.clips[0].id, patch: { exposure: 1 } }))
  assert.equal(decoded.length, 1)
  assert.equal(live.size, 1)
  await read(edit(p, { type: 'slip', id: p.clips[0].id, delta: 5 }))
  assert.equal(decoded.length, 2)
  assert.ok(Math.abs((decoded[1] - decoded[0]) * 30 - 5) < 1e-7)
  video = proxy.sink
  await read(nested)
  assert.equal(proxy.decoded.length, 1)
  cache.release()
  assert.equal(live.size + proxy.live.size, 0)
})
