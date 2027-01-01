import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'

await project(
  'ingest',
  async ({ page, btn, click, key, jump, shot, folder, render }) => {
    // Keep CDP interception active between picker calls. Re-enabling it on
    // the same tick as a shortcut can miss Chrome's filechooser event.
    let picks = 0
    page.on('filechooser', () => picks++)
    await click('클립 A.mp4')
    await jump(93)
    await click('가져오기 옵션')
    await shot('-menu')
    await key('Escape')
    assert.equal(await btn('가져오기 옵션').getAttribute('aria-expanded'), 'false')
    await click('가져오기 옵션')
    const choose = async (open, filename) => {
      const pending = page.waitForEvent('filechooser')
      await open()
      await (await pending).setFiles(filename)
    }
    await choose(() => click('미디어에만 가져오기'), '.loop/media/B.mp4')
    const other = btn('B.mp4 미리보기')
    const preserved = async () => {
      assert.equal(await page.locator('.clip').count(), 1)
      assert.equal(await page.locator('.clip.selected').count(), 1)
      await page.locator('.stage canvas[data-frame="93"]').waitFor()
    }
    await other.waitFor()
    await preserved()
    await click('실행 취소')
    await other.waitFor({ state: 'hidden' })
    await preserved()
    await click('다시 실행')
    await other.waitFor()
    await preserved()
    await key('Shift+m')
    await page.locator('.cam-grid canvas[data-frame="93"]').waitFor()
    await click('취소')

    const picture = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 90
      canvas.height = 60
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#e35a72'
      ctx.fillRect(0, 0, 90, 60)
      return Array.from(
        new Uint8Array(await (await new Promise((resolve) => canvas.toBlob(resolve))).arrayBuffer()),
      )
    })
    const png = (name) => ({ name, mimeType: 'image/png', buffer: Buffer.from(picture) })
    await click('V1 잠금')
    await choose(() => key('Control+i'), png('조명.png'))
    await btn('조명.png 미리보기').waitFor()
    assert.equal(picks, 2)
    assert.equal(await page.locator('.clip').count(), 1)
    await page.locator('.stage canvas[data-frame="93"]').waitFor()
    await click('V1 잠금')
    await preserved()
    for (const [target, name, mediaOnly] of [
      ['.library', '카메라.png', true],
      ['.monitor', '와이드.png', false],
    ]) {
      const dt = await page.evaluateHandle(
        ({ name, picture }) => {
          const dt = new DataTransfer()
          dt.items.add(new File([new Uint8Array(picture)], name, { type: 'image/png' }))
          return dt
        },
        { picture, name },
      )
      const box = await page.locator(target).boundingBox()
      const args = { dataTransfer: dt, clientX: Math.round(box.x + 25), clientY: Math.round(box.y + 35) }
      await page.locator(target).dispatchEvent('dragover', args)
      const drop = page.locator('.dropping')
      await drop.waitFor()
      assert.ok((await drop.innerText()).startsWith(mediaOnly ? '미디어에만 추가' : '타임라인 끝에 추가'))
      await drop.dispatchEvent('drop', args)
      await dt.dispose()
      await btn(name + ' 미리보기').waitFor()
      if (mediaOnly) await preserved()
      else {
        assert.equal(await page.locator('.clip').count(), 2)
        await click('실행 취소')
      }
    }
    await preserved()
    await shot()
    await click('프로젝트 메뉴')
    const dl = page.waitForEvent('download')
    await click('원본 포함 백업')
    const file = folder + '/ingest.framecut'
    await (await dl).saveAs(file)
    await page.getByTestId('archive').setInputFiles(file)
    await page.locator('output').filter({ hasText: '프로젝트를 열었습니다' }).waitFor()
    await other.waitFor()
    assert.equal(await page.locator('.clip').count(), 1)
    assert.equal(await page.locator('.asset').count(), 4)
    await click('클립 A.mp4')
    await jump(93)
    await key('Shift+m')
    await page.locator('.cam-grid canvas[data-frame="93"]').waitFor()
    await key('2')
    await click('타임라인에 적용')
    const { codes } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 300 }, (_, i) => i + (i >= 93 ? 512 : 0)),
    )
    return { head: 93, restored: 4, clipsBeforeSwitch: 1, frames: codes.length }
  },
  ['A'],
)
