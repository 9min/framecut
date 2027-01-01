import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit } from '../src/model.ts'
import { importCuts, interchange } from '../src/interchange.ts'
const a = { kind: 'video', id: 'a', name: '첫 컷.mp4', frames: 240, hasSound: true },
  b = { ...a, id: 'b', name: 'B.mp4' }
const p = {
  ...blank(),
  assets: [a, b],
  markers: [80],
  clips: [
    { ...clip(a, 0), len: 30, offset: 11 },
    { ...clip(b, 45), offset: 60, len: 120 },
  ],
}
for (const format of ['otio', 'edl'])
  test(format + ' cut list preserves gaps, source offsets and identifiers', () => {
    const text = interchange(p, format)
    const q = importCuts(text, format, p)
    assert.notEqual(p.id, q.id)
    assert.deepEqual(
      q.clips.map((c) => [c.asset, c.offset, c.start, c.len]),
      [
        ['a', 11, 0, 30],
        ['b', 60, 45, 120],
      ],
    )
    if (format === 'otio') assert.deepEqual(q.markers, [80])
    assert.throws(() => importCuts(text, format, blank()), /미디어/)
    assert.throws(() => importCuts(text, format, { ...p, assets: [a, b, b] }), /여러 개/)
    assert.throws(() => interchange(edit(p, { type: 'speed', id: p.clips[0].id, from: 200 }), format), /속도/)
  })
test('OTIO never fetches remote URLs and rejects unsupported rate', () => {
  const x = JSON.parse(interchange(p, 'otio'))
  const a = x.tracks.children[0].children[0]
  a.media_references.DEFAULT_MEDIA.target_url = 'https://invalid.invalid/unknown.mp4'
  assert.throws(() => importCuts(JSON.stringify(x), 'otio', p), /미디어/)
  a.source_range.duration.rate = 24
  assert.throws(() => importCuts(JSON.stringify(x), 'otio', p), /30fps/)
})
