import test from 'node:test'
import assert from 'node:assert/strict'
import { SR, SPF, clip, blank, edit, validate } from '../src/model.ts'
import { stretchRange, stretch } from '../src/stretch.ts'
import { retimed } from '../src/retime.ts'
import { parseCommands } from '../src/quick.ts'
import { operation } from '../src/commands.ts'

const asset = { id: 'a', kind: 'audio', hasSound: true, name: 'speaker', frames: 260 }
const raw = { ...clip(asset, 0), offset: 17, len: 212 }
const p = validate({ ...blank(), assets: [asset], clips: [raw] })
test('time stretch keeps stereo polarity, duration, pitch and source limits across rates and directions', () => {
  for (const [from, to, hz] of [
    [25, 25, 97],
    [50, 50, 217],
    [125, 125, 443],
    [200, 200, 1007],
    [400, 400, 217],
    [25, 400, 179],
    [150, 50, 317],
  ]) {
    for (const reverse of [false, true]) {
      const c = retimed(raw, { from, to, reverse, preservePitch: true })
      for (const start of [0, Math.floor((c.len * SPF - 1) / SR) * SR]) {
        const range = stretchRange(c, start)
        assert.ok(range.begin >= 17 * SPF && range.end <= 229 * SPF)
        const src = Float32Array.from(
          { length: (range.end - range.begin) * 2 },
          (_, i) => Math.sin(((Math.floor(i / 2) + range.begin) * 2 * Math.PI * hz) / SR) * (i % 2 ? -1 : 1),
        )
        const pcm = stretch(range, src)
        assert.equal(pcm.length, Math.min(SR, c.len * SPF - start) * 2)
        let count = 0,
          power = 0
        for (let i = 0; i < pcm.length; i += 2) {
          assert.ok(pcm[i] === -pcm[i + 1])
          power += pcm[i] ** 2
          if (i && pcm[i] > 0 && pcm[i - 2] <= 0) count++
        }
        assert.ok(power > 0.2 * pcm.length)
        assert.ok(
          Math.abs(count - (hz * pcm.length) / 2 / SR) < 2.1,
          JSON.stringify({ from, to, hz, reverse, count }),
        )
      }
    }
  }
})
test('pitch control on a split ramp changes no timing, gains or envelopes', () => {
  const q = parseCommands(p, raw.id, 0, '속도 50%에서 150% 역재생 음높이 유지').project
  assert.equal(q.clips[0].clock.preservePitch, true)
  const cut = edit(q, { type: 'split', frame: 73, id: raw.id })
  const target = cut.clips[1]
  const next = parseCommands(cut, target.id, 100, '속도 50%에서 150% 역재생 음높이 해제').project
  assert.ok(!next.clips[1].clock.preservePitch)
  assert.deepEqual({ ...next.clips[1], clock: { ...next.clips[1].clock, preservePitch: true } }, target)
  assert.throws(() =>
    validate({ ...q, clips: [{ ...target, clock: { ...target.clock, preservePitch: 1 } }] }),
  )
  assert.throws(() => operation.parse({ type: 'speed', id: raw.id, from: 75, preservePitch: 'yes' }))
})
test('fractional trims, silence and a one-frame tail stay finite', () => {
  const c = retimed({ ...raw, len: 1 }, { from: 400, to: 400, reverse: true, preservePitch: true })
  const r = stretchRange(c, 0)
  const a = stretch(r, new Float32Array(2 * (r.end - r.begin)))
  assert.equal(a.length, SPF * 2)
  assert.ok(a.every((x) => x === 0))
  const slow = retimed(
    { ...c, clock: { ...c.clock, lo: 17.04, hi: 17.31 } },
    { from: 25, to: 25, preservePitch: true },
  )
  const b = stretchRange(slow, 0)
  const result = stretch(b, new Float32Array(2 * (b.end - b.begin)).fill(0.25))
  assert.ok(result.every((x) => x === 0.25))
})
