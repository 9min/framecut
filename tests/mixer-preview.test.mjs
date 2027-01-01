import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, samePictures, samePlayback, edit } from '../src/model.ts'
import { channelGains } from '../src/mixer.ts'
import { eqPresets } from '../src/equalizer.ts'
import { MixerPreview, auditionMixer, auditionEqualizer } from '../src/mixer-preview.ts'

const p = blank()
p.assets = [{ id: 'one', name: 'One', kind: 'video', hasSound: true, frames: 240 }]
const first = clip(p.assets[0], 0)
p.clips = [first]
test('equalizer previews reuse pictures and cannot restore stale gain after a different edit', () => {
  let current = p
  const input = { type: 'equalizer', id: first.id, eq: eqPresets.speech }
  const q = auditionEqualizer(p, input)
  assert.ok(samePictures(p, q))
  assert.ok(!samePlayback(p, q))
  assert.deepEqual(q.clips[0].eq, eqPresets.speech)
  assert.equal(first.eq, undefined)
  const locked = { ...p, locks: { V1: true } }
  assert.equal(auditionEqualizer(locked, input), locked)
  const seen = []
  const mixer = new MixerPreview(
    p,
    {
      running: true,
      revise: (value) => {
        seen.push(value)
        return true
      },
    },
    undefined,
    () => current,
  )
  mixer.move(input)
  assert.equal(seen.length, 1)
  current = edit(p, { type: 'change', id: first.id, patch: { gain: -12 } })
  mixer.finish(true)
  assert.equal(seen[1], current)
  mixer.move(input)
  mixer.finish(true)
  assert.equal(seen.length, 2)
})
const gain = (v) => ({ type: 'mixer', bus: 'V1', patch: { gain: v } })
test('a temporary strip has the same mix as committing the edit without changing the saved gain', () => {
  const prior = edit(p, { type: 'mixer', bus: 'master', patch: { balance: -25, gain: 2 } })
  const change = gain(-12)
  const preview = auditionMixer(prior, change)
  assert.ok(samePictures(preview, prior))
  assert.ok(!samePlayback(preview, prior))
  assert.deepEqual(channelGains(preview, first), channelGains(edit(prior, change), first))
  assert.equal(prior.mixer.V1, undefined)
  assert.equal(preview.mixer.master, prior.mixer.master)
})
test('fader preview coalesces a burst, cancels a pending move and preserves the repeat span', async () => {
  const sent = []
  const monitor = {
    running: true,
    revise: (doc, loop) => {
      sent.push([doc, loop])
      return true
    },
  }
  const loop = { a: 30, b: 90 }
  const fader = new MixerPreview(p, monitor, loop)
  for (const v of [1, 2, 3, 4]) fader.move(gain(v))
  assert.equal(sent.length, 1)
  await new Promise((resolve) => setTimeout(resolve, 205))
  assert.deepEqual(
    sent.map(([q]) => q.mixer.V1.gain),
    [1, 4],
  )
  fader.move(gain(-12))
  fader.finish(true)
  assert.equal(sent.at(-1)[0], p)
  assert.ok(sent.every(([, range]) => range === loop))
  monitor.running = false
  fader.move(gain(-5))
  await new Promise((resolve) => setTimeout(resolve, 210))
  assert.equal(sent.at(-1)[0], p)
  assert.equal(sent.length, 3)
})
test('committing a fader never schedules a rollback on unmount', () => {
  const sent = []
  const fader = new MixerPreview(p, {
    running: true,
    revise: (q) => {
      sent.push(q)
      return true
    },
  })
  fader.move(gain(-6))
  fader.finish(false)
  fader.finish(true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].mixer.V1.gain, -6)
})
