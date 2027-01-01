import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { project } from './edit-kit.mjs'
import { createRun } from './mic-fixture.mjs'
const dir = '.loop/evidence/' + (process.env.RUN || 'local') + '/camera-crossfade'
mkdirSync(dir, { recursive: true })
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { maxBuffer: 4000000 })
const sources = ['A', 'B'].map((name, i) => {
  const source = dir + '/' + name + '.mp4'
  const tone = i ? '0|0.125*sin(2*PI*600*t)' : '0.125*sin(2*PI*400*t)|0'
  ff(
    '-i',
    '.loop/media/' + name + '.mp4',
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=' + tone + ':c=stereo:s=48000:d=10',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-t',
    '10',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    source,
  )
  return source
})
function levels(file) {
  const bytes = ff('-i', file, '-ar', '48000', '-ac', '2', '-f', 'f32le', 'pipe:1')
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const level = (sec, ch) => {
    let sum = 0
    for (let i = -480; i < 480; i++) sum += pcm[2 * (Math.round(sec * 48000) + i) + ch] ** 2
    return Math.sqrt(sum / 960)
  }
  const base = [level(0.45, 0), level(3.5, 1)]
  assert.ok(
    base.every((a) => a > 0.08 && a < 0.095),
    JSON.stringify(base),
  )
  const checks = []
  for (const [time, first] of [
    [1, 0],
    [7, 1],
  ]) {
    for (let i = 1; i <= 7; i++) {
      const t = i / 8,
        sec = time + (t - 0.5) * 0.4
      const a = level(sec, first) / base[first],
        b = level(sec, 1 - first) / base[1 - first]
      const error = Math.max(
        Math.abs(a - Math.cos((t * Math.PI) / 2)),
        Math.abs(b - Math.sin((t * Math.PI) / 2)),
      )
      checks.push({ time, t, a, b, error, power: Math.abs(a * a + b * b - 1) })
    }
  }
  const worst = Math.max(...checks.map((c) => c.error)),
    energy = Math.max(...checks.map((c) => c.power))
  assert.ok(worst < 0.04 && energy < 0.075, JSON.stringify({ worst, energy, checks }))
  return { worst, energy, centers: [checks[3], checks[10]] }
}
await project(
  'camera-crossfade',
  async ({ page, click, key, input, shot, jump, render }) => {
    const middle = await createRun(page, click, input, key, jump)
    const open = async () => {
      await key('Shift+u')
      await click('마이크 교차 페이드')
      assert.equal(
        await page
          .getByRole('button', { name: '마이크 교차 페이드', exact: true })
          .getAttribute('aria-pressed'),
        'true',
      )
      assert.equal(await page.locator('.mic-list').count(), 0)
      await page.getByLabel('마이크 교차 페이드 길이').fill('12')
      await page.getByText(/A1 \+ A2.*전환 2곳/).waitFor()
    }
    await open()
    await shot('-options')
    const separate = () => click('두 트랙으로 분리하고 교차 페이드')
    await separate()
    const a = page.locator('.A1 .clip')
    const b = page.locator('.A2 .clip')
    await b.waitFor()
    assert.deepEqual(await a.evaluateAll((nodes) => nodes.map((e) => +e.dataset.start)), [0, 204])
    assert.equal(await b.getAttribute('data-start'), '24')
    await click('실행 취소')
    await b.waitFor({ state: 'hidden' })
    await middle.click()
    await open()
    await separate()
    await b.waitFor()
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await b.waitFor()
    await jump(30)
    await shot()
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const path = dir + '/cut.wav'
    await (await dl).saveAs(path)
    await page.locator('dialog').waitFor({ state: 'hidden' })
    const wav = levels(path)
    const { output, codes } = await render()
    assert.deepEqual(
      codes,
      Array.from({ length: 240 }, (_, f) =>
        f < 30 || f >= 210 ? f : 512 + f + 1 + Math.round((f * 6) / 239),
      ),
    )
    return { wav, aac: levels(output), frames: codes.length }
  },
  sources,
)
