import { project } from './edit-kit.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
await project(
  'gaps',
  async ({ page, btn, click, key, jump, shot, folder, render }) => {
    const wav = async (tag) => {
      await click('내보내기')
      await click('WAV 오디오')
      const path = folder + '/gaps-' + tag + '.wav'
      const job = page.waitForEvent('download')
      await click('WAV로 저장')
      await (await job).saveAs(path)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return readFileSync(path).subarray(44)
    }
    const original = await wav('before')
    const holes = [
      [20, 21],
      [83, 86],
      [120, 156],
    ]
    for (const [a, b] of holes) {
      await jump(a)
      await key('i')
      await jump(b)
      await key('o')
      await key(';')
      await click('1개 트랙에 적용')
    }
    const count = page.locator('.V1 .clip')
    assert.equal(await count.count(), 4)
    await jump(125)
    await key('Alt+g')
    const apply = btn('빈 구간 닫기')
    const summary = page.locator('.gap-estimate')
    assert.match(await summary.innerText(), /3곳 · 40프레임/)
    await click('현재 위치')
    assert.match(await summary.innerText(), /1곳 · 36프레임/)
    await click('전체 길이')
    await page.getByLabel('빈 구간 길이').selectOption('3')
    assert.match(await summary.innerText(), /2곳 · 4프레임/)
    await page.getByLabel('빈 구간 길이').selectOption('0')
    await page.setViewportSize({ width: 360, height: 680 })
    assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await page.setViewportSize({ width: 1440, height: 900 })
    await shot()
    await apply.click()
    await page.locator('.stage canvas[data-frame="116"]').waitFor()
    const saved = async () => {
      await page.locator('.saved[title="저장됨"]').waitFor()
      return page.evaluate(async () => {
        const { restore } = await import('/src/store.ts')
        const { project: p } = await restore()
        return p.clips.map((c) => [c.start, c.offset, c.len])
      })
    }
    const compacted = [
      [0, 0, 20],
      [20, 21, 62],
      [82, 86, 34],
      [116, 156, 144],
    ]
    assert.deepEqual(await saved(), compacted)
    await click('실행 취소')
    assert.deepEqual(
      (await saved()).map((c) => c[0]),
      [0, 21, 86, 156],
    )
    await key('Control+Shift+z')
    assert.deepEqual(await saved(), compacted)
    await page.reload()
    await count.nth(3).waitFor()
    assert.deepEqual(await saved(), compacted)
    await click('빈 구간 닫기 (Alt+G)')
    assert.match(await page.locator('.gap-alert').innerText(), /동시에 비는 구간이 없습니다/)
    assert.ok(await apply.isDisabled())
    await click('닫기')
    const pcm = await wav('after')
    const bytes = 1600 * 6
    assert.equal(original.length, 300 * bytes)
    const samples = Buffer.concat(
      compacted.map(([, f, len]) => original.subarray(f * bytes, (f + len) * bytes)),
    )
    assert.ok(pcm.equals(samples), '닫은 구간 바깥의 소리가 달라졌습니다.')
    const { codes } = await render()
    const expected = compacted.flatMap(([, f, len]) => Array.from({ length: len }, (_, i) => i + f))
    assert.deepEqual(codes, expected)
    return { gaps: holes.length, removed: 40, frames: codes.length, pcm: pcm.length, restored: true }
  },
  ['A'],
)
