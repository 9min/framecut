import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'

const audio = '.loop/media/room-tone.m4a'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=1000:duration=120:sample_rate=48000',
  '-ac',
  '2',
  '-c:a',
  'aac',
  audio,
])
await project(
  'live-ingest',
  async ({ page, click, key, btn, shot, jump }) => {
    let picks = 0
    page.on('filechooser', () => picks++)
    await jump(0)
    await page.locator('.V1 canvas.wave').waitFor()
    await page.evaluate(async () => {
      const path = performance
        .getEntriesByType('resource')
        .find((r) => new URL(r.name).pathname === '/src/playback.ts').name
      const { Monitor } = await import(path)
      const start = Monitor.prototype.play
      window.starts = 0
      Monitor.prototype.play = function (...args) {
        window.starts++
        window.monitor = this
        return start.apply(this, args)
      }
      window.workerJobs = []
      window.Worker = class extends Worker {
        constructor(url, opts) {
          super(url, opts)
          this.task = new URL(url, document.baseURI).pathname.split('/').at(-1)
        }
        postMessage(msg, ...args) {
          if (this.task.startsWith('wave.worker')) window.workerJobs.push(msg.asset.name)
          return super.postMessage(msg, ...args)
        }
      }
    })
    await click('재생')
    const at = async (f) =>
      page.waitForFunction((n) => +document.querySelector('.stage canvas').dataset.frame >= n, f)
    await at(8)
    const prompt = page.waitForEvent('filechooser')
    await key('Control+i')
    const picker = await prompt
    assert.equal(picks, 1)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const busy = async () =>
      (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000
    const t0 = await busy()
    const begin = performance.now()
    await picker.setFiles(['.loop/media/B.mp4', audio, '.loop/media/B.mp4', '.loop/media/B.mp4'])
    await btn('B.mp4 미리보기').nth(2).waitFor()
    const elapsed = performance.now() - begin
    const mainBusy = (await busy()) - t0
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.waitForTimeout(260)
    const info = async () =>
      page.evaluate(() => {
        const { drawn, missed, maxGap, underruns } = window.monitor.stats
        return {
          starts: window.starts,
          drawn,
          missed,
          maxGap,
          underruns,
          playing: window.monitor.running,
          jobs: window.workerJobs,
        }
      })
    const imported = await info()
    console.log('import', { elapsed, mainBusy, imported })
    assert.equal(imported.playing, true)
    assert.deepEqual(imported.jobs, [])
    await key('Control+z')
    await btn('B.mp4 미리보기').first().waitFor({ state: 'hidden' })
    await page.locator('.saved[title="저장됨"]').waitFor()
    await key('Control+Shift+z')
    await btn('B.mp4 미리보기').nth(2).waitFor()
    await at(72)
    const playback = await info()
    assert.deepEqual(playback.jobs, [])
    assert.equal(playback.playing, true)
    assert.equal(playback.starts, 1)
    assert.equal(playback.underruns, 0)
    assert.equal(playback.missed, 0)
    await click('일시 정지')
    await page.getByRole('navigation').getByRole('button', { name: '오디오' }).click()
    await click('room-tone.m4a 타임라인에 추가')
    await page.locator('.A1 canvas.wave').waitFor()
    await click('미디어')
    await btn('B.mp4 타임라인에 추가').nth(1).click()
    await page.locator('.V1 canvas.wave').nth(1).waitFor()
    const jobs = (await info()).jobs
    assert.deepEqual(jobs, ['room-tone.m4a', 'B.mp4'])
    await shot()
    return { elapsed, mainBusy, playback, jobs }
  },
  ['A'],
)
