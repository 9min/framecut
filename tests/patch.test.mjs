import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit, validate } from '../src/model.ts'
import { plan } from '../src/commands.ts'
import { parseCommands } from '../src/quick.ts'
import { audioPlan } from '../src/audio-plan.ts'
const v = { id: 'camera', kind: 'video', frames: 600, name: 'main', hasSound: true }
const b = { ...v, id: 'b', name: 'guest' }
const p = validate({
  ...blank(),
  assets: [v, b],
  clips: [clip(v, 0), clip(v, 0, 'A1'), { ...clip(undefined, 120), len: 60 }],
})
const insert = {
  type: 'place',
  mode: 'insert',
  asset: 'b',
  offset: 20,
  len: 60,
  frame: 90,
  lane: 'V1',
  audio: 'A1',
}
test('patch video and production audio together with one gap per target or sync follower', () => {
  let enabled = p
  for (const lane of ['V1', 'A1', 'T1'])
    enabled = edit(enabled, { type: 'sync', lane, mode: 'insert', on: true })
  const { project: q, changes } = plan(enabled, [insert])
  assert.match(changes[0], /V1 \+ A1/)
  assert.match(changes[0], /함께 이동 · T1$/)
  assert.equal(q.clips.find((c) => c.lane === 'T1').start, 180)
  for (const lane of ['V1', 'A1'])
    assert.deepEqual(
      q.clips
        .filter((c) => c.lane === lane)
        .sort((a, b) => a.start - b.start)
        .map((c) => [c.start, c.len, c.offset]),
      [
        [0, 90, 0],
        [90, 60, 20],
        [150, 510, 90],
      ],
    )
  const both = q.clips.filter((c) => c.asset === 'b')
  assert.equal(both.length, 2)
  assert.ok(both[0].group && both[0].group === both[1].group)
  assert.ok(both[0].muted && !both[1].muted)
  assert.equal(
    audioPlan(q, 0, 660)
      .block(90, 150)
      .filter((x) => x.clip.asset === 'b').length,
    1,
  )
  const overwrite = plan(enabled, [{ ...insert, mode: 'overwrite' }]).project
  assert.equal(overwrite.clips.find((c) => c.lane === 'T1').start, 120)
  assert.deepEqual(
    overwrite.clips.filter((c) => c.start === 150).map((c) => c.offset),
    [150, 150],
  )
  const q2 = plan(edit(p, { type: 'track', action: 'add', lane: 'A2' }), [
    { ...insert, audio: 'A2', mode: 'add', frame: 600 },
  ]).project
  assert.deepEqual(
    q2.clips.filter((c) => c.asset === 'b').map((c) => c.lane),
    ['V1', 'A2'],
  )
})
test('picture only preserves other audio. Invalid routes leave every target intact', () => {
  const single = plan(p, [{ ...insert, mode: 'overwrite', audio: 'off' }]).project
  assert.deepEqual(
    single.clips.filter((c) => c.lane === 'A1'),
    p.clips.filter((c) => c.lane === 'A1'),
  )
  assert.ok(single.clips.find((c) => c.asset === 'b').muted)
  assert.throws(() => plan({ ...p, locks: { A1: true } }, [insert]), /잠겨/)
  assert.throws(() => plan(p, [{ ...insert, lane: 'A1' }]), /영상 트랙/)
  assert.throws(() => plan(p, [{ ...insert, audio: 'A3' }]), /오디오 트랙/)
  assert.throws(() => plan({ ...p, assets: [v, { ...b, hasSound: false }] }, [insert]), /소리/)
  assert.throws(() => plan(p, [{ ...insert, mode: 'add' }]))
  assert.equal(p.clips.length, 3)
})

test('chat respects source range and rejects ambiguous names', () => {
  const target = 'guest 2초부터 4초까지 V1 + A1 삽입'
  const run = (text) => parseCommands(p, '', 105, text).project.clips.filter((c) => c.asset === 'b')
  assert.deepEqual(
    run(target).map((c) => [c.start, c.lane, c.offset, c.len]),
    [
      [105, 'V1', 60, 60],
      [105, 'A1', 60, 60],
    ],
  )
  assert.ok(run('guest 1초부터 3초까지 V1 영상만 덮어쓰기')[0].muted)
  assert.equal(run('guest 1초부터 3초까지 A1 삽입')[0].lane, 'A1')
  assert.throws(() => parseCommands({ ...p, assets: [v, b, { ...b, id: 'c' }] }, '', 105, target), /이름/)
  assert.throws(() => run('guest 1초부터 90초까지 V1 삽입'), /길이/)
})
