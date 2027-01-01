import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
await project('inspector', async ({ page, click, input }) => {
  await click('클립 A.mp4')
  const sections = ['.tone', '.grades', '.transition-ui', '.retime', '.volume-ui']
  const fields = () => page.locator(sections.map((s) => s + ' > :not(summary)').join(',')).count()
  for (const section of sections) await page.locator(section + ' summary').waitFor()
  assert.equal(await fields(), 0)
  const speed = page.locator('.retime summary')
  await speed.press('Enter')
  await input('시작 속도', 125)
  await speed.press('Space')
  await page.locator('.retime:not([open])').waitFor()
  await speed.click()
  const value = page.getByLabel('시작 속도', { exact: true })
  assert.equal(await value.inputValue(), '125')
  await click('클립 B.mp4')
  assert.equal(await fields(), 0)
  await speed.click()
  assert.equal(await value.inputValue(), '100')
  await click('클립 A.mp4')
  assert.equal(await fields(), 0)
  const panel = page.locator('.grades')
  await panel.evaluate((node) => (node.open = true))
  await panel.locator('input[type=file]').waitFor({ state: 'attached' })
  return { sections: sections.length, initialFields: 0, keyboard: true, reset: true }
})
