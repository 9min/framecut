import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip } from '../src/model.ts'
import { contextSummary, readPage } from '../src/mcp-pages.ts'
import { schemas } from '../src/commands.ts'
const view = { viewer: { sourceMarks: { video: { a: 3, b: 7 } } }, selectedIds: ['a', 'b'] }
const read = (p, section, extra = {}) =>
  readPage(p, schemas.editor_page.parse({ projectId: p.id, revision: 1, section, ...extra }), view)

test('context and subsequent pages contain all markers and keep preview boundaries half-open', () => {
  const p = blank()
  p.markers = Array.from({ length: 1316 }, (_, i) => 3 * i)
  const first = contextSummary(p)
  const all = [...first.markers]
  let offset = first.pages.markers.nextOffset
  while (offset !== undefined) {
    const page = read(p, 'markers', { offset })
    all.push(...page.items)
    offset = page.nextOffset
  }
  assert.deepEqual(all, p.markers)
  assert.deepEqual(read(p, 'markers', { range: { a: 3, b: 9 } }).items, [3, 6])
  assert.deepEqual(read(p, 'sourceMarks').items, [{ id: 'video', span: { a: 3, b: 7 } }])
  assert.throws(() => read(p, 'sourceMarks', { previewId: 'some' }))
  assert.throws(() => read(p, 'markers', { limit: 501 }))
  assert.throws(() => read(p, 'assets', { range: { a: 3, b: 9 } }))
})
test('page size respects both count and content, ordinary reads hide notes and exclude raw assets', () => {
  const p = blank()
  p.clips = [{ ...clip(undefined, 0), text: '본'.repeat(70000) }, clip(undefined, 100)]
  p.assets = [{ id: 'asset', poster: 'data:private', strip: 'private', url: 'private', peaks: [1] }]
  p.notes = [{ id: 'one', text: 'review', frame: 22 }]
  const c = contextSummary(p)
  assert.equal(c.notes, undefined)
  assert.ok(!JSON.stringify(c).includes('private'))
  assert.equal(c.pages.clips.nextOffset, 0)
  const page = read(p, 'clips')
  assert.equal(page.items.length, 1)
  assert.equal(page.nextOffset, 1)
  assert.equal(read(p, 'clips', { offset: page.nextOffset }).items[0].start, 100)
  assert.deepEqual(read(p, 'notes', { matchIds: ['one'] }).items, p.notes)
  assert.deepEqual(read(p, 'notes', { matchIds: ['missing'] }).items, [])
})
