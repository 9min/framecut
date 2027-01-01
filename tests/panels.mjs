import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local')
mkdirSync(dir, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 5195, strictPort: true } })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const lazy = { source: 0, mixer: 0, nest: 0, captions: 0, montage: 0, textFiles: 0 }
  let offlineMontage = true
  await page.route(/\/assets\/montage-ui-[^/]+\.js(\?.*)?$/, (r) => {
    lazy.montage++
    return offlineMontage ? r.abort('internetdisconnected') : r.continue()
  })
  await page.route(/\/assets\/captions-[^/]+\.js(\?.*)?$/, (r) =>
    ++lazy.textFiles === 1 ? r.abort('internetdisconnected') : r.continue(),
  )
  let failText = true
  await page.route(/\/assets\/caption-bin-[^/]+\.js(\?.*)?$/, async (route) => {
    lazy.captions++
    if (failText) return route.abort('internetdisconnected')
    await route.continue()
  })
  const offline = new Set(['source', 'mixer', 'nest'])
  await page.route(/\/assets\/(?:source|mixer-ui|sequence-dialogs)-[^/]+\.js(\?.*)?$/, async (route) => {
    const mode = route.request().url().includes('/mixer-ui-')
      ? 'mixer'
      : route.request().url().includes('/sequence-dialogs-')
        ? 'nest'
        : 'source'
    lazy[mode]++
    if (offline.has(mode)) return route.abort('internetdisconnected')
    return route.continue()
  })
  let count = 0
  await page.route(/\/assets\/tracks-ui-[^/]+\.js(\?.*)?$/, async (route) => {
    if (++count === 1) return route.abort('internetdisconnected')
    await route.continue()
  })
  let release
  const barrier = new Promise((r) => (release = r))
  let assistant = 0
  await page.route(/\/assets\/assistant-[^/]+\.js(\?.*)?$/, async (route) => {
    assistant++
    await barrier
    await route.continue()
  })
  let blockPreset = true
  let preset = 0,
    seenPreview = 0
  await page.route(/\/assets\/preset-ui-[^/]+\.js(\?.*)?$/, async (route) => {
    preset++
    if (blockPreset) return route.abort('internetdisconnected')
    await route.continue()
  })
  await page.route(/\/assets\/analysis.worker-[^/]+\.js(\?.*)?$/, async (route) => {
    if (++seenPreview === 1) return route.abort('internetdisconnected')
    await route.continue()
  })
  let health = 0
  await page.route(/\/assets\/playback-detail-[^/]+\.js(\?.*)?$/, async (route) => {
    if (++health === 1) return route.abort('internetdisconnected')
    await route.continue()
  })
  await page.goto('http://127.0.0.1:5195')
  await page.locator('.stage canvas[data-frame]').waitFor()
  assert.equal(assistant + count + lazy.source + lazy.mixer + lazy.nest, 0)
  assert.equal(health, 0)
  await click('재생 상태')
  await click('통계 다시 시도')
  await click('재생 상태 닫기')
  await click('재생 상태')
  await click('재생 상태 닫기')
  assert.equal(health, 2)
  assert.equal(preset + seenPreview, 0)
  await click('색상 프리셋')
  await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
  const presetAttempts = preset
  assert.ok(presetAttempts >= 1)
  blockPreset = false
  await click('다시 시도')
  await click('미리보기 다시 시도')
  await page.locator('.preset-image canvas').waitFor()
  await click('닫기')
  assert.equal(preset, presetAttempts + 1)
  assert.equal(seenPreview, 2)
  const labels = () => page.locator('.V1 .clip').count()
  const before = await labels()
  await page.keyboard.press('s')
  await page.waitForFunction((n) => document.querySelectorAll('.V1 .clip').length === n + 1, before)
  await page.locator('.saved[title="저장됨"]').waitFor()
  await click('트랙 관리')
  await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
  await page.screenshot({ path: dir + '/panels-offline.png' })
  assert.equal(await labels(), before + 1)
  await click('다시 시도')
  await page.locator('.track-panel').waitFor()
  await click('오디오 트랙 추가')
  await click('닫기')
  await page.locator('.lane.A2').waitFor()
  await click('트랙 관리')
  await page.locator('.track-panel').waitFor()
  await click('닫기')
  assert.equal(count, 2)
  await page.keyboard.press('Control+k')
  await page.getByText('도구를 여는 중', { exact: true }).waitFor()
  await click('닫기')
  const loaded = page.waitForResponse(/\/assets\/assistant-.*\.js/)
  release()
  await loaded
  await click('실행 취소')
  await page.locator('.lane.A2').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.assistant').count(), 0)
  assert.equal(await labels(), before + 1)
  await page.keyboard.press('Control+k')
  await page.locator('.assistant-body').waitFor()
  await click('명령 닫기')
  assert.equal(assistant, 1)
  for (const tool of ['source', 'mixer', 'nest']) {
    const open = () =>
      tool === 'nest'
        ? page.keyboard.press('Shift+n')
        : tool === 'mixer'
          ? click('오디오 트랙 믹서')
          : page.locator('.asset-name').first().click()
    assert.equal(lazy[tool], 0)
    await open()
    await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
    const failed = lazy[tool]
    assert.ok(failed >= 1)
    assert.equal(await labels(), before + 1)
    offline.delete(tool)
    await click('다시 시도')
    const target = page.locator(
      tool === 'nest' ? '.nest-form' : tool === 'mixer' ? '.mix-board' : '.source-view',
    )
    await target.waitFor()
    assert.equal(await labels(), before + 1)
    assert.equal(lazy[tool], failed + 1)
    await click('닫기')
    await open()
    await target.waitFor()
    await click('닫기')
    assert.equal(lazy[tool], failed + 1)
  }
  assert.equal(lazy.montage, 0)
  await click('가져오기 옵션')
  await click('마커에 자동 배치')
  await page.getByText('도구를 열 수 없습니다', { exact: true }).waitFor()
  const blocked = lazy.montage
  assert.ok(blocked > 0)
  offlineMontage = false
  await click('다시 시도')
  await page.locator('dialog .montage').waitFor()
  await click('닫기')
  assert.equal(lazy.montage, blocked + 1)
  assert.equal(lazy.captions, 0)
  await click('텍스트')
  await page.getByRole('button', { name: '텍스트 다시 열기' }).waitFor()
  const failed = lazy.captions
  assert.ok(failed > 0)
  failText = false
  await click('텍스트 다시 열기')
  await page.getByLabel('자막 검색').waitFor()
  await click('미디어')
  await click('텍스트')
  await page.getByLabel('자막 검색').waitFor()
  assert.equal(lazy.captions, failed + 1)
  assert.equal(lazy.textFiles, 0)
  await click('VTT 저장')
  await page.getByText(/자막 파일 도구를 불러오지 못했습니다/).waitFor()
  const file = page.waitForEvent('download')
  await click('VTT 저장')
  assert.match((await file).suggestedFilename(), /\.vtt$/i)
  assert.equal(lazy.textFiles, 2)
  assert.equal(await labels(), before + 1)
  assert.deepEqual(errors, [])
  const summary = {
    before,
    after: await labels(),
    count,
    assistant,
    lazy,
    health,
    preset,
    seenPreview,
    errors,
  }
  writeFileSync(dir + '/panels.json', JSON.stringify(summary, null, 2))
  console.log('PASS lazy panels', summary)
} finally {
  await browser.close()
  await server.close()
}
