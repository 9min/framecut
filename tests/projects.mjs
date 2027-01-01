import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project(
  'projects',
  async ({ page, click, btn, key, shot, jump }) => {
    const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
    const name = page.locator('button.project-name')
    const clips = page.locator('.V1 .clip')
    const menu = async () => {
      await click('프로젝트 메뉴')
      await btn('프로젝트 사본 만들기').waitFor()
    }
    await name.click()
    await page.getByLabel('프로젝트 이름', { exact: true }).fill('풍경 인터뷰')
    await key('Enter')
    await jump(75)
    await saved()
    const original = await page.evaluate(
      async () => (await (await import('/src/store.ts')).restore()).project.id,
    )
    await page.evaluate(() => {
      const proto = IDBObjectStore.prototype
      const counters = (window.projectReads = { writes: 0, reads: 0, bulk: 0 })
      const put = proto.put,
        get = proto.get,
        all = proto.getAll
      proto.put = function (...args) {
        if (this.name === 'files') counters.writes++
        return put.apply(this, args)
      }
      proto.get = function (...args) {
        if (this.name === 'data' && String(args[0]).startsWith('project:')) counters.reads++
        return get.apply(this, args)
      }
      proto.getAll = function (...args) {
        if (this.name === 'data' && args[0]?.lower === 'project:') counters.bulk++
        return all.apply(this, args)
      }
    })
    await menu()
    await click('프로젝트 사본 만들기')
    const copy = page.getByLabel('새 프로젝트 이름')
    await copy.fill('   ')
    assert.ok(await btn('사본 만들고 열기').isDisabled())
    await copy.fill('여름 인터뷰 · 짧은 버전')
    await click('사본 만들고 열기')
    await page.getByText('여름 인터뷰 · 짧은 버전', { exact: true }).waitFor()
    await saved()
    await key('s')
    await clips.nth(1).waitFor()
    await saved()
    await menu()
    await page.locator('.project-entry[title="풍경 인터뷰"]').waitFor()
    await shot()
    assert.deepEqual(await page.evaluate(() => window.projectReads), { writes: 0, reads: 0, bulk: 0 })
    await page.locator('.project-entry[title="풍경 인터뷰"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.V1 .clip').length === 1)
    await saved()
    assert.equal(await name.innerText(), '풍경 인터뷰')
    assert.deepEqual(await page.evaluate(() => window.projectReads), { writes: 0, reads: 1, bulk: 0 })
    await click('실행 취소')
    await clips.nth(1).waitFor()
    await saved()
    assert.equal(await name.innerText(), '여름 인터뷰 · 짧은 버전')
    const active = await page.evaluate(
      async () => (await (await import('/src/store.ts')).restore()).project.id,
    )
    assert.notEqual(active, original)
    // Seed a pre-index record and additional projects in this isolated browser.
    await page.evaluate(async (original) => {
      const request = (r) =>
        new Promise((resolve, reject) => {
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => reject(r.error)
        })
      const d = await request(indexedDB.open('framecut-studio', 1))
      const tx = d.transaction('data', 'readwrite')
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      const store = tx.objectStore('data')
      const old = await request(store.get('project:' + original))
      store.delete('info:' + original)
      for (let i = 0; i < 8; i++)
        store.put(
          { ...old, project: { ...old.project, id: 'legacy' + i, title: '다른 영상 ' + i } },
          'project:legacy' + i,
        )
      await done
      d.close()
    }, original)
    const priorReads = await page.evaluate(() => window.projectReads.reads)
    await menu()
    const next = btn('다음 프로젝트 목록')
    await next.waitFor()
    await next.click()
    assert.equal(await page.locator('.project-entry').count(), 3)
    const search = page.getByLabel('최근 프로젝트 검색')
    await search.fill('다른영상7')
    assert.equal(await page.locator('.project-entry').count(), 1)
    assert.equal(await page.locator('.project-entry').getAttribute('title'), '다른 영상 7')
    await key('Escape')
    const counts = await page.evaluate(() => window.projectReads)
    assert.equal(counts.reads - priorReads, 9)
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('풍경 프로젝트 찾기')
    await click('변경 미리보기')
    await click('화면 조작 실행')
    await page.locator('.project-entry[title="풍경 인터뷰"]').waitFor()
    assert.equal(await search.inputValue(), '풍경')
    assert.deepEqual(await page.evaluate(() => window.projectReads), counts)
    await page.locator('.project-entry').click()
    await page.waitForFunction(() => document.querySelectorAll('.V1 .clip').length === 1)
    await saved()
    await page.reload()
    await page.locator('.stage canvas[data-frame]').waitFor()
    assert.equal(await name.innerText(), '풍경 인터뷰')
    assert.equal(await clips.count(), 1)
    await menu()
    await next.waitFor()
    await shot('-many')
    return { distinct: true, restored: true, migrated: 9, ...counts }
  },
  ['A'],
)
