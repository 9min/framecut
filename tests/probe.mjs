import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'

await project(
  'probe',
  async ({ page, click, key, shot, btn }) => {
    const input = page.locator('input[type=file][multiple]')
    const sources = ['.loop/media/B.mp4', '.loop/media/A.mp4']
    const assets = page.locator('.assets .asset-name')
    await page.evaluate(() => {
      window.probeStats = { started: 0, ended: 0, finished: 0 }
      window.Worker = class extends Worker {
        constructor(url, opts) {
          const probe = String(url).includes('probe.worker')
          if (probe && window.blockProbe) throw new DOMException('Worker disabled', 'SecurityError')
          super(url, opts)
          if (probe) {
            window.probeStats.started++
            this.probe = true
            this.addEventListener('message', (e) => {
              if (e.data.asset) window.probeStats.finished++
            })
          }
        }
        terminate() {
          if (this.probe) window.probeStats.ended++
          return super.terminate()
        }
      }
    })
    const state = () => page.evaluate(() => window.probeStats)
    await input.setInputFiles(Array.from({ length: 24 }, (_, i) => sources[i % 2]))
    await btn('가져오기 취소').waitFor()
    await page.waitForFunction(() => window.probeStats.finished > 0)
    await shot('-cancel')
    await click('가져오기 취소')
    await page.locator('output').filter({ hasText: '가져오기를 취소했습니다' }).waitFor()
    const stopped = await state()
    assert.ok(stopped.finished > 0 && stopped.finished < 24)
    assert.equal(stopped.ended, 1)
    const initial = async () => {
      assert.deepEqual(await assets.allTextContents(), ['A.mp4'])
      assert.equal(await page.locator('.V1 .clip').count(), 1)
    }
    await initial()
    await input.setInputFiles(Array.from({ length: 12 }, (_, i) => sources[i % 2]))
    await btn('가져오기 취소').waitFor()
    await key('Escape')
    await btn('가져오기 취소').waitFor({ state: 'hidden' })
    assert.equal((await state()).ended, 2)
    await initial()
    await input.setInputFiles([
      { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') },
    ])
    await page
      .locator('output')
      .filter({ hasText: /^broken\.png ·/ })
      .waitFor()
    await btn('가져오기 취소').waitFor({ state: 'hidden' })
    await initial()
    const before = await state()
    await input.setInputFiles(sources)
    await assets.nth(2).waitFor()
    assert.deepEqual(await assets.allTextContents(), ['A.mp4', 'B.mp4', 'A.mp4'])
    const starts = () => page.locator('.V1 .clip').evaluateAll((xs) => xs.map((x) => Number(x.dataset.start)))
    assert.deepEqual(await starts(), [0, 300, 600])
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.asset img')].every((x) => x.naturalWidth === 256),
    )
    const after = await state()
    assert.equal(after.finished - before.finished, 2)
    assert.equal(after.started, after.ended)
    await page.evaluate(() => {
      window.blockProbe = true
    })
    await input.setInputFiles(sources[0])
    await assets.nth(3).waitFor()
    assert.deepEqual(await starts(), [0, 300, 600, 900])
    assert.deepEqual(await state(), after)
    await click('실행 취소')
    assert.deepEqual(await starts(), [0, 300, 600])
    return { stopped, after, fallback: true }
  },
  ['A'],
)
