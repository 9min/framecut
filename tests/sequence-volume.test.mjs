import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, duration, SPF } from '../src/model.ts'
import { mix } from '../src/media.ts'
import { audioPlan } from '../src/audio-plan.ts'
import { SequenceLevels } from '../src/sequence-levels.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'

function source() {
  const p = blank()
  p.assets = [
    { id: 'A', name: 'a', kind: 'video', frames: 36, width: 1280, height: 720, hasSound: true },
    { id: 'B', name: 'b', kind: 'audio', frames: 36, hasSound: true },
  ]
  p.clips = [
    { ...clip(p.assets[0], 30), len: 18, offset: 5 },
    { ...clip(p.assets[1], 32, 'A1'), len: 14, offset: 3 },
  ]
  return p
}
const nest = (p) => edit(p, { type: 'nest', ids: p.clips.map((c) => c.id) })
async function render(p, from = 30, end = duration(p)) {
  let opened = 0,
    closed = 0
  const bank = {
    get: (a) => ({
      origin: 0,
      audio: {
        async *samples() {
          opened++
          yield {
            timestamp: 0,
            numberOfFrames: 36 * SPF,
            sampleRate: 48000,
            numberOfChannels: 1,
            copyTo(target) {
              target.fill(a.id === 'A' ? 0.125 : 0.0625, 0, 36 * SPF)
            },
            close() {
              closed++
            },
          }
        },
      },
    }),
  }
  const dst = new Float32Array((end - from) * SPF * 2)
  for await (const packet of mix(p, bank, from, end))
    dst.set(packet.samples, (Math.round(packet.timestamp * 30) - from) * SPF * 2)
  assert.equal(opened, closed)
  return dst
}

test('outer fades, nested dB curves and two simultaneous leaves keep sample time across splitting and trimming', async () => {
  const first = nest(source())
  const inner = parseCommands(
    first,
    first.clips[0].id,
    30,
    '음량 키 0dB\n1.5초 음량 키 -9dB\n페이드 인 0.2초',
  ).project
  const nested = nest(inner)
  const id = nested.clips[0].id
  const p = plan(nested, [
    { type: 'fade', side: 'out', id, frames: 8 },
    {
      type: 'volume',
      id,
      points: [
        { frame: 30, db: -3 },
        { frame: 46, db: -11 },
      ],
    },
  ]).project
  const pcm = await render(p)
  let maxError = 0
  for (let i = 0; i < 18 * SPF; i++) {
    const t = i / SPF,
      raw = t >= 2 && t < 16 ? 0.1875 : 0.125
    const dB = -3 - Math.min(8, t / 2) - Math.min(9, 0.6 * t)
    const expected = raw * 10 ** (dB / 20) * Math.min(1, t / 6) * Math.min(1, (18 - t) / 8)
    maxError = Math.max(maxError, Math.abs(expected - pcm[i * 2]))
    assert.equal(pcm[i * 2], pcm[i * 2 + 1])
  }
  assert.ok(maxError < 2e-8, String(maxError))
  const sliced = edit(p, { type: 'split', id, frame: 38 })
  assert.deepEqual(await render(sliced), pcm)
  const trimmed = edit(p, { type: 'change', id, patch: { start: 33, offset: 3, len: 15 } })
  assert.deepEqual(await render(trimmed, 36, 47), pcm.slice(6 * SPF * 2, 17 * SPF * 2))
  assert.throws(
    () => edit({ ...p, locks: { [p.clips[0].lane]: true } }, { type: 'fade', id, side: 'in', frames: 4 }),
    /잠겨/,
  )
  assert.equal(nested.clips[0].volume, undefined)
})

test('nested gain buffers are shared by siblings, bounded per block and isolated for another placement', async () => {
  const first = nest(source())
  const c = first.clips[0]
  const p = parseCommands(first, c.id, 30, '음량 -6dB\n음량 키 -6dB').project
  const q = edit(p, { type: 'placeSequence', sequence: c.sequence, lane: c.lane, frame: 48 })
  const entries = audioPlan(q, 30, 66).block(30, 66)
  assert.ok(entries[0].level)
  assert.equal(entries[0].level, entries[1].level)
  assert.equal(entries[2].level, undefined)
  const buf = new SequenceLevels()
  const arr = buf.block(entries[0].level, 30, SPF * 6)
  assert.equal(buf.block(entries[1].level, 30, SPF * 6), arr)
  assert.equal(buf.block({ ...entries[0].level }, 36, SPF * 6), arr)
  const pcm = await render(q)
  assert.ok(Math.abs(20 * Math.log10(pcm[0] / pcm[18 * SPF * 2]) + 12) < 1e-5)
  assert.equal(q.clips[1].volume, undefined)
})

test('retimed sound uses outer fades on the timeline clock, including reverse and pitch lock', async () => {
  for (const settings of [{ from: 125 }, { from: 100, reverse: true }, { from: 125, preservePitch: true }]) {
    const p = source()
    p.clips.length = 1
    const base = nest(edit(p, { type: 'speed', id: p.clips[0].id, ...settings }))
    const c = base.clips[0]
    const faded = edit(base, { type: 'fade', id: c.id, side: 'in', frames: c.len })
    const ref = await render(base, 31)
    const got = await render(faded, 31)
    assert.ok(ref.some((x) => Math.abs(x) > 0.01))
    let worst = 0
    for (let i = 0; i < ref.length; i++)
      worst = Math.max(worst, Math.abs(got[i] - (ref[i] * (1 + Math.floor(i / 2) / SPF)) / c.len))
    assert.ok(worst < 2e-8, JSON.stringify({ settings, worst }))
  }
})
