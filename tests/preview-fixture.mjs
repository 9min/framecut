import { sixtySource } from './sixty-fixture.mjs'
import { execFileSync } from 'node:child_process'
import { fillSequence } from './bench-sequence.mjs'
import { openAsBlob } from 'node:fs'
import { blank, clip, edit } from '../src/model.ts'
import { backup } from '../src/archive.ts'
import assert from 'node:assert/strict'

// Do not ship a test API in the editor. Restore a regular project and read the
// same numbers the editor sees after playback. No access to the dev server.
export async function sequenceBackup(rate = 30, grade = false) {
  const p = blank()
  p.title = '미리보기 60초 검사'
  const files = {}
  for (const id of ['A', 'B']) {
    const name = id + '.mp4'
    const path = rate === 60 ? sixtySource('bench-' + id, true, id) : '.loop/media/' + name
    if (rate === 60) {
      const info = JSON.parse(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_name,nb_frames,width,height,r_frame_rate',
          '-of',
          'json',
          path,
        ]),
      )
      assert.deepEqual(
        info.streams.find((s) => s.codec_name === 'h264'),
        { codec_name: 'h264', width: 1920, height: 1080, r_frame_rate: '60/1', nb_frames: '600' },
      )
      assert.ok(info.streams.some((s) => s.codec_name === 'aac'))
    }
    files[id] = await openAsBlob(path, { type: 'video/mp4' })
    p.assets.push({ id, name, kind: 'video', frames: 300 })
  }
  fillSequence(p, clip)
  const data = await backup(grade ? gradeSequence(p) : p, files)
  return { name: 'preview.framecut', mimeType: data.type, buffer: Buffer.from(await data.arrayBuffer()) }
}

function gradeSequence(p) {
  const q = edit(p, { type: 'adjustment', a: 0, b: 1800 })
  const layer = q.clips.at(-1)
  const size = 17
  let rgb = ''
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        rgb += String.fromCharCode(
          Math.round(8 + (242 * r) / 16),
          Math.round(2 + (251 * g) / 16),
          Math.round(14 + (230 * b) / 16),
        )
      }
  const look = { id: 'bench-look', name: 'SDR 17', size, rgb: btoa(rgb) }
  const styled = edit(q, { type: 'importLook', id: layer.id, look })
  return edit(styled, {
    type: 'change',
    id: layer.id,
    patch: { temperature: 22, tint: -8, exposure: 0.4, shadows: 18, highlights: -28 },
  })
}

export async function loadSequence(page, backup, grade = false) {
  assert.ok(await page.evaluate(() => typeof window.__fcStats === 'undefined'))
  await page.getByTestId('archive').setInputFiles(backup)
  await page.getByText('00:01:00:00', { exact: true }).first().waitFor()
  await page.waitForSelector('.saved[title="저장됨"]')
  await page.reload()
  await page.locator('.stage canvas[data-frame]').waitFor()
  await page.selectOption('[aria-label="미리보기 해상도"]', '1080')
  await page.waitForFunction(() => {
    const c = document.querySelector('.stage canvas')
    return c.width === 1920 && c.height === 1080 && c.dataset.frame === '0'
  })
  if (grade) {
    await page.locator('.V3 .clip[data-adjustment=true]').waitFor()
    // Verify the correction is visible on clip B before starting the timer.
    // Read a small copy so the main canvas keeps its playback backing store.
    const rgb = await page.locator('.stage>canvas').evaluate((c) => {
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      ctx.drawImage(c, 540, 720, 1, 1, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
    })
    assert.ok(rgb[0] > 160 && rgb[1] < 95 && rgb[2] < 90, JSON.stringify(rgb))
  }
}

export async function readPlayback(page, file, rate = 30) {
  const jsHeap = await page.evaluate(() => performance.memory?.usedJSHeapSize)
  await page.getByRole('button', { name: '재생 상태', exact: true }).click()
  const panel = page.getByRole('region', { name: '재생 통계' })
  await panel.waitFor()
  assert.match(await panel.innerText(), /1080p/)
  assert.ok((await panel.locator('.playback-heading').innerText()).includes(rate + ' fps'))
  const stats = await panel.evaluate((el) =>
    Object.fromEntries(
      [...el.querySelectorAll('[data-stat]')].map((cell) => [
        cell.dataset.stat,
        parseFloat(cell.textContent.replaceAll(',', '')),
      ]),
    ),
  )
  for (const key of ['drawn', 'missed', 'starved', 'underruns', 'maxGap'])
    assert.ok(Number.isFinite(stats[key]) && stats[key] >= 0, key)
  await panel.screenshot({ path: file })
  return { stats, jsHeap }
}
