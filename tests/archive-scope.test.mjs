import assert from 'node:assert/strict'
import test from 'node:test'
import { statSync } from 'node:fs'
import { blank, demo, clip, edit, validate } from '../src/model.ts'
import { archivePlan, timelineProject } from '../src/archive-scope.ts'

test('bundled sizes match the local archive inputs', () => {
  const p = demo([])
  const info = archivePlan(p, {})
  for (const a of p.assets) assert.equal(info.size(a), statSync('public' + a.url).size)
  assert.equal(
    info.bytes,
    p.assets.reduce((n, a) => n + statSync('public' + a.url).size, 0),
  )
})
test('keep disabled clips, replacements, unchanged audio and off-air angles across nested sequences', () => {
  const p = blank()
  p.assets = ['one', 'two', 'three', 'alt', 'idle'].map((id) => ({
    id,
    name: id,
    frames: 120,
    kind: 'video',
    hasSound: true,
  }))
  const c = clip(p.assets[0], 0)
  p.clips = [c]
  const rig = edit(p, {
    type: 'multicam',
    id: c.id,
    angles: p.assets.slice(0, 3).map((a) => ({ id: a.id, delta: 0 })),
    cuts: [{ frame: 0, camera: 2 }],
  })
  const nested = edit(rig, { type: 'nest', ids: [c.id], name: 'inside' })
  const twice = edit(nested, { type: 'nest', ids: [nested.clips[0].id], name: 'outside' })
  const open = edit(twice, { type: 'openSequence', id: twice.clips[0].id })
  const frozen = structuredClone(open)
  const scoped = timelineProject(open)
  assert.deepEqual(open, frozen)
  assert.equal(scoped.focus, undefined)
  assert.equal(scoped.sequences.length, 2)
  assert.deepEqual(
    validate(scoped).assets.map((a) => a.id),
    ['one', 'two', 'three'],
  )
  const outside = structuredClone(twice)
  const extra = { ...clip(p.assets[0], 130), visual: { id: 'alt', delta: 0 }, disabled: true }
  outside.clips.push(extra)
  const { timeline, omitted, saved } = archivePlan(outside, { idle: new Blob(['hello']) })
  assert.equal(saved, 5)
  assert.deepEqual(
    omitted.map((a) => a.id),
    ['idle'],
  )
  assert.ok(timeline.assets.some((a) => a.id === 'alt'))
  const detached = timelineProject({ ...twice, clips: [] })
  assert.equal(detached.sequences.length, 0)
  assert.equal(detached.assets.length, 0)
})
