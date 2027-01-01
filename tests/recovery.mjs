import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || '021')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext()
const url = 'http://127.0.0.1:5180'
const errors = []
async function tab() {
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(6000)
  await p.goto(url)
  await p.waitForSelector('.top')
  return p
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function rename(p, title) {
  await p.locator('button.project-name').click()
  const input = p.getByLabel('프로젝트 이름')
  await input.fill(title)
  await input.press('Enter')
  await p.locator('.saved:not([title="저장 중"])').waitFor()
  return p.locator('.saved').getAttribute('title')
}
try {
  const a = await tab()
  await btn(a, '프로젝트 메뉴').click()
  await btn(a, '새 프로젝트').click()
  await a.locator('input[multiple]').setInputFiles('.loop/media/A.mp4')
  await a.locator('.V1 .clip').first().waitFor()
  assert.equal(await rename(a, '초기 버전'), '저장됨')
  const b = await tab()
  assert.equal(await b.locator('.project-name').textContent(), '초기 버전')
  assert.equal(await rename(a, '마스터 편집본'), '저장됨')
  const first = await rename(b, '다른 탭의 편집본 1')
  const second = await rename(b, '다른 탭의 편집본 2')
  const verify = await tab()
  const disk = await verify.locator('.project-name').textContent()
  writeFileSync(folder + '/conflict.json', JSON.stringify({ first, second, disk }, null, 2))
  console.log('Conflict result', first, second, disk)
  assert.match(first, /저장 실패/)
  assert.equal(disk, '마스터 편집본', 'A stale tab overwrote an edit after failing to save once')
  assert.match(second, /저장 실패/)
  await btn(b, '이 탭 백업').waitFor()
  await b.screenshot({ path: folder + '/conflict.png' })
  await btn(b, '프로젝트 메뉴').click()
  const dl = b.waitForEvent('download')
  await btn(b, '원본 포함 백업').click()
  const file = folder + '/rescue.framecut'
  await (await dl).saveAs(file)
  const rescue = await browser.newPage()
  await rescue.goto(url)
  await rescue.getByTestId('archive').setInputFiles(file)
  await btn(rescue, '다른 탭의 편집본 2').waitFor()
  await rescue.waitForSelector('canvas[data-frame="0"]')
  await rescue.getByTestId('archive').setInputFiles({
    name: '손상.framecut',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('FRAMECUT1'),
  })
  await rescue.locator('output').filter({ hasText: '백업 파일' }).waitFor()
  assert.equal(await rescue.locator('.project-name').textContent(), '다른 탭의 편집본 2')
  await rescue
    .locator('input[multiple]')
    .setInputFiles({ name: '고장.mp4', mimeType: 'video/mp4', buffer: Buffer.from('bad file') })
  await rescue.waitForFunction(
    () =>
      !!document.querySelector('output') &&
      !/가져오는 중|백업 파일/.test(document.querySelector('output').textContent),
  )
  assert.equal(await rescue.locator('.V1 .clip').count(), 1)
  const quota = await browser.newPage()
  quota.setDefaultTimeout(6000)
  quota.on('pageerror', (e) => errors.push(e.message))
  await quota.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (record, key) {
      if (key === 'active' && window.injectFailure) {
        window.injectFailure = false
        this.transaction.abort()
        throw new DOMException('Simulated storage limit', 'QuotaExceededError')
      }
      return put.apply(this, arguments)
    }
  })
  await quota.goto(url)
  await btn(quota, '프로젝트 메뉴').click()
  await btn(quota, '새 프로젝트').click()
  await quota.locator('.saved[title="저장됨"]').waitFor()
  await quota.evaluate(() => (window.injectFailure = true))
  await quota.locator('input[multiple]').setInputFiles('.loop/media/B.mp4')
  await btn(quota, '이 탭 백업').waitFor()
  assert.match(await quota.locator('.saved').getAttribute('title'), /QuotaExceededError/)
  assert.equal(await rename(quota, '저장 재시도'), '저장됨')
  await quota.reload()
  await btn(quota, '저장 재시도').waitFor()
  await quota.waitForSelector('.stage canvas[data-frame="0"]')
  await quota.locator('[aria-label="클립 B.mp4"]').waitFor()
  // Three synchronous edits must all reach disk without making each completed
  // transaction re-render the editor. Subscribers observe the burst as one save.
  const burst = await quota.evaluate(async () => {
    const { Session, restore } = await import('/src/store.ts')
    const { files, ...snapshot } = await restore()
    const s = new Session(snapshot, files)
    const states = []
    let edits = 0
    const off = s.subscribeSave(() => states.push(s.readStatus()))
    s.notify = () => edits++
    for (let i = 1; i <= 3; i++) s.act({ type: 'rename', title: '버전 ' + i })
    await s.saved()
    off()
    await s.history()
    await s.saved()
    const { project, revision } = await restore()
    return { states, edits, title: project.title, writes: revision - snapshot.revision }
  })
  assert.deepEqual(burst, { states: ['저장 중', '저장됨'], edits: 4, title: '버전 2', writes: 4 })
  assert.deepEqual(errors, [])
  writeFileSync(
    folder + '/recovery.json',
    JSON.stringify(
      {
        first,
        second,
        disk,
        backup: true,
        burst,
        invalidFilesRejected: 2,
        quota: 'simulated transactional abort, recovered media after retry',
        errors,
      },
      null,
      2,
    ),
  )
  console.log(
    'PASS · stale tab blocked twice, rescued file recovered, invalid backup and invalid media rejected',
  )
} finally {
  await browser.close()
}
