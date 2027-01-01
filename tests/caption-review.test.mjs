import test from 'node:test'
import assert from 'node:assert/strict'
import { audit, reviewPage } from '../src/caption-review.ts'
import { blank, clip, edit, validate } from '../src/model.ts'
import { viewRequest } from '../src/view-commands.ts'
import { transport } from '../src/commands.ts'
const rules = { profile: 'korean', minGap: 2 }
const cue = (text, start, len = 30) => ({ ...clip(undefined, start, 'T1'), text, len })
test('Korean weighting, frame boundaries and disabling a caption leave other languages alone', () => {
  let p = blank()
  p.clips = [
    cue('가나다라AB 12.', 0),
    cue('가나다라마바사아자차카타', 32),
    cue('가나다라마바사아자차카타파', 63),
    { ...cue('제외', 93), disabled: true },
    cue('둘\n셋\n넷', 125),
  ]
  p = edit(p, { type: 'captionTrack', lane: 'T1', action: 'duplicate', name: 'English' })
  const before = structuredClone(p)
  const r = audit(p, 'T1', rules)
  assert.equal(r.total, 4)
  assert.deepEqual(r.counts, { width: 0, empty: 0, speed: 1, lines: 1, gap: 1 })
  assert.deepEqual(
    r.problems.map((x) => x.gap),
    [1, 32],
  )
  assert.equal(audit(p, 'T2', { ...rules, profile: 'children' }).counts.speed, 2)
  assert.equal(audit(p, 'T1', { ...rules, maxWidth: 6 }).problems[0].longest, 7)
  assert.deepEqual(p, before)
})
test('only suggests a balanced split at a single existing space and never cuts a grapheme', () => {
  const p = blank()
  p.clips = [
    cue('가나다라 마바사아', 0),
    cue('가나다라마바사아', 40),
    cue('가나다라\n마바사아자', 80),
    cue('👩‍🎨é가', 120),
    cue('   ', 160),
  ]
  const r = audit(p, 'T1', { ...rules, maxWidth: 4 })
  assert.equal(r.problems[0].suggestion, '가나다라\n마바사아')
  assert.equal(r.problems[1].suggestion, undefined)
  assert.equal(r.problems[2].suggestion, undefined)
  assert.equal(r.counts.empty, 1)
  assert.equal(r.problems.length, 4)
  assert.throws(() => audit(p, 'T8', rules))
  const next = edit(p, { type: 'change', id: p.clips[0].id, patch: { text: r.problems[0].suggestion } })
  validate(next)
  assert.equal(audit(next, 'T1', { ...rules, maxWidth: 4 }).counts.width, 2)
})
test('long reviews return bounded pages in timeline order and reject invalid settings', () => {
  const p = blank()
  p.clips = Array.from({ length: 110 }, (_, i) => cue('간격 확인', i * 30))
  const first = reviewPage(p, 'T1', rules)
  assert.equal(first.flagged, 109)
  assert.equal(first.rows.length, 50)
  assert.equal(first.next, 50)
  const later = reviewPage(p, 'T1', rules, 100)
  assert.equal(later.next, undefined)
  assert.equal(later.rows[0].a, 3030)
  assert.deepEqual(transport.parse(viewRequest('T1 자막 가독성 검사')), {
    type: 'review_captions',
    lane: 'T1',
    show: true,
  })
  assert.throws(() => transport.parse({ type: 'review_captions', minGap: 31 }))
})
