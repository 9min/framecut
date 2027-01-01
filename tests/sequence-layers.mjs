import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
await project('sequence-layers', async ({ page, click, key, jump, shot, input, render, btn }) => {
  await click('클립 B.mp4')
  await key('Delete')
  await jump(0)
  await click('B.mp4 미리보기')
  await click('V2에 겹쳐 놓기')
  await input('크기 값', 50)
  await key('Shift+l')
  await click('흑백')
  await key('Shift+n')
  await page.getByRole('alert').waitFor()
  assert.ok(await btn('중첩 만들기').isDisabled())
  await click('취소')
  await btn('클립 B.mp4').click({ modifiers: ['Shift'] })
  await click('시퀀스 중첩')
  await click('중첩 만들기')
  await page.locator('[data-sequence]').waitFor()
  await input('크기 값', 80)
  await jump(72)
  await shot()
  const { output } = await render()
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', output, '-vf', 'scale=240:136:flags=area,format=rgb24', '-f', 'rawvideo', '-'],
    { maxBuffer: 45e6 },
  )
  const at = (f, x, y) => [
    ...bytes.subarray(((f * 136 + y) * 240 + x) * 3, ((f * 136 + y) * 240 + x) * 3 + 3),
  ]
  assert.equal(bytes.length, 300 * 136 * 240 * 3)
  for (let f = 0; f < 300; f++) {
    const inner = at(f, 100, 79)
    const outer = at(f, 66, 93)
    assert.ok(Math.max(...inner) - Math.min(...inner) < 6, 'inner ' + f + ' ' + inner)
    assert.ok(outer[1] - outer[0] > 65, 'outer ' + f + ' ' + outer)
  }
  return { frames: 300, inner: at(77, 100, 79), outer: at(77, 66, 93) }
})
