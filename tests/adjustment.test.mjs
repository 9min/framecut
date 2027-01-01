import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { matchSource } from '../src/match.ts'
import { interchange } from '../src/interchange.ts'
import { parseCommands } from '../src/quick.ts'
import { plan } from '../src/commands.ts'
const p = blank()
p.assets = [{ id: 'a', name: 'A.mp4', hasSound: true, kind: 'video', frames: 360 }]
p.clips = [clip(p.assets[0], 0)]
const op = { type: 'adjustment', a: 30, b: 150, preset: 'mono' }
test('adjustments work without media, preserve source matching and omit the layer from cut lists', () => {
  const q = plan(p, [op]).project
  const layer = q.clips[1]
  assert.equal(layer.lane, 'V2')
  assert.equal(layer.saturation, 0)
  assert.equal(matchSource(q, 55, layer.id).asset.id, 'a')
  assert.match(interchange(q, 'otio'), /A.mp4/)
  assert.doesNotMatch(interchange(q, 'edl'), /조정 레이어/)
  assert.equal(parseCommands(p, '', 10, '1초~5초 흑백 조정 레이어').project.clips[1].saturation, 0)
  const r = edit(q, { ...op, a: 150, b: 250 })
  assert.equal(r.clips[2].lane, 'V2')
  assert.equal(edit(r, op).clips[3].lane, 'V3')
  assert.throws(() => edit(r, { ...op, lane: 'V2' }))
  assert.throws(() => edit({ ...r, locks: { V2: true } }, { ...op, lane: 'V2', a: 0, b: 30 }))
  assert.throws(() => edit(r, { type: 'transition', id: layer.id, kind: 'wipe' }))
  for (const patch of [
    { lane: 'A1' },
    { asset: 'a' },
    { muted: true },
    { grade: { chroma: { color: '#ffffff', tolerance: 25, softness: 5 } } },
  ])
    assert.throws(() => validate({ ...q, clips: [{ ...layer, ...patch }] }))
})
