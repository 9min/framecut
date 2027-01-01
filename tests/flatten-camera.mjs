import { readFileSync } from 'node:fs'
import { project } from './edit-kit.mjs'
import { sixtySource } from './sixty-fixture.mjs'
import assert from 'node:assert/strict'
for (const drift of [false, true])
  await project(
    drift ? 'flatten-sync' : 'flatten-camera',
    async ({ page, btn, click, input, key, jump, shot, render, folder }) => {
      await click('클립 B.mp4')
      await key('Delete')
      await click('클립 A.mp4')
      await input('길이 초', 8)
      await input('음량 값', -4)
      await input('페이드 인 초', 0.5)
      await input('페이드 아웃 초', 0.3)
      await jump(0)
      await key('Shift+m')
      const delta = (f) => (drift ? 1 + Math.round((f * 6) / 239) : 7)
      if (drift) {
        await click('2번 두 지점 싱크')
        await input('2번 시작 싱크', 1)
        await input('2번 끝 싱크', 7)
      } else await input('2번 싱크', 7)
      for (const [f, n, m] of [
        [48, 1, 2],
        [189, 2, 1],
      ]) {
        await page.getByLabel('멀티캠 위치').fill(String(f))
        await page.locator('canvas[data-position="' + f + '"][data-camera="' + n + '"]').waitFor()
        await key(String(m))
      }
      await click('타임라인에 적용')
      const wav = async (tag) => {
        await click('내보내기')
        await click('WAV 오디오')
        const download = page.waitForEvent('download')
        const path = folder + (drift ? '/calibrated-' : '/angle-') + tag + '.wav'
        await click('WAV로 저장')
        await (await download).saveAs(path)
        await page.locator('dialog').waitFor({ state: 'hidden' })
        return readFileSync(path).subarray(44)
      }
      const before = await wav('before')
      assert.ok(before.some((x) => x))
      const V = page.locator('.V1 .clip')
      const middle = V.nth(1)
      const id = await middle.getAttribute('data-clip')
      const open = async () => {
        await middle.click()
        await page.locator('.flatten-cameras summary').click()
        await page.locator('.flatten-preview').waitFor()
      }
      await open()
      await click('선택 컷만')
      await btn('1개 일반 컷으로 변환').waitFor()
      assert.equal(await page.locator('.flatten-file').count(), 1)
      await click('연속 구간')
      await btn('3개 일반 컷으로 변환').waitFor()
      assert.equal(await page.locator('.flatten-file').count(), 2)
      if (drift) await page.getByText(/보조 카메라 1대의 두 지점 싱크/).waitFor()
      await shot()
      await click('3개 일반 컷으로 변환')
      const A = page.locator('.A1 .clip')
      await A.waitFor()
      assert.equal(await middle.getAttribute('data-clip'), id)
      assert.equal(await middle.getAttribute('aria-label'), '클립 B.mp4')
      assert.equal(await A.count(), 1)
      assert.equal(await V.count(), 3)
      await click('실행 취소')
      await btn('멀티캠 오디오').waitFor()
      assert.equal(await A.count(), 0)
      await click('다시 실행')
      await page.locator('.saved[title="저장됨"]').waitFor()
      await page.reload()
      await middle.click()
      assert.equal(await middle.getAttribute('data-clip'), id)
      assert.equal(await btn('멀티캠 오디오').count(), 0)
      await jump(63)
      await key('Shift+f')
      assert.equal(await page.getByLabel('원본 탐색').inputValue(), String(63 + delta(63)))
      await key('Escape')
      const after = await wav('after')
      assert.ok(before.equals(after))
      const { codes } = await render()
      assert.equal(codes.length, 240)
      for (let f = 0; f < 240; f++)
        assert.equal(codes[f], (f >= 48 && f < 189 ? 512 + delta(f) : 0) + f, '카메라 프레임 ' + f)
      return { frames: codes.length, identicalBytes: before.length, shift: [delta(48), delta(188)], shots: 3 }
    },
  )

await project(
  'flatten-60',
  async ({ page, click, key, input, jump, render }) => {
    await click('클립 sync-angle-sixty-source.mp4')
    await key('Delete')
    await click('클립 A.mp4')
    await input('길이 초', 4)
    await jump(0)
    await key('Shift+m')
    await click('2번 두 지점 싱크')
    await input('2번 시작 싱크', 4)
    await input('2번 끝 싱크', -3)
    for (const [f, n, m] of [
      [17, 1, 2],
      [106, 2, 1],
    ]) {
      await page.getByLabel('멀티캠 위치').fill(String(f))
      await page.locator('canvas[data-position="' + f + '"][data-camera="' + n + '"]').waitFor()
      await key(String(m))
    }
    await click('타임라인에 적용')
    const before = await render('-before', 60)
    await page.locator('.V1 .clip').nth(1).click()
    await page.locator('.flatten-cameras summary').click()
    await click('3개 일반 컷으로 변환')
    await page.locator('.A1 .clip').waitFor()
    const after = await render('-after', 60)
    assert.equal(after.codes.length, 240)
    assert.deepEqual(after.codes, before.codes)
    const source = (f) => f + 4 + Math.round((-7 * f) / 119)
    for (let k = 0; k < 240; k++) {
      const f = Math.floor(k / 2)
      const code = f < 17 || f >= 106 ? f : 512 + source(f) + source(f + (k % 2))
      assert.equal(after.codes[k], code, '60fps #' + k)
    }
    return { frames: after.codes.length, identical: true, rate: 60, delta: [4, -3] }
  },
  ['A', sixtySource('sync-angle', false, 'B')],
)
