import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit } from '../src/model.ts'
import { frames } from '../src/media.ts'
import { repeats } from '../src/transitions.ts'
import { plan } from '../src/commands.ts'

function sample(head, tail, type = 'dissolve', both = true) {
  let p = blank()
  p.assets = ['left', 'right'].map((id) => ({ name: id, id, kind: 'video', frames: 60, hasSound: false }))
  p.clips = p.assets.map((a, i) => clip(a, 60 * i))
  const [a, b] = p.clips
  p = edit(p, { type: 'nest', ids: [a.id] })
  if (both) p = edit(p, { type: 'nest', ids: [b.id] })
  const [left, right] = p.clips.slice().sort((a, b) => a.start - b.start)
  p = {
    ...p,
    clips: [
      { ...left, len: 60 - tail },
      { ...right, start: 60 - tail, len: 60 - head, offset: head },
    ],
  }
  return plan(p, [{ type: 'transition', id: left.id, kind: type, frames: 20 }]).project
}
function fake(fail) {
  const stamps = { left: [], right: [] }
  const alive = new Set()
  let closed = 0,
    opened = 0
  const bank = {
    async video({ id }) {
      return {
        origin: 0,
        video: {
          async *samplesAtTimestamps(times) {
            opened++
            try {
              for (const seconds of times) {
                const f = Math.round(seconds * 60) / 2
                if (fail?.(id, f)) throw Error('test decode failure')
                stamps[id].push(f)
                const ticket = {}
                alive.add(ticket)
                yield {
                  close() {
                    assert.ok(alive.delete(ticket), 'sample released twice')
                  },
                }
              }
            } finally {
              closed++
            }
          },
        },
      }
    },
  }
  return {
    bank,
    stamps,
    alive,
    check() {
      assert.ok(opened > 0)
      assert.equal(closed, opened)
      assert.equal(alive.size, 0)
    },
  }
}
test('read available handles on two sequences and hold only their missing frames', async () => {
  for (const [head, tail] of [
    [0, 0],
    [4, 6],
    [13, 11],
  ]) {
    const p = sample(head, tail)
    assert.equal(repeats(p, ...p.clips, 20), Math.max(0, 10 - head) + Math.max(0, 10 - tail))
    const cut = p.clips[1].start
    const r = fake()
    for await (const f of frames(p, r.bank, cut - 10, cut + 10)) f.close()
    for (const [side, offset] of [
      ['left', cut],
      ['right', head],
    ]) {
      const expected = Array.from({ length: 20 }, (_, i) => i + offset - 10).filter((x) => x >= 0 && x < 60)
      if (!head && !tail) {
        if (side === 'left') expected.push(59)
        else expected.unshift(0)
      } else if (offset - 10 < 0) expected.unshift(0)
      else if (offset + 10 > 60) expected.push(59)
      assert.deepEqual(r.stamps[side], expected)
    }
    r.check()
  }
})
test('held handles outlive the decoder and stay valid across cancellation and reverse disposal', async () => {
  for (const both of [true, false]) {
    const p = sample(0, 0, 'wipe', both)
    const r = fake(),
      source = frames(p, r.bank, 50, 70, false, 0.5),
      queue = []
    for (let n = 0; n < 8; n++) queue.push((await source.next()).value)
    await source.return()
    if (both) {
      assert.deepEqual(r.stamps.right, [0])
      assert.equal(r.alive.size, 9)
    }
    for (const f of queue.reverse()) f.close()
    r.check()
  }
})
test('stop and release held frames on nested decode failure and after seeking into the post-roll', async () => {
  const p = sample(0, 0)
  const r = fake((id, f) => id === 'right' && f === 2)
  await assert.rejects(async () => {
    for await (const frame of frames(p, r.bank, 60, 70)) frame.close()
  }, /decode failure/)
  r.check()
  const seek = fake()
  for await (const frame of frames(p, seek.bank, 68, 69)) frame.close()
  assert.deepEqual(seek.stamps, { left: [59], right: [8] })
  seek.check()
})
