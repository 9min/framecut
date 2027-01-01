import assert from 'node:assert/strict'
import test from 'node:test'
import { studio } from '../src/studio.ts'
import { edit, duration, validate } from '../src/model.ts'
import { rootProject } from '../src/sequences.ts'
import { cameraRun } from '../src/multicam.ts'
test('a practice project is a fresh editable sequence with four cuts and two language tracks', () => {
  const { project: p, selection } = studio([])
  validate(p)
  assert.notEqual(p.id, studio([]).project.id)
  assert.equal(duration(p), 900)
  assert.equal(p.clips.find((c) => c.adjustment).len, 174)
  assert.equal(p.tracks.names.T2, 'English')
  assert.equal(p.muted.T2, true)
  const child = edit(p, { type: 'openSequence', id: selection })
  const run = cameraRun(child, child.clips[0])
  assert.equal(run.end, 174)
  assert.equal(run.angles.length, 4)
  assert.deepEqual(
    run.cuts.map((x) => x.frame),
    [0, 45, 90, 135],
  )
  assert.deepEqual(
    run.cuts.map((x) => x.camera),
    [1, 2, 3, 4],
  )
  assert.equal(duration(rootProject(child)), 900)
})
