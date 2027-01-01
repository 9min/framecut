import { project } from './edit-kit.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const audio = (file) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'], {
    maxBuffer: 5e6,
  })
await project('nested-otio', async ({ page, click, btn, jump, input, key, render, shot, folder }) => {
  await click('클립 A.mp4')
  await input('길이 초', 2)
  await click('클립 B.mp4')
  await input('시작 초', 2)
  await input('길이 초', 2)
  await key('Control+a')
  const nest = async (name) => {
    await key('Shift+n')
    await page.getByLabel('시퀀스 이름').fill(name)
    await click('중첩 만들기')
    await btn('클립 ' + name).waitFor()
  }
  await nest('장면')
  await nest('대화')
  await click('대화 시퀀스 추가')
  const placements = page.locator('.clip[data-sequence]')
  await placements.nth(1).click()
  await jump(150)
  await key('s')
  await page.locator('.clip[data-sequence][data-start="120"]').click()
  await key('Delete')
  assert.equal(await placements.count(), 2)
  const prior = await render('-prior')
  await click('프로젝트 메뉴')
  await click('다른 편집기와 교환')
  await click('EDL 컷 목록 저장')
  await page
    .locator('dialog')
    .getByText(/EDL은 중첩/)
    .waitFor()
  await shot('-dialog')
  const dl = page.waitForEvent('download')
  await click('OTIO 컷 목록 저장')
  const path = folder + '/nested.otio'
  await (await dl).saveAs(path)
  const json = JSON.parse(readFileSync(path, 'utf8'))
  const [a, gap, b] = json.tracks.children[0].children
  assert.equal(a.OTIO_SCHEMA, 'Stack.1')
  assert.equal(a.children[0].children[0].OTIO_SCHEMA, 'Stack.1')
  assert.equal(a.metadata.Framecut.ref, b.metadata.Framecut.ref)
  assert.equal(gap.source_range.duration.value, 30)
  assert.equal(b.source_range.start_time.value, 30)
  await page.getByLabel('컷 목록 파일').setInputFiles(path)
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('.saved[title="저장됨"]').waitFor()
  await page.reload()
  await placements.nth(1).waitFor()
  await jump(172)
  await shot()
  const after = await render('-after')
  assert.deepEqual(after.codes, prior.codes)
  assert.equal(after.codes.length, 240)
  const before = audio(prior.output),
    restored = audio(after.output)
  assert.ok(restored.equals(before))
  await placements.first().dblclick()
  await btn('클립 장면').dblclick()
  await click('클립 A.mp4')
  await key('Delete')
  await click('상위 시퀀스로')
  await click('상위 시퀀스로')
  const changed = await render('-shared')
  assert.equal(changed.codes[15], 0)
  assert.equal(changed.codes[161], 0)
  assert.equal(changed.codes[209], 512 + 29)
  return { stacks: 2, shared: true, frames: after.codes.length, stereoSamples: before.length / 8 }
})
