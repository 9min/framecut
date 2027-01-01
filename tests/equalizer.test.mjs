import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate, duration, SR, SPF, samePlayback } from '../src/model.ts'
import { mix } from '../src/media.ts'
import { eqPresets, neutralEQ, eqBands, responseDB, EqualizerState } from '../src/equalizer.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'

const asset = { kind: 'video', hasSound: true, id: 'take', frames: 60, name: 'Take', info: { channels: 2 } }
const original = clip(asset, 0)
const id = original.id
const p = validate({ ...blank(), assets: [asset], clips: [original] })
const set = (eq, clipId = id) => ({ type: 'change', id: clipId, patch: { eq } })
const testEq = { lowCut: 40, low: 12, mid: 12, frequency: 200, q: 4, high: -12, bypass: false }
function bank(rate = SR) {
  const wave = [220, 3100].map((freq) =>
    Float32Array.from(
      { length: rate * 2 },
      (_, i) => 0.05 * (Math.sin((2 * Math.PI * i * freq) / rate) + Math.cos((2 * Math.PI * i * 40) / rate)),
    ),
  )
  return {
    get: () => ({
      origin: 0,
      audio: {
        async *samples(start, end) {
          for (let pos = 0; pos < wave[0].length; pos += 1024) {
            const size = Math.min(1024, wave[0].length - pos)
            if ((pos + size) / rate <= start || pos / rate >= end) continue
            yield {
              timestamp: pos / rate,
              sampleRate: rate,
              numberOfChannels: 2,
              numberOfFrames: size,
              copyTo(a, { planeIndex }) {
                a.set(wave[planeIndex].subarray(pos, pos + size))
              },
              close() {},
            }
          }
        },
      },
    }),
  }
}
async function pcm(q, b, start = 0, end = duration(q)) {
  const result = new Float32Array((end - start) * SPF * 2)
  let offset = 0
  for await (const { samples } of mix(q, b, start, end)) {
    result.set(samples, offset)
    offset += samples.length
  }
  assert.equal(offset, result.length)
  return result
}
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, JSON.stringify({ a, b, tol }))
function compare(a, b, tol = 1e-6) {
  assert.equal(a.length, b.length)
  let worst = 0
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]))
  near(worst, 0, tol)
}
test('shelf corner, cutoff, bell center and impulse match the displayed response', () => {
  for (const [patch, f, gain] of [
    [{ low: 6 }, 150, 3],
    [{ high: -8 }, 6000, -4],
    [{ lowCut: 90 }, 90, -3.0103],
    [{ mid: 8 }, 2400, 8],
  ]) {
    near(responseDB(eqBands({ ...neutralEQ, ...patch }), f), gain, 0.0001)
  }
  for (const eq of [testEq, ...Object.values(eqPresets)]) {
    const pcm = new Float32Array(SR)
    pcm[0] = 1
    new EqualizerState(eq).process(pcm)
    for (const hz of [20, 60, 150, 200, 400, 1000, 2400, 6000, 16000]) {
      let x = 0,
        y = 0
      for (let i = 0; i < pcm.length; i += 2) {
        const w = (Math.PI * hz * i) / SR
        x += pcm[i] * Math.cos(w)
        y += pcm[i] * Math.sin(w)
        if (pcm[i + 1] !== 0) assert.fail('stereo leak')
      }
      near(20 * Math.log10(Math.hypot(x, y)), responseDB(eqBands(eq), hz), 0.001)
    }
  }
})
test('range starts warm up the filter without changing nested, timed, or resampled audio', async () => {
  const src = edit(p, set(testEq))
  for (const rate of [48000, 44100]) {
    const b = bank(rate)
    for (const clock of [undefined, { from: 175, reverse: true }, { from: 90, preservePitch: true }]) {
      const q = clock ? edit(src, { type: 'speed', id, ...clock }) : src
      const nested = edit(q, { type: 'nest', ids: [id] })
      const full = await pcm(q, b)
      const part = await pcm(nested, b, 17, 29)
      compare(full.subarray(17 * 2 * SPF, 29 * 2 * SPF), part, 0.00001)
    }
  }
})
test('bypass preserves the exact waveform and filters do not spill across tracks or cuts', async () => {
  const clean = await pcm(p, bank())
  const filtered = edit(p, set(eqPresets.rumble))
  const off = edit(filtered, set({ ...eqPresets.rumble, bypass: true }))
  assert.deepEqual(await pcm(off, bank()), clean)
  const sep = edit(filtered, { type: 'split', id, frame: 23 })
  assert.equal(samePlayback(filtered, sep), false)
  const quiet = edit(sep, { type: 'change', id: sep.clips[1].id, patch: { muted: true } })
  const result = await pcm(quiet, bank())
  assert.ok(result.subarray(23 * SPF * 2).every((x) => x === 0))
  const other = { ...clip(asset, 3, 'A1'), len: 37 }
  const pair = validate({ ...quiet, clips: [...quiet.clips, other] })
  const sum = await pcm(pair, bank())
  const expected = result.slice()
  for (let i = 0; i < 37 * SPF * 2; i++) expected[i + 3 * SPF * 2] += clean[i]
  compare(sum, expected)
})
test('EQ is independent of gain during transfer, detach, merge and stereo splits', () => {
  const q = edit(p, set(eqPresets.speech))
  const split = edit(q, { type: 'splitStereo', id })
  for (const c of split.clips.filter((c) => c.lane.startsWith('A'))) assert.deepEqual(c.eq, eqPresets.speech)
  const detached = edit(q, { type: 'detachAudio', id })
  const audioId = detached.clips.find((c) => c.lane === 'A1').id
  assert.deepEqual(detached.clips.find((c) => c.id === audioId).eq, eqPresets.speech)
  const merged = edit(edit(detached, set(eqPresets.warm, audioId)), {
    type: 'pairAudio',
    id,
    audioId,
    mode: 'merge',
  })
  assert.deepEqual(merged.clips[0].eq, eqPresets.warm)
  const second = { ...clip(asset, 60), gain: -8 }
  const copy = edit(
    { ...merged, clips: [...merged.clips, second] },
    { type: 'pasteAttributes', sourceId: id, ids: [second.id], fields: ['eq'] },
  )
  assert.deepEqual(copy.clips[1].eq, eqPresets.warm)
  assert.equal(copy.clips[1].gain, -8)
})
test('agent commands, lock, native archive and source checks enforce the EQ limits', () => {
  const q = parseCommands(p, id, 0, '대사 선명하게\nEQ 끄기').project
  assert.deepEqual(q.clips[0].eq, { ...eqPresets.speech, bypass: true })
  assert.match(plan(p, [set(eqPresets.rumble)]).changes[0], /저역 차단 100Hz/)
  for (const patch of [
    { bypass: 1 },
    { high: 13 },
    { q: 0 },
    { lowCut: 25 },
    { frequency: 90 },
    { mid: -13 },
    { low: Infinity },
    { extra: 1 },
  ]) {
    const eq = { ...neutralEQ, ...patch }
    assert.throws(() => plan(p, [set(eq)]))
    assert.throws(() => validate({ ...p, clips: [{ ...original, eq }] }))
  }
  assert.throws(() => edit({ ...p, locks: { V1: true } }, set(testEq)), /잠겨/)
  assert.throws(() => edit({ ...p, assets: [{ ...asset, hasSound: false }] }, set(testEq)), /이퀄라이저/)
})
