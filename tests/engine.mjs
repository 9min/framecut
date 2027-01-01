import { chromium } from 'playwright'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const folder = '.loop/evidence/' + (process.env.RUN || '010')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage()
  page.on('console', (m) => console.log(m.text().slice(0, 200)))
  page.on('pageerror', console.error)
  await page.goto('http://127.0.0.1:5180')
  await page.evaluate(() => {
    const f = document.createElement('input')
    f.id = 'engine'
    f.type = 'file'
    f.multiple = true
    document.body.prepend(f)
  })
  await page
    .locator('#engine')
    .setInputFiles(['A', 'B'].map((n) => path.resolve('.loop/media/' + n + '.mp4')))
  const download = page.waitForEvent('download', { timeout: 95000 }).catch((e) => console.log(e.message))
  await page.evaluate(async () => {
    const { inspect } = await import('/src/media.ts')
    const { blank, clip, edit } = await import('/src/model.ts')
    const sources = Array.from(document.querySelector('#engine').files)
    let p = blank()
    const files = {}
    for (let i = 0; i < sources.length; i++) {
      const asset = await inspect(sources[i])
      console.log(asset.name, asset.frames, asset.width)
      p.assets.push(asset)
      files[asset.id] = sources[i]
      p.clips.push(clip(asset, i * 300))
    }
    p = edit(p, { type: 'ripple', a: 90, b: 150 })
    p.clips.find((c) => c.start === 240).gain = -6
    p.clips.push({ ...clip(undefined, 210), len: 60, text: '컷 너머의 소리' })
    const w = new Worker('/src/export.worker.ts', { type: 'module' })
    w.onerror = (e) => console.error(e.message)
    const handle = await (
      await navigator.storage.getDirectory()
    ).getFileHandle('stream.mp4', { create: true })
    w.onmessage = async ({ data }) => {
      if (data.error) {
        console.error(data.error)
        return
      }
      if (data.progress) {
        if (Math.round(data.progress * 540) % 90 === 1) console.log('processed', data.progress)
        return
      }
      const link = document.createElement('a')
      link.download = 'engine.mp4'
      link.href = URL.createObjectURL(await handle.getFile())
      link.click()
    }
    w.postMessage({ p, files, size: 1080, handle })
  })
  await (await download).saveAs(folder + '/stream.mp4')
  writeFileSync(
    folder + '/stream.json',
    execFileSync(process.execPath, ['scripts/verify.mjs', folder + '/stream.mp4']),
  )
  console.log('PASS · OPFS stream 540 frames')
} finally {
  await browser.close()
}
