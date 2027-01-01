import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { catalog } from '../src/sequence-catalog.ts'
import { rootProject } from '../src/sequences.ts'
import { parseCommands } from '../src/quick.ts'
import { viewRequest } from '../src/view-commands.ts'

const p = blank()
p.assets = [{ id: 'a', name: 'first', kind: 'video', frames: 360, hasSound: true }]
p.clips = [clip(p.assets[0], 0)]
const nest = (q, name) => edit(q, { type: 'nest', name, ids: q.clips.map((c) => c.id) })
const child = nest(p, '컷')
const entry = child.clips[0]
const sub = entry.sequence
const repeated = edit(child, { type: 'placeSequence', sequence: sub, frame: 360, lane: 'V1' })
const q = nest(repeated, '두 장면')
const outer = q.clips[0]
const manage = { type: 'manageSequence', sequence: sub }
const rename = { ...manage, action: 'rename', name: '대화' }
const clone = { ...manage, sequence: outer.sequence, action: 'duplicate', name: '쇼츠' }
test('rename a nested source in a focused timeline and retain hand-labeled references', () => {
  const inside = edit(q, { type: 'openSequence', id: outer.id })
  const state = { ...inside, clips: inside.clips.map((c, i) => (i ? { ...c, text: '수동 이름' } : c)) }
  const updated = edit(state, rename)
  assert.deepEqual(
    updated.clips.map((c) => c.text),
    ['대화', '수동 이름'],
  )
  const root = edit(updated, { type: 'closeSequence' })
  assert.deepEqual(
    root.sequences.find((s) => s.id === outer.sequence).clips.map((c) => c.text),
    ['대화', '수동 이름'],
  )
  assert.equal(catalog(root).rows.get(sub).count, 2)
  const focused = edit(inside, { type: 'openSequence', id: entry.id })
  const named = edit(focused, { ...rename, sequence: outer.sequence })
  assert.equal(rootProject(named).clips[0].text, '대화')
  assert.equal(rootProject(focused).clips[0].text, '두 장면')
  assert.deepEqual(viewRequest('시퀀스 관리 열기'), { type: 'open_panel', name: 'sequenceCatalog' })
  assert.equal(
    parseCommands(q, outer.id, 0, '시퀀스 컷 이름 변경 대화').project.sequences.find((s) => s.id === sub)
      .name,
    '대화',
  )
})
test('copy each child once including unsaved changes, with no new timeline instance', () => {
  const inside = edit(q, { type: 'openSequence', id: outer.id })
  const focused = edit(inside, { type: 'openSequence', id: entry.id })
  const changed = edit(focused, { type: 'change', id: focused.clips[0].id, patch: { len: 100 } })
  const next = edit(changed, clone)
  const copies = next.sequences.slice(2)
  assert.equal(copies.length, 2)
  assert.equal(copies[0].name, '쇼츠')
  assert.ok(copies[0].clips.every((c) => c.sequence === copies[1].id))
  assert.ok(copies[0].clips.every((c) => !inside.clips.some((x) => x.id === c.id)))
  assert.equal(copies[1].clips[0].len, 100)
  assert.equal(rootProject(next).clips.length, 1)
  assert.equal(parseCommands(q, outer.id, 0, '시퀀스 두 장면 복제 쇼츠').project.sequences.length, 4)
  const remove = { ...manage, action: 'deleteUnused' }
  assert.throws(() => edit(next, { ...remove, sequence: copies[1].id }), /사용|놓였/)
  const cleaned = validate(edit(next, { ...remove, sequence: copies[0].id }))
  assert.equal(catalog(cleaned).rows.get(copies[1].id).count, 0)
  assert.equal(cleaned.assets, p.assets)
  assert.deepEqual(cleaned.clips, changed.clips)
})
test('reject duplicate names, referenced removals and renaming through a locked track', () => {
  assert.throws(() => edit(q, { ...rename, name: '두 장면' }), /사용 중/)
  assert.throws(() => edit(q, { ...rename, name: '  ' }), /이름/)
  assert.throws(() => edit(q, { ...rename, name: 'A\nB' }), /한 줄/)
  assert.throws(() => edit(q, { ...manage, action: 'deleteUnused' }), /놓였/)
  const locked = edit(edit(q, { type: 'openSequence', id: outer.id }), { type: 'lock', lane: 'V1' })
  assert.throws(() => edit(locked, rename), /잠금/)
  assert.ok(edit(locked, clone))
})
