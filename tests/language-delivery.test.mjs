import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { studio } from '../src/studio.ts'
import { checkBundleSize, checkEditions, edition, editions, perVideoLimit } from '../src/language-delivery.ts'
import { languageZip } from '../src/zip-delivery.ts'
import { parseCaptions } from '../src/captions.ts'
import { clip } from '../src/model.ts'
import { transport } from '../src/commands.ts'
import { viewRequest, describeView } from '../src/view-commands.ts'

const span = { a: 60, b: 150 }
function example() {
  const { project: p } = studio([])
  const text = (lane, start, len, text, disabled = false) => ({
    ...clip(undefined, start, lane),
    len,
    text,
    disabled,
  })
  p.clips = [
    ...p.clips.filter((c) => !c.lane.startsWith('T')),
    text('T1', 30, 60, '시작'),
    text('T1', 120, 60, '끝'),
    text('T1', 90, 30, '비공개', true),
    text('T2', 0, 60, 'Before'),
    text('T2', 60, 90, 'Part & <1>'),
    text('T2', 150, 60, 'After'),
  ]
  p.tracks.names.T1 = '../한국어/..'
  return p
}
test('range includes hidden translations, crops both ends, skips disabled captions and keeps nested titles', () => {
  const p = example(),
    before = structuredClone(p)
  assert.deepEqual(editions(p, span), ['T2', 'T1'])
  assert.deepEqual(editions(p, { a: 90, b: 120 }), ['T2'])
  const en = edition(p, span, 'T2')
  assert.equal(en.project.muted.T1, true)
  assert.equal(en.project.muted.T2, false)
  assert.equal(en.project.sequences, p.sequences)
  assert.equal(en.name, 'T2_English')
  for (const sub of en.subtitles)
    assert.deepEqual(
      parseCaptions(sub.text).map((c) => [c.start, c.len, c.text]),
      [[0, 90, 'Part & <1>']],
    )
  const ko = edition(p, span, 'T1')
  assert.equal(ko.name, 'T1_한국어')
  for (const sub of ko.subtitles)
    assert.deepEqual(
      parseCaptions(sub.text).map((c) => [c.start, c.len, c.text]),
      [
        [0, 30, '시작'],
        [60, 30, '끝'],
      ],
    )
  const clean = edition(p, span, 'clean')
  assert.ok(clean.project.muted.T1 && clean.project.muted.T2)
  assert.equal(clean.subtitles.length, 0)
  assert.deepEqual(p, before)
})
test('Korean and agent requests expose only selected tracks and validate the export range', () => {
  const p = example(),
    request = transport.parse(viewRequest('구간 언어별 MP4 일괄 내보내기'))
  assert.equal(request.editions, 'all')
  assert.equal(request.useRange, true)
  assert.match(describeView(request, p, 0), /숨긴 트랙 포함/)
  assert.match(describeView({ ...request, editions: ['T2', 'clean'] }, p, 0), /T2, 현재 자막 제외/)
  assert.throws(() => transport.parse({ ...request, editions: ['../../bad'] }))
  assert.throws(() => checkEditions(p, span, ['T2', 'T2']))
  assert.throws(() => checkEditions(p, span, []))
  assert.throws(() => checkEditions(p, { a: 90, b: 120 }, ['T1']))
  assert.throws(() => checkBundleSize(perVideoLimit, 2, false))
  assert.throws(() => checkBundleSize(perVideoLimit + 1, 1, true))
  assert.throws(() => checkBundleSize(perVideoLimit, 8, true))
  checkBundleSize(perVideoLimit, 7, true)
})
test('ZIP writes one language at a time and aborts the unfinished destination on failure', async () => {
  const p = example()
  let opened = 0,
    committed = 0,
    aborted = 0,
    encoded = 0
  const parts = []
  const handle = {
    async createWritable() {
      opened++
      return {
        async write(data) {
          parts.push(data)
        },
        async close() {
          committed++
        },
        async abort() {
          aborted++
        },
      }
    },
  }
  await assert.rejects(
    languageZip(
      p,
      span,
      720,
      ['T5'],
      async () => {
        throw Error('unexpected')
      },
      handle,
    ),
    /이 구간/,
  )
  assert.equal(opened, 0)
  const encode = async (q, lane, i) => {
    if (i) assert.ok(parts.length > 0)
    assert.equal(q.muted[lane], false)
    encoded++
    return new Uint8Array([i, 42]).buffer
  }
  assert.deepEqual(await languageZip(p, span, 720, ['T2', 'T1'], encode, handle), { saved: true })
  assert.equal(encoded, 2)
  const files = unzipSync(new Uint8Array(await new Blob(parts).arrayBuffer()))
  assert.equal(Object.keys(files).length, 6)
  assert.deepEqual([...files['T1_한국어.mp4']], [1, 42])
  assert.equal(committed, 1)
  await assert.rejects(
    languageZip(
      p,
      span,
      720,
      ['T1', 'T2'],
      async (q, lane, i) => {
        if (i) throw Error('중단')
        return encode(q, lane, i)
      },
      handle,
    ),
    /중단/,
  )
  assert.deepEqual([opened, committed, aborted], [2, 1, 1])
})
