import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, edit, samePlayback, validate } from '../src/model.ts'
import { noteSheet } from '../src/note-sheet.ts'
import { noteIndex } from '../src/notes.ts'
import { summarize, schemas, plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { rootProject } from '../src/sequences.ts'
const demo = () => {
  const a = { id: 'a', name: '테이크', kind: 'video', frames: 300, width: 1280, height: 720, hasSound: true }
  return { ...blank(), assets: [a], clips: [clip(a, 0)], markers: [42, 72] }
}
const add = (p, frame, text = '컷 바꾸기') => edit(p, { type: 'addNote', frame, text })
test('sequence and track ripple treat comments independently of ordinary markers', () => {
  const p = add(add(add(demo(), 72), 42), 24)
  const remove = { type: 'ripple', a: 30, b: 60 }
  const t = edit(p, { ...remove, lanes: ['V1'] })
  assert.deepEqual(t.notes, p.notes)
  const q = edit(p, remove)
  assert.deepEqual(q.markers, [42])
  assert.deepEqual(
    q.notes.map((n) => n.frame),
    [24, 30, 42],
  )
  assert.deepEqual(
    q.notes.map((n) => !!n.displaced),
    [false, true, false],
  )
  assert.equal(noteIndex(q.notes, 29), 1)
  assert.equal(noteIndex(q.notes, 43), 3)
  const r = edit(q, { type: 'editNote', id: q.notes[1].id, frame: 0, done: true })
  assert.equal(r.notes[0].displaced, undefined)
  assert.ok(samePlayback(q, r))
  assert.equal(r.clips, q.clips)
  assert.equal(edit(p, { type: 'marker', frame: 42 }).notes, p.notes)
  assert.equal(edit(p, { type: 'clear' }).notes, undefined)
})
test('review notes survive saves, nested edit and exit without leaking across timelines', () => {
  const p = add(demo(), 13, '메인')
  const n = edit(p, { type: 'nest', name: '새 시퀀스', ids: [p.clips[0].id] })
  const open = edit(n, { type: 'openSequence', id: n.clips[0].id })
  assert.equal(open.notes, undefined)
  const inside = add(open, 11, '내부')
  const restored = validate(JSON.parse(JSON.stringify(rootProject(inside))))
  assert.equal(restored.notes[0].text, '메인')
  assert.equal(restored.sequences[0].notes[0].text, '내부')
  const bad = structuredClone(restored)
  bad.sequences[0].notes[0].text = ''
  assert.throws(() => validate(bad), /검토 메모/)
  const cut = edit(inside, { type: 'change', id: inside.clips[0].id, patch: { len: 5 } })
  assert.equal(cut.notes[0].frame, 11)
  assert.deepEqual(edit(cut, { type: 'closeSequence' }).notes, p.notes)
})
test('chat, MCP and optional inclusion of note text use the same schema', () => {
  const q = parseCommands(demo(), '', 8, '2초에 음향 메모 잡음 확인\n자막 메모 오타\n1번 메모 해결').project
  assert.deepEqual(
    q.notes.map((n) => [n.frame, n.kind, n.done]),
    [
      [8, 'caption', true],
      [60, 'sound', false],
    ],
  )
  assert.equal(summarize(q).notes, undefined)
  assert.deepEqual(summarize(q, true).notes, q.notes)
  assert.equal(schemas.editor_context.parse({ includeNotes: true }).includeNotes, true)
  const updated = plan(q, [{ type: 'editNote', id: q.notes[1].id, text: '교체', kind: 'edit' }])
  assert.match(updated.changes[0], /잡음 확인.*\n.*\n.*교체/)
  assert.deepEqual(parseCommands(updated.project, '', 0, '2번 메모 삭제\n1번 메모 다시 열기').project.notes, [
    { ...q.notes[0], done: false },
  ])
  for (const f of [300, -1, 1.4]) assert.throws(() => add(q, f))
  assert.throws(() => add(q, 10, '   '))
  assert.throws(() => add(q, 10, 'x'.repeat(501)))
  assert.throws(() => edit(q, { type: 'removeNote', id: 'bad' }))
  assert.throws(() => validate({ ...q, notes: [q.notes[0], q.notes[0]] }))
})
test('CSV protects formulas, quotes and multiline comments with a UTF-8 BOM', () => {
  const comments = add(add(demo(), 0, '=hello(1,2)'), 36, '다시 "보기"\n동작')
  const text = noteSheet(comments.notes, 300)
  assert.ok(text.startsWith('\uFEFF'))
  assert.match(text, /"'=hello\(1,2\)"/)
  assert.ok(text.includes('"다시 ""보기""\n동작"'))
  assert.ok(text.includes('00:00:01:06'))
})
