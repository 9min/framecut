import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
import { uhdSources } from './uhd-fixture.mjs'
await project(
  'proxy-batch',
  async ({ page, click, btn, shot }) => {
    page.setDefaultTimeout(15000)
    await page.waitForSelector('.saved[title="저장됨"]')
    // Hold the second job at the postMessage boundary so cancel is deterministic.
    await page.evaluate(() => {
      const counters = (window.proxyJobs = { started: [], peak: 0, live: 0 })
      const running = new WeakSet()
      const send = Worker.prototype.postMessage,
        end = Worker.prototype.terminate
      Worker.prototype.postMessage = function (data, ...extra) {
        if (data?.handle && data?.asset) {
          counters.started.push(data.asset.name)
          counters.peak = Math.max(counters.peak, ++counters.live)
          running.add(this)
          if (counters.started.length === 2) return
        }
        return send.call(this, data, ...extra)
      }
      Worker.prototype.terminate = function () {
        if (running.delete(this)) counters.live--
        return end.call(this)
      }
    })
    await click('프록시 관리')
    await btn('3개 프록시 만들기').waitFor()
    await click('선택 해제')
    assert.ok(await btn('0개 프록시 만들기').isDisabled())
    await click('4K만 선택')
    assert.equal(await page.getByLabel('A.mp4 프록시', { exact: true }).isChecked(), false)
    await click('2개 프록시 만들기')
    await page.waitForFunction(() => window.proxyJobs.started.length === 2)
    const panel = page.getByRole('dialog', { name: '프록시 관리' })
    await panel.getByText('변환 중').waitFor()
    const checkLayout = async () =>
      assert.ok(
        await panel.evaluate(
          (d) =>
            d.scrollWidth <= d.clientWidth + 1 &&
            d.scrollLeft === 0 &&
            d.querySelector('.proxy-rows').scrollWidth <= d.querySelector('.proxy-rows').clientWidth + 1,
        ),
      )
    await checkLayout()
    await shot()
    await click('작업 중지')
    await panel.getByText('준비됨 1 / 3').waitFor()
    await click('1개 프록시 만들기')
    await click('편집 계속하기')
    await btn('프록시 사용 중').waitFor()
    await click('프록시 관리')
    await panel.getByText('준비됨 2 / 3').waitFor()
    const jobs = await page.evaluate(() => window.proxyJobs)
    assert.deepEqual(jobs, { started: ['UHD-A.mp4', 'UHD-B.mp4', 'UHD-B.mp4'], live: 0, peak: 1 })
    await checkLayout()
    await shot('-done')
    await page.setViewportSize({ width: 1024, height: 680 })
    await checkLayout()
    await click('편집기로 돌아가기')
    await page.reload()
    await btn('프록시 사용 중').waitFor()
    await click('편집 명령')
    await page.getByLabel('편집 지시').fill('프록시 관리 열기')
    await click('변경 미리보기')
    await click('화면 조작 실행')
    await panel.getByText('준비됨 2 / 3').waitFor()
    await btn('1개 프록시 만들기').waitFor()
    assert.equal(
      await page.getByRole('checkbox', { name: 'UHD-A.mp4 프록시', exact: true }).isDisabled(),
      true,
    )
    await click('편집기로 돌아가기')
    await click('프록시 사용 중')
    await btn('원본 사용 중').waitFor()
    return { jobs, restored: 2, remains: 1, quick: true }
  },
  [...uhdSources(), 'A'],
)
