import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'

await project(
  'fade-handles',
  async ({ page, click, btn, shot, key, jump }) => {
    const clip = page.locator('.V1 .clip')
    const incoming = clip.getByRole('slider', { name: '타임라인 페이드 인' })
    const outgoing = clip.getByRole('slider', { name: '타임라인 페이드 아웃' })
    await clip.click()
    await jump(60)
    await click('마커 (M)')
    await jump(90)
    const before = await clip.boundingBox()
    const scale = before.width / 300
    const lengths = async () =>
      Promise.all([incoming, outgoing].map(async (h) => Number(await h.getAttribute('aria-valuenow'))))
    async function move(handle, x) {
      const pos = await handle.boundingBox(),
        y = pos.y + pos.height / 2
      await page.mouse.move(pos.x + pos.width / 2, y)
      await page.mouse.down()
      await page.mouse.move(before.x + x * scale, y, { steps: 8 })
    }
    await move(incoming, 61)
    await page.locator('.stretch-status').getByText('60f').waitFor()
    await shot('-drag')
    await page.mouse.up()
    assert.deepEqual(await lengths(), [60, 0])
    assert.equal(+(await page.getByLabel('페이드 인 초', { exact: true }).inputValue()), 2)
    await page.getByLabel('페이드 인 곡선').selectOption('smooth')
    await move(incoming, 75)
    await page.mouse.up()
    assert.deepEqual(await lengths(), [75, 0])
    assert.equal(await page.getByLabel('페이드 인 곡선').inputValue(), 'smooth')
    await move(outgoing, 270)
    await page.mouse.up()
    assert.deepEqual(await lengths(), [75, 30])
    await click('실행 취소')
    assert.deepEqual(await lengths(), [75, 0])
    await click('다시 실행')
    await move(outgoing, 240)
    await key('Escape')
    await page.mouse.up()
    assert.deepEqual(await lengths(), [75, 30])
    await outgoing.press('ArrowRight')
    assert.deepEqual(await lengths(), [75, 31])
    await outgoing.press('Shift+ArrowUp')
    assert.deepEqual(await lengths(), [75, 41])
    await outgoing.press('Home')
    assert.deepEqual(await lengths(), [75, 0])
    await click('실행 취소')
    await incoming.dblclick()
    assert.deepEqual(await lengths(), [0, 41])
    await click('실행 취소')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await clip.click()
    assert.deepEqual(await lengths(), [75, 41])
    assert.equal(await clip.getAttribute('data-start'), '0')
    assert.equal(+(await page.getByLabel('길이 초', { exact: true }).inputValue()), 10)
    assert.equal(await page.getByLabel('페이드 인 곡선').inputValue(), 'smooth')
    await shot()
    await btn('V1 잠금').click()
    assert.equal(await clip.locator('.fade-handle').count(), 0)
    return { lengths: [75, 41], snap: 60, curve: 'smooth', locked: true }
  },
  ['A'],
)
