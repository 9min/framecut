import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, duration, SPF } from '../src/model.ts'
import { mix } from '../src/media.ts'
import { channelModes, sourcePlanes } from '../src/audio-channels.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
const raw = { kind: 'video', hasSound: true, id: 'camera', frames: 30, name: 'Camera' }
const video = clip(raw, 0)
const p = validate({ ...blank(), assets: [raw], clips: [video] })
const id = video.id
const change = (audioChannels) => ({ type: 'change', id, patch: { audioChannels } })
const bank = (sampleRate, channels) => ({
  get() {
    return {
      origin: 0,
      audio: {
        async *samples() {
          yield {
            timestamp: 0,
            sampleRate,
            numberOfFrames: sampleRate,
            numberOfChannels: channels,
            copyTo(data, { planeIndex }) {
              assert.ok(planeIndex < channels)
              data.fill(planeIndex ? -0.125 : 0.25)
            },
            close() {},
          }
        },
      },
    }
  },
})
const route = {
  stereo: [0.25, -0.125],
  left: [0.25, 0.25],
  right: [-0.125, -0.125],
  swap: [-0.125, 0.25],
  mono: [0.0625, 0.0625],
}
test('channel routing survives nesting, 44.1kHz resampling, reverse and pitch-preserving speed changes', async () => {
  for (const audioChannels of channelModes) {
    const src = edit(p, change(audioChannels))
    for (const speed of [undefined, { from: 150, reverse: true }, { from: 80, preservePitch: true }]) {
      const playback = speed ? edit(src, { type: 'speed', id, ...speed }) : src
      const q = edit(playback, { type: 'nest', ids: [id] })
      for (const sampleRate of [48000, 44100]) {
        const expected = route[audioChannels]
        let a = 0,
          b = 0,
          n = 0
        for await (const x of mix(q, bank(sampleRate, 2), 0, duration(q))) {
          for (let i = 0; i < x.samples.length; i += 2) {
            if (n >= SPF * 4 && n < SPF * 12) {
              a = Math.max(a, Math.abs(x.samples[i] - expected[0]))
              b = Math.max(b, Math.abs(x.samples[i + 1] - expected[1]))
            }
            n++
          }
        }
        assert.equal(n, duration(q) * SPF)
        assert.ok(a < 1e-5 && b < 1e-5, JSON.stringify({ a, b, speed, sampleRate, audioChannels }))
      }
    }
    assert.deepEqual(sourcePlanes(audioChannels, 1), [0, 0])
  }
})
test('clip-level choice follows audio extraction, merge, pasting audio and split without changing other instances', () => {
  const left = parseCommands(p, id, 0, '오디오 채널 왼쪽만').project
  const detached = edit(left, { type: 'detachAudio', id })
  const sound = detached.clips.at(-1)
  assert.equal(sound.audioChannels, 'left')
  const q = edit(detached, { ...change('right'), id: sound.id })
  const merged = edit(q, { type: 'pairAudio', id, audioId: sound.id, mode: 'merge' })
  assert.equal(merged.clips[0].audioChannels, 'right')
  const cut = edit(merged, { type: 'split', id, frame: 8 })
  assert.deepEqual(
    cut.clips.map((c) => c.audioChannels),
    ['right', 'right'],
  )
  const first = edit(cut, change('mono'))
  assert.deepEqual(
    first.clips.map((c) => c.audioChannels),
    ['mono', 'right'],
  )
  const copy = edit(first, {
    type: 'pasteAttributes',
    sourceId: id,
    ids: [cut.clips[1].id],
    fields: ['audio'],
  })
  assert.deepEqual(
    copy.clips.map((c) => c.audioChannels),
    ['mono', 'mono'],
  )
  assert.equal(p.clips[0].audioChannels, undefined)
})
test('source channel is validated at load, edit, locked-track and MCP preview boundaries', () => {
  assert.throws(() => edit({ ...p, locks: { V1: true } }, change('mono')), /잠겨/)
  assert.throws(() => validate({ ...p, clips: [{ ...video, audioChannels: 'oops' }] }))
  assert.throws(() => edit({ ...p, assets: [{ ...raw, hasSound: false }] }, change('left')), /음향/)
  assert.throws(() => plan(p, [change('bad')]))
  assert.match(plan(p, [change('swap')]).changes[0], /소스 채널 → 좌우 교환/)
  const nested = edit(p, { type: 'nest', ids: [id] })
  assert.throws(() => edit(nested, { ...change('left'), id: nested.clips[0].id }), /음향/)
})
