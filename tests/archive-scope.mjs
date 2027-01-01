import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { project } from './edit-kit.mjs'
await project(
  'archive-scope',
  async ({ page, click, btn, jump, key, shot, folder }) => {
    const saved = () => page.locator('.saved[title="저장됨"]').waitFor()
    const add = async (path) => {
      await click('가져오기 옵션')
      const choose = page.waitForEvent('filechooser')
      await click('미디어에만 가져오기')
      await (await choose).setFiles(path)
      await btn(path.split('/').at(-1) + ' 미리보기').waitFor()
      await saved()
    }
    const get = async (label, tag) => {
      const wait = page.waitForEvent('download')
      await click(label)
      const download = await wait
      const path = folder + '/archive-' + tag + '.framecut'
      await download.saveAs(path)
      const raw = readFileSync(path)
      assert.equal(raw.subarray(0, 9).toString(), 'FRAMECUT1')
      const meta = JSON.parse(raw.subarray(13, 13 + raw.readUInt32BE(9)).toString())
      return { name: download.suggestedFilename(), path, meta, size: raw.length }
    }
    const dialog = async () => {
      await click('프로젝트 메뉴')
      await shot('-menu')
      await click('백업 옵션')
      await btn('타임라인만 백업').waitFor()
    }
    const restore = async (file) => {
      await page.getByTestId('archive').setInputFiles(file.path)
      await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
      await saved()
    }
    await jump(72)
    await key('s')
    await saved()
    await add('.loop/media/B.mp4')
    await click('프로젝트 메뉴')
    const full = await get('원본 포함 백업', 'all')
    assert.equal(full.meta.assets.length, 2)
    await dialog()
    await click('제외 1')
    await page.getByLabel('백업 원본 검색').fill('B.')
    assert.equal(await page.locator('.archive-list span').innerText(), 'B.mp4')
    await shot()
    const cut = await get('타임라인만 백업', 'only')
    assert.ok(cut.name.endsWith('-timeline.framecut'))
    assert.deepEqual(
      cut.meta.assets.map((a) => a.name),
      ['A.mp4'],
    )
    assert.equal(cut.meta.clips.length, 2)
    assert.deepEqual(cut.meta.clips, full.meta.clips)
    assert.ok(full.size - cut.size >= statSync('.loop/media/B.mp4').size)
    await btn('B.mp4 미리보기').waitFor()
    await page.locator('.stage canvas[data-frame="72"]').waitFor()
    await restore(cut)
    assert.equal(await btn('B.mp4 미리보기').count(), 0)
    await jump(132)
    assert.equal(await page.locator('.V1 .clip').count(), 2)
    await click('프로젝트 메뉴')
    await click('멀티캠 실습 열기')
    const entry = page.locator('.V1 .clip[data-sequence]')
    await entry.waitFor()
    await add('.loop/media/A.mp4')
    await dialog()
    await click('포함 7')
    await shot('-studio')
    const studio = await get('타임라인만 백업', 'studio')
    assert.equal(studio.meta.assets.length, 7)
    assert.ok(studio.meta.assets.every((a) => a.name !== 'A.mp4'))
    const nested = studio.meta.sequences[0]
    assert.equal(nested.clips[0].rig.length, 4)
    assert.ok(studio.meta.clips.some((c) => c.adjustment))
    await restore(studio)
    await entry.dblclick()
    await page.locator('.V1 .clip').first().click()
    await key('Shift+m')
    await page.locator('.cam-grid canvas[data-frame]').waitFor()
    return {
      full: full.size,
      only: cut.size,
      omitted: full.size - cut.size,
      angles: nested.clips[0].rig.length,
      restored: true,
    }
  },
  ['A'],
)
