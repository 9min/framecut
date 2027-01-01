import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { serve } from '../scripts/agent.mjs'
const folder = '.loop/evidence/' + (process.env.RUN || 'agent-context')
mkdirSync(folder, { recursive: true })
const calls = []
const { srv, code } = await serve(
  async (provider, input) => {
    calls.push({ provider, input })
    return {
      message: '현재 컷을 115%로 확대합니다.',
      operations: [{ type: 'change', id: input.project.clips[0].id, patch: { scale: 115 } }],
    }
  },
  ['codex', 'claude'],
)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  const click = async (name) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('canvas[data-frame]')
  await page.evaluate(async () => {
    const { initial, save } = await import('/src/store.ts')
    const { clip, validate } = await import('/src/model.ts')
    const s = initial(),
      p = s.project
    p.clips = Array.from({ length: 9000 }, (_, i) => ({
      ...clip(p.assets[i === 4 ? 0 : 1], i * 30),
      id: 'cut' + i,
      len: 30,
    }))
    p.notes = [
      { id: 'a', frame: 0, text: '범위 밖의 메모', kind: 'edit', done: false },
      { id: 'b', frame: 126, text: '선택한 장면', kind: 'edit', done: false },
    ]
    p.markers = Array.from({ length: 135000 }, (_, i) => 2 * i)
    s.head = 126
    s.selection = 'cut4'
    s.revision = 1
    validate(p)
    await save(s, {})
  })
  await page.reload()
  await page.waitForSelector('canvas[data-frame="126"]')
  await click('편집 명령')
  await click('AI 연결')
  await page.getByLabel('AI 연결 코드').fill(code)
  await click('서버 연결')
  await click('Codex')
  await page.getByLabel('AI 편집 요청').fill('선택한 장면 확대해줘')
  const scope = page.getByLabel('AI 전송 범위')
  await scope.selectOption('all')
  await click('전송 정보 확인')
  await page.locator('.agent-ui [role=alert]').filter({ hasText: '12만' }).waitFor()
  assert.equal(calls.length, 0)
  await scope.selectOption('auto')
  await click('전송 정보 확인')
  const payload = async () => JSON.parse(await page.locator('.agent-ui pre').textContent())
  const limited = await payload()
  assert.equal(limited.project.notes, undefined)
  assert.equal(limited.project.partial.mode, 'selected')
  assert.equal(limited.project.partial.clips, 9000)
  assert.equal(limited.project.partial.markers, 135000)
  assert.equal(limited.project.assets.length, 1)
  assert.equal(limited.project.clips[0].id, 'cut4')
  assert.equal(limited.project.markers.length, 15)
  const inView = await page.locator('.agent-consent').evaluate((el) => {
    const box = el.getBoundingClientRect(),
      parent = el.closest('.assistant-body').getBoundingClientRect()
    return box.bottom <= parent.bottom + 1 && box.top >= parent.top - 1
  })
  assert.ok(inView)
  await page.screenshot({ path: folder + '/agent-context.png' })
  await click('지시 수정')
  await click('Claude')
  await page.getByLabel('AI 편집 요청').fill('지금 재생 위치의 영상 확대')
  await scope.selectOption('frame')
  await page.getByLabel(/검토 메모 2개 포함/).check()
  await click('전송 정보 확인')
  const confirmed = await payload()
  assert.equal(confirmed.project.notes.length, 1)
  assert.equal(confirmed.project.notes[0].text, '선택한 장면')
  assert.deepEqual(confirmed.project.markers, [126])
  assert.ok(!JSON.stringify(confirmed).includes('범위 밖의 메모'))
  assert.equal(calls.length, 0)
  await click('전송하고 제안 받기')
  await click('한 번에 적용')
  await page.locator('.saved[title="저장됨"]').waitFor()
  assert.deepEqual(calls, [{ provider: 'claude', input: confirmed }])
  const state = await page.evaluate(async () => {
    const { project: p } = await (await import('/src/store.ts')).restore()
    return [p.clips.length, p.markers.length, p.clips[4].scale, p.clips[5].scale, p.notes.length]
  })
  assert.deepEqual(state, [9000, 135000, 115, 100, 2])
  assert.deepEqual(errors, [])
  const proof = { state, request: JSON.stringify(confirmed).length, calls: calls.length }
  writeFileSync(folder + '/agent-context.json', JSON.stringify(proof, null, 2))
  console.log('PASS agent-context', proof)
} finally {
  await browser.close()
  srv.close()
}
