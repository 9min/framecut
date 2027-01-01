import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
await project('relink', async ({ page, btn, click, key, jump, shot }) => {
  const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
  const picker = page.getByLabel('연결할 원본 파일')
  const name = page.locator('.project-name')
  const active = () =>
    page.evaluate(async () => {
      const d = await (await import('/node_modules/idb/build/index.js')).openDB('framecut-studio', 1)
      try {
        return await d.get('data', 'active')
      } finally {
        d.close()
      }
    })
  const lose = async (ids) =>
    page.evaluate(async (ids) => {
      const d = await (await import('/node_modules/idb/build/index.js')).openDB('framecut-studio', 1)
      try {
        for (const id of ids) await d.delete('files', id)
      } finally {
        d.close()
      }
    }, ids)
  const present = async (ids) =>
    page.evaluate(async (ids) => {
      const d = await (await import('/node_modules/idb/build/index.js')).openDB('framecut-studio', 1)
      try {
        return await Promise.all(ids.map(async (id) => !!(await d.getKey('files', id))))
      } finally {
        d.close()
      }
    }, ids)
  const select = async (label, files) => {
    const next = page.waitForEvent('filechooser')
    await click(label)
    await (await next).setFiles(files)
  }
  await name.click()
  await page.getByLabel('프로젝트 이름', { exact: true }).fill('현장 편집')
  await key('Enter')
  await jump(74)
  await key('s')
  await page.locator('.V1 .clip').nth(2).waitFor()
  await saved()
  const original = await active()
  const ids = original.project.assets.map((a) => a.id)
  assert.ok(ids.length === 2 && original.project.assets.every((a) => a.sourceTag))
  await lose(ids)
  await page.reload()
  await picker.waitFor({ state: 'attached' })
  assert.equal(await btn('연결하고 열기').isDisabled(), true)
  const input = '.loop/media/A.mp4',
    other = '.loop/media/B.mp4'
  const file = (path, name) => ({ name, mimeType: 'video/mp4', buffer: readFileSync(path) })
  await select('A.mp4 원본 찾기', file(other, 'A.mp4'))
  await page.getByRole('alert').filter({ hasText: '일치하는 원본' }).waitFor()
  await select('A.mp4 원본 찾기', file(input, '롤 1.mp4'))
  await btn('A.mp4 선택 해제').waitFor()
  await shot('-partial')
  assert.deepEqual(await present(ids), [false, false])
  await click('닫기')
  await click('원본 찾기')
  await select('여러 파일 찾기', [file(other, 'B.mp4'), file(input, '카메라 1.mp4')])
  await btn('A.mp4 선택 해제').waitFor()
  await btn('B.mp4 선택 해제').waitFor()
  await shot()
  assert.deepEqual(await present(ids), [false, false])
  // A second tab links B after the dialog opens. A must roll back and B
  // must never be overwritten.
  await page.evaluate(async (id) => {
    const d = await (await import('/node_modules/idb/build/index.js')).openDB('framecut-studio', 1)
    try {
      await d.add('files', new Blob(['second tab']), id)
    } finally {
      d.close()
    }
  }, ids[1])
  await click('연결하고 열기')
  await page.getByRole('alert').filter({ hasText: '이미 연결된 원본' }).waitFor()
  assert.deepEqual(await present(ids), [false, true])
  await lose([ids[1]])
  await click('연결하고 열기')
  await page.locator('.stage canvas[data-frame="74"]').waitFor()
  assert.deepEqual((await active()).project, original.project)
  assert.deepEqual(await present(ids), [true, true])
  await lose([ids[1]])
  await page.reload()
  await picker.waitFor({ state: 'attached' })
  await click('닫기')
  await page.locator('.startup .brand img').evaluate((el) => el.decode())
  await shot('-separate')
  await click('새 프로젝트로 계속')
  await btn('프로젝트 메뉴').waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.V1 .clip').length === 0)
  await saved()
  const blank = await active()
  assert.notEqual(blank.project.id, original.project.id)
  const openMissing = async () => {
    await click('프로젝트 메뉴')
    await page.locator('.project-entry[title="현장 편집"]').click()
    await picker.waitFor({ state: 'attached' })
  }
  await openMissing()
  await click('닫기')
  assert.equal((await active()).project.id, blank.project.id)
  await openMissing()
  await select('B.mp4 원본 찾기', other)
  await btn('B.mp4 선택 해제').waitFor()
  await click('연결하고 열기')
  await page.locator('.stage canvas[data-frame="74"]').waitFor()
  await saved()
  assert.deepEqual((await active()).project, original.project)
  await page.reload()
  await page.locator('.stage canvas[data-frame="74"]').waitFor()
  await jump(335)
  assert.deepEqual(await present(ids), [true, true])
  return {
    partialWrites: 0,
    conflictRolledBack: true,
    wrongSourceRejected: true,
    renamed: true,
    restored: ids.length,
    head: original.head,
    clips: original.project.clips.length,
  }
})
