import test from 'node:test'
import assert from 'node:assert/strict'
import { demo, edit, validate } from '../src/model.ts'
import { analysisRequest } from '../src/analyze.ts'
import { channelGains, activeBus } from '../src/mixer.ts'
import { parseCommands } from '../src/quick.ts'
import { parseCube } from '../src/grade.ts'
import { summarize } from '../src/commands.ts'
import { serializeCaptions } from '../src/captions.ts'
test('silence and scene detection stay in preview and reject ambiguous exclusions', () => {
  assert.deepEqual(analysisRequest('선택한 인터뷰에서 0.7초 이상 무음은 앞뒤 0.1초씩 남기고 줄여.'), {
    type: 'silence',
    minimum: 0.7,
    padding: 0.1,
  })
  assert.equal(analysisRequest('장면 찾아서 마커 추가').mode, 'markers')
  assert.throws(() => analysisRequest('장면 감지하고 삭제하지 마'))
  assert.throws(() => analysisRequest('1초에서 3초 사이 무음 삭제'))
  assert.equal(analysisRequest('장면 감지\n클립 삭제'), undefined)
})
test('mixer and local commands apply stereo balance after both gains and respect mute and solo', () => {
  const p = demo([]),
    c = p.clips[0]
  const q = parseCommands(p, c.id, 0, 'V1 게인 -6dB\n마스터 게인 -2dB\nV1 밸런스 -100\nV1 솔로 켜기').project
  assert.deepEqual(channelGains(q, c), [10 ** ((c.gain - 8) / 20), 0])
  assert.ok(!activeBus(q, p.clips[6]))
  assert.ok(!activeBus(parseCommands(q, c.id, 0, '마스터 음소거 켜기').project, c))
  assert.throws(() => edit(q, { type: 'mixer', bus: 'master', patch: { solo: true } }))
  assert.throws(() =>
    edit({ ...p, locks: { V1: true } }, { type: 'mixer', bus: 'V1', patch: { balance: 20 } }),
  )
})
test('LUT validation, clip application, deduplication, invalid crop and no raw LUT in MCP context', () => {
  const p = demo([]),
    id = p.clips[0].id
  const look = parseCube('A.cube', 'TITLE "a"\nDOMAIN_MIN 0 0 0\nLUT_3D_SIZE 2\n' + '0.4 0.4 0.5\n'.repeat(8))
  assert.throws(() => parseCube('B.cube', 'LUT_3D_SIZE 80'))
  const q = edit(edit(p, { type: 'importLook', id, look }), { type: 'importLook', id, look })
  assert.equal(q.looks.length, 1)
  const r = parseCommands(q, id, 0, 'LUT A.cube 75%\n타원 마스크\n크로마 키 켜기').project
  assert.equal(r.clips[0].grade.amount, 75)
  assert.equal(summarize(q).looks[0].rgb, undefined)
  assert.throws(() => validate({ ...q, looks: [{ ...look, rgb: '' }] }))
  assert.throws(() =>
    edit(q, { type: 'grade', id, patch: { crop: { left: 70, right: 30, top: 0, bottom: 0 } } }),
  )
})
test('captions share style without changing text, disabled titles are omitted', () => {
  const p = demo([]),
    c = p.clips[7]
  const q = parseCommands(p, c.id, 0, '모든 자막 스타일 인터뷰').project
  assert.equal(q.clips[8].style.opacity, 80)
  assert.equal(q.clips[8].text, p.clips[8].text)
  assert.ok(
    !serializeCaptions(edit(q, { type: 'enabled', ids: [c.id], on: false }).clips, 'srt').includes(c.text),
  )
})
