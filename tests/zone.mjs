import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
await project(
  'zone',
  async ({ page, click, key, btn, jump, shot, render, folder }) => {
    async function mark() {
      await jump(90)
      await key('i')
      await jump(150)
      await key('o')
      await btn('구간 편집').waitFor()
    }
    const wav = async (name) => {
      await click('내보내기')
      await click('WAV 오디오')
      const job = page.waitForEvent('download')
      await click('WAV로 저장')
      const path = folder + '/zone-' + name + '.wav'
      await (await job).saveAs(path)
      await page.locator('dialog').waitFor({ state: 'hidden' })
      return readFileSync(path)
    }
    await click('클립 A.mp4')
    await click('오디오 분리')
    const audio = page.locator('.A1 .clip')
    await audio.waitFor()
    const original = await wav('before')
    await jump(107)
    await key('m')
    const marker = page.locator('.ruler .marker')
    const left = await marker.evaluate((el) => el.style.left)
    await click('A1 잠금')
    await mark()
    await click('구간 편집')
    const target = (lane) => page.getByLabel(lane + ' 구간 편집', { exact: true })
    assert.ok(await target('A1').isDisabled())
    assert.ok(await target('V1').isChecked())
    await click('해제')
    assert.ok(await btn('0개 트랙에 적용').isDisabled())
    await click('전체 선택')
    const badge = page.locator('.zone-list small:has(svg)')
    assert.ok(
      await badge.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.querySelector('svg').clientWidth === 11,
      ),
    )
    await shot('-panel')
    await click('1개 트랙에 적용')
    const video = page.locator('.V1 .clip')
    await video.nth(1).waitFor()
    await jump(104)
    const black = await page
      .locator('.stage canvas')
      .evaluate((c) =>
        Array.from(c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data).slice(0, 3),
      )
    assert.ok(Math.max(...black) < 30, JSON.stringify(black))
    assert.equal(await audio.count(), 1)
    assert.equal(await marker.evaluate((el) => el.style.left), left)
    const lift = await render('-lift')
    assert.equal(lift.codes.length, 300)
    for (let f = 0; f < 300; f++) {
      if (f >= 90 && f < 150) assert.ok(lift.at(f, 120, 67) < 24)
      else assert.equal(lift.codes[f], f, 'lift ' + f)
    }
    await key('Meta+z')
    assert.equal(await video.count(), 1)
    await click('A1 잠금')
    await mark()
    await key(';')
    await page.locator('dialog[aria-label="구간 편집"]').waitFor()
    await key('Escape')
    await key("'")
    await page.locator('dialog[aria-label="구간 편집"]').waitFor()
    assert.equal(await page.locator('.zone-modes button').nth(1).getAttribute('aria-pressed'), 'true')
    await target('A1').uncheck()
    await shot('-ripple')
    await click('1개 트랙에 적용')
    await video.nth(1).waitFor()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await video.nth(1).waitFor()
    assert.equal(await marker.evaluate((el) => el.style.left), left)
    assert.equal(await audio.count(), 1)
    const sound = await wav('after')
    assert.ok(original.equals(sound), '선택하지 않은 음악 트랙의 샘플이 달라졌습니다.')
    const { codes, at } = await render('-ripple')
    assert.equal(codes.length, 300)
    for (let f = 0; f < 240; f++) assert.equal(codes[f], f < 90 ? f : f + 60, 'ripple ' + f)
    for (let f = 240; f < 300; f++) assert.ok(at(f, 120, 67) < 24)
    return {
      lift: lift.codes.length,
      ripple: codes.length,
      gap: 60,
      unchangedWavBytes: sound.length,
      markers: true,
    }
  },
  ['A'],
)
