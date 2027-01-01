import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, samePlayback, validate } from '../src/model.ts'
import { parseCommands } from '../src/quick.ts'
import { plan, summarize } from '../src/commands.ts'
import { checkNotes, rippleNotes } from '../src/notes.ts'
import { noteSheet } from '../src/note-sheet.ts'
test('thread editing stays with the frame note across a ripple, approval and restore', () => {
  const p = blank()
  p.clips = [clip(undefined, 0)]
  const q = edit(p, { type: 'addNote', frame: 15, text: '간격 조절' })
  const id = q.notes[0].id
  const r = parseCommands(q, '', 30, '1번 메모 답글 다음 장면을 앞당겼습니다').project
  assert.equal(samePlayback(q, r), true)
  assert.equal(q.notes[0].replies, undefined)
  const replyId = r.notes[0].replies[0].id
  assert.equal(summarize(r).notes, undefined)
  assert.equal(summarize(r, true).notes[0].replies[0].text, '다음 장면을 앞당겼습니다')
  const revised = plan(r, [
    { type: 'editReply', id, replyId, text: '=1+2, "확인"\n완료' },
    { type: 'editNote', id, done: true },
  ]).project
  const notes = rippleNotes(revised.notes, 0, 18)
  const restored = validate(JSON.parse(JSON.stringify({ ...revised, notes })))
  const note = restored.notes[0]
  assert.equal(note.frame, 0)
  assert.ok(note.done && note.displaced)
  assert.equal(note.replies[0].id, replyId)
  const csv = noteSheet(notes, 90)
  assert.ok(csv.includes('"답글"') && csv.includes('1. =1+2, ""확인""\n완료'))
  assert.throws(() => plan(r, [{ type: 'editReply', id, replyId: 'missing', text: 'x' }]), /답글/)
  const clean = edit(restored, { type: 'removeReply', id, replyId })
  assert.equal(clean.notes[0].replies, undefined)
  assert.equal(clean.notes[0].text, '간격 조절')
  for (const replies of [
    null,
    [null],
    [{ id, text: 'same ID' }],
    [{ id: 'x', text: ' ' }],
    [{ id: 'x', text: 'a'.repeat(501) }],
    Array.from({ length: 101 }, (_, n) => ({ id: String(n), text: 'x' })),
  ])
    assert.throws(() => checkNotes([{ ...note, replies }]), /답글/)
})
