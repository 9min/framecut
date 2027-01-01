import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { serve } from '../scripts/agent.mjs'
const folder = '.loop/evidence/' + (process.env.RUN || '011')
mkdirSync(folder, { recursive: true })
const calls = []
const { srv, code } = await serve(
  async (provider, input) => {
    calls.push({ provider, input })
    if (input.prompt === '그 마커가 어디였지?') return { message: '3초에 마커가 있습니다.', operations: [] }
    if (input.prompt === '조금 더 뒤에')
      return { message: '4초로 제안합니다.', operations: [{ type: 'marker', frame: 120 }] }
    if (input.prompt === 'bad')
      return { message: 'invalid', operations: [{ type: 'execute', command: 'invalid' }] }
    return {
      message: '마커를 추가합니다.',
      operations: [{ type: 'marker', frame: provider === 'codex' ? 90 : 180 }],
    }
  },
  ['codex', 'claude'],
)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  await page.route('**/demo/15708456.mp4*', async (route) => {
    await new Promise((r) => setTimeout(r, 350))
    await route.continue()
  })
  await page.goto('http://127.0.0.1:5180')
  await btn('편집 명령').click()
  await btn('AI 연결').click()
  await page.getByLabel('AI 연결 코드').fill(code)
  await btn('서버 연결').click()
  await btn('Codex').waitFor()
  const box = page.getByLabel('AI 편집 요청')
  for (const [i, provider] of ['Codex', 'Claude'].entries()) {
    await btn(provider).click()
    await box.fill(i === 0 ? '3초에 마커 추가' : '6초에 마커 추가')
    await btn('전송 정보 확인').click()
    const sent = await page.locator('.agent-ui pre').textContent()
    assert.ok(
      !sent.includes('poster') && !sent.includes('url') && !sent.includes('peaks') && !sent.includes('data:'),
    )
    assert.equal(calls.length, i)
    assert.equal(JSON.parse(sent).history, undefined)
    if (!i) {
      await page.waitForSelector('canvas[data-frame]', { timeout: 2500 })
      await page.screenshot({ path: folder + '/consent.png' })
    }
    await btn('전송하고 제안 받기').click()
    await btn('한 번에 적용').waitFor()
    assert.deepEqual(calls[i], { provider: provider.toLowerCase(), input: JSON.parse(sent) })
    assert.equal(await page.locator('.marker').count(), i)
    await btn('한 번에 적용').click()
    await page.locator('.marker').nth(i).waitFor()
  }
  await box.fill('bad')
  await btn('전송 정보 확인').click()
  await btn('전송하고 제안 받기').click()
  await page.locator('.agent-ui [role=alert]').waitFor()
  assert.equal(await page.locator('.marker').count(), 2)
  await btn('지시 수정').click()
  await btn('명령 실행 취소').click()
  assert.equal(await page.locator('.marker').count(), 1)
  await btn('Codex').click()
  assert.equal(await box.inputValue(), '')
  const history = page.getByRole('log', { name: 'Codex 최근 대화' })
  await history.getByText('3초에 마커 추가').waitFor()
  assert.ok(!(await history.textContent()).includes('6초에'))
  const request = async (text) => {
    await box.fill(text)
    await btn('전송 정보 확인').click()
    const body = JSON.parse(await page.locator('.agent-ui pre').textContent())
    await btn('전송하고 제안 받기').click()
    return body
  }
  const context = await request('그 마커가 어디였지?')
  assert.equal(context.history.length, 1)
  assert.equal(context.history[0].disposition, 'applied')
  await history.getByText('3초에 마커가 있습니다.').waitFor()
  assert.deepEqual(calls.at(-1).input, context)
  const follow = await request('조금 더 뒤에')
  assert.equal(follow.history[1].disposition, 'answer')
  await btn('취소').click()
  assert.equal(await page.locator('.marker').count(), 1)
  await history.getByText('적용 취소', { exact: false }).waitFor()
  const composer = await box.boundingBox()
  const body = await page.locator('.assistant-body').boundingBox()
  assert.ok(
    composer.y >= body.y && composer.y + composer.height <= body.y + body.height,
    'follow-up input must stay visible',
  )
  await page.screenshot({ path: folder + '/chat.png' })
  await box.fill('단독 요청')
  await btn('전송 정보 확인').click()
  assert.equal(
    JSON.parse(await page.locator('.agent-ui pre').textContent()).history[2].disposition,
    'declined',
  )
  await btn('지시 수정').click()
  await page.getByLabel('이전 대화 3건 포함').uncheck()
  await btn('전송 정보 확인').click()
  assert.equal(JSON.parse(await page.locator('.agent-ui pre').textContent()).history, undefined)
  await btn('지시 수정').click()
  await btn('기록 지우기').click()
  assert.equal(await history.count(), 0)
  assert.equal(calls.length, 5)
  assert.deepEqual(errors, [])
  writeFileSync(
    folder + '/agent.json',
    JSON.stringify(
      {
        testMode: 'fake model, actual loopback HTTP',
        providers: calls.map((x) => x.provider),
        rejectedInvalid: 1,
        approved: 2,
        undo: 1,
        rawMediaSent: false,
        providerIsolation: true,
        optionalHistory: true,
        answered: 1,
        declined: 1,
        clearHistory: true,
      },
      null,
      2,
    ),
  )
  console.log('PASS · mock Codex/Claude, real local HTTP, consent, applied, undo, invalid response rejected')
} finally {
  await browser.close()
  srv.closeAllConnections()
  srv.close()
}
