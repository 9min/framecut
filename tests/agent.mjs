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
    if (input.prompt === '재생 위치 옮겨줘')
      return { message: '2초로 이동을 제안합니다.', operations: [], control: { type: 'seek', frame: 60 } }
    if (input.prompt === '화면 작게')
      return { message: '540p', operations: [], control: { type: 'quality', size: 540 } }
    if (input.prompt === '섞인 응답')
      return { message: 'invalid', operations: [{ type: 'marker', frame: 30 }], control: { type: 'play' } }
    if (input.prompt === '파일 모으기')
      return {
        message: '원본 후보를 선택하세요.',
        operations: [],
        control: { type: 'prepare_import', destination: 'media' },
      }
    if (input.prompt === '의견 추가')
      return {
        message: '검토 메모를 추가합니다.',
        operations: [{ type: 'addNote', frame: 60, text: '테이크 전환부 재검토', kind: 'edit' }],
      }
    if (input.prompt === '검토 완료')
      return {
        message: '해결합니다.',
        operations: [
          { type: 'replyNote', id: input.project.notes[0].id, text: '전환을 세 프레임 조정했습니다.' },
          { type: 'editNote', id: input.project.notes[0].id, done: true },
        ],
      }
    if (input.prompt === '답글 확인') return { message: '답글을 확인했습니다.', operations: [] }
    if (input.prompt === '다음 요청') return { message: '전송 범위를 확인했습니다.', operations: [] }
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
  let picks = 0
  page.on('filechooser', () => picks++)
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
  await request('재생 위치 옮겨줘')
  await btn('화면 조작 실행').waitFor()
  assert.notEqual(await page.locator('.stage canvas').getAttribute('data-frame'), '60')
  await btn('취소').click()
  await request('재생 위치 옮겨줘')
  await btn('화면 조작 실행').click()
  await page.locator('.stage canvas[data-frame="60"]').waitFor()
  await request('섞인 응답')
  await page.locator('.agent-ui [role=alert]').waitFor()
  await btn('지시 수정').click()
  assert.equal(await page.locator('.marker').count(), 1)
  await btn('Claude').click()
  await request('화면 작게')
  await btn('화면 조작 실행').click()
  assert.equal(await page.getByLabel('미리보기 해상도').inputValue(), '540')
  const received = await request('파일 모으기')
  assert.equal(received.project.head, 60)
  await btn('파일 선택').waitFor()
  await page.screenshot({ path: folder + '/import-approval.png' })
  const count = await page.locator('.clip').count()
  assert.equal(picks, 0)
  const next = page.waitForEvent('filechooser')
  await btn('파일 선택').click()
  await (await next).setFiles('.loop/media/B.mp4')
  await btn('B.mp4 미리보기').waitFor()
  assert.equal(picks, 1)
  assert.equal(await page.locator('.clip').count(), count)
  assert.equal(calls.length, 10)
  await request('의견 추가')
  await btn('한 번에 적용').click()
  await page.locator('.review-pin').waitFor()
  const noteSwitch = page.getByLabel('검토 메모 1개 포함')
  assert.equal(await noteSwitch.isChecked(), false)
  await noteSwitch.check()
  const screen = await request('검토 완료')
  await btn('한 번에 적용').waitFor()
  assert.equal(screen.project.notes[0].text, '테이크 전환부 재검토')
  assert.deepEqual(calls.at(-1).input, screen)
  await btn('한 번에 적용').click()
  await page.locator('.review-pin').waitFor({ state: 'detached' })
  assert.equal(await noteSwitch.isChecked(), false)
  const ordinary = await request('다음 요청')
  await page.getByText('전송 범위를 확인했습니다.', { exact: true }).waitFor()
  assert.equal(ordinary.project.notes, undefined)
  assert.ok(!JSON.stringify(calls.at(-1).input).includes('테이크 전환부 재검토'))
  assert.equal(calls.length, 13)
  assert.ok(!JSON.stringify(calls.at(-1).input).includes('전환을 세 프레임 조정했습니다.'))
  await page.getByLabel('검토 메모 1개 포함 (답글 포함)').check()
  const thread = await request('답글 확인')
  await page.getByText('답글을 확인했습니다.', { exact: true }).waitFor()
  assert.equal(thread.project.notes[0].replies[0].text, '전환을 세 프레임 조정했습니다.')
  assert.deepEqual(calls.at(-1).input, thread)
  assert.equal(await noteSwitch.isChecked(), false)
  assert.equal(calls.length, 14)
  assert.deepEqual(errors, [])
  writeFileSync(
    folder + '/agent.json',
    JSON.stringify(
      {
        testMode: 'fake model, actual loopback HTTP',
        providers: calls.map((x) => x.provider),
        rejectedInvalid: 2,
        approvedControls: 3,
        declinedControls: 1,
        approved: 4,
        optionalNotes: true,
        optionalReplies: true,
        undo: 1,
        rawMediaSent: false,
        providerIsolation: true,
        optionalHistory: true,
        answered: 3,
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
