import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
import { gains, hasTone, toneKeys, neutralTone } from '../src/tone.ts'
const p = blank()
p.assets = [{ id: 'a', name: 'A.mp4', kind: 'video', frames: 300, hasSound: true }]
p.clips = [clip(p.assets[0], 0), clip(p.assets[0], 300)]
const [a, b] = p.clips
test('SDR controls are optional, bounded, and follow video layers in color paste', () => {
  validate(p)
  assert.equal(hasTone(a), false)
  for (const key of toneKeys) {
    for (const invalid of [NaN, Infinity, -Infinity, null, '0', key === 'exposure' ? 4.01 : 101, -101]) {
      assert.throws(() => edit(p, { type: 'change', id: a.id, patch: { [key]: invalid } }))
    }
  }
  const audio = clip(p.assets[0], 0, 'A1')
  assert.throws(() => validate({ ...p, clips: [{ ...audio, temperature: -5 }] }))
  const warm = { temperature: 57, tint: 10, exposure: 1.3, shadows: 15, highlights: -25 }
  const result = parseCommands(p, a.id, 0, '색온도 57\n색조 10\n노출 +1.3 EV\n어두운 영역 15\n밝은 영역 -25')
  const mirrored = plan(result.project, [
    { type: 'pasteAttributes', sourceId: a.id, ids: [b.id], fields: ['color'] },
  ]).project
  for (const c of mirrored.clips) for (const key of toneKeys) assert.equal(c[key], warm[key])
  assert.equal(hasTone(p.clips[0]), false)
  assert.throws(() => parseCommands(p, a.id, 0, '노출 -4.1'))
})
test('white balance preserves neutral luminance and exposure is relative to linear light', () => {
  for (const temperature of [-100, 0, 65, 100])
    for (const tint of [-100, 0, 15, 100]) {
      const { r, g, b } = gains({ temperature, tint, exposure: 1 })
      assert.ok(Math.abs(0.2126 * r + 0.7152 * g + 0.0722 * b - 2) < 1e-6)
    }
})
test('unpacking a graded sequence requires explicitly clearing its correction', () => {
  const q = edit(p, { type: 'nest', ids: [a.id, b.id], name: '인터뷰' })
  const id = q.clips[0].id
  const r = edit(q, { type: 'change', id, patch: { shadows: 10 } })
  assert.throws(() => edit(r, { type: 'expandSequence', id }), /색보정/)
  const s = edit(r, { type: 'change', id, patch: neutralTone })
  assert.equal(edit(s, { type: 'expandSequence', id }).clips.length, 2)
})
