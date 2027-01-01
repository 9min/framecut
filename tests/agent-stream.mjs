import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { serve } from '../scripts/agent.mjs'

const folder = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(folder, { recursive: true })
const calls = []
const stopped = Promise.withResolvers()
let finish,
  aborted = false
const { srv, code } = await serve(
  async (provider, input, signal, notify) => {
    calls.push(provider)
    const prompt = input.prompt
    if (prompt === '기존 형식') return { message: '기존 형식 응답', operations: [] }
    notify()
    notify('{"message":"음악이 바뀌는 지점에')
    await new Promise((resolve, reject) => {
      finish = resolve
      signal.addEventListener(
        'abort',
        () => {
          aborted = true
          stopped.resolve()
          reject(Error('canceled'))
        },
        { once: true },
      )
    })
    if (prompt === '잘못된 제안') return { message: '허용 불가', operations: [{ type: 'invalid' }] }
    return { message: '음악이 바뀌는 지점에 마커를 추가합니다.', operations: [{ type: 'marker', frame: 90 }] }
  },
  ['codex', 'claude'],
)
const b = await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  await page.goto('http://127.0.0.1:5180')
  await page.waitForSelector('.stage canvas[data-frame]')
  await click('편집 명령')
  await click('AI 연결')
  await page.getByLabel('AI 연결 코드').fill(code)
  await click('서버 연결')
  await btn('Codex').waitFor()
  const markers = page.locator('.marker')
  const count = await markers.count()
  const draft = page.locator('.draft-response')
  const send = async (prompt) => {
    await page.getByLabel('AI 편집 요청').fill(prompt)
    await click('전송 정보 확인')
    const body = JSON.parse(await page.locator('.agent-ui pre').textContent())
    const previous = calls.length
    await click('전송하고 제안 받기')
    await draft.waitFor()
    assert.equal(calls.length, previous + 1)
    const visible = await btn('요청 중지').evaluate((el) => {
      const box = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
    })
    assert.equal(visible, true)
    assert.equal(await draft.innerText(), '음악이 바뀌는 지점에')
    assert.equal(await markers.count(), count)
    assert.equal(await btn('한 번에 적용').count(), 0)
    return body
  }
  const input = await send('대답 취소')
  await page.screenshot({ path: folder + '/agent-stream.png' })
  await click('요청 중지')
  await page.locator('.agent-ui [role=alert]').filter({ hasText: '중지' }).waitFor()
  await draft.waitFor({ state: 'detached' })
  await click('지시 수정')
  await Promise.race([
    stopped.promise,
    new Promise((_, reject) => setTimeout(() => reject(Error('abort did not reach provider')), 3000).unref()),
  ])
  assert.equal(aborted, true)
  await click('Claude')
  await send('잘못된 제안')
  finish()
  await page.locator('.agent-ui [role=alert]').waitFor()
  assert.equal(await markers.count(), count)
  assert.equal(await btn('한 번에 적용').count(), 0)
  await click('지시 수정')
  await send('현재 위치에서 작업')
  await click('다음 프레임')
  finish()
  await page.locator('.agent-ui [role=alert]').filter({ hasText: '프로젝트가 바뀌었습니다' }).waitFor()
  assert.equal(await markers.count(), count)
  assert.equal(await btn('한 번에 적용').count(), 0)
  const last = await send('음악에 마커 추가')
  assert.equal(last.history, undefined)
  finish()
  await btn('한 번에 적용').waitFor()
  assert.equal(await markers.count(), count)
  await click('한 번에 적용')
  await page.waitForFunction((n) => document.querySelectorAll('.marker').length === n + 1, count)
  await click('명령 실행 취소')
  await page.waitForFunction((n) => document.querySelectorAll('.marker').length === n, count)
  const [port, secret] = code.split('.')
  const old = await fetch('http://127.0.0.1:' + port + '/codex', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:5180',
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...input, prompt: '기존 형식' }),
  })
  assert.equal(old.status, 200)
  assert.deepEqual(await old.json(), { message: '기존 형식 응답', operations: [] })
  assert.deepEqual(errors, [])
  const data = {
    mock: true,
    calls,
    aborted,
    invalidBlocked: true,
    staleBlocked: true,
    approved: 1,
    undo: 1,
    legacy: true,
  }
  writeFileSync(folder + '/agent-stream.json', JSON.stringify(data, null, 2))
  console.log('PASS agent stream', data)
} finally {
  await b.close()
  srv.closeAllConnections()
  srv.close()
}
