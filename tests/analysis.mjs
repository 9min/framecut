import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { project } from './edit-kit.mjs'
const file = '.loop/media/cuts.mp4'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  '.loop/media/A.mp4',
  '-i',
  '.loop/media/B.mp4',
  '-filter_complex',
  "[0:v]trim=end_frame=60,setpts=PTS-STARTPTS,drawbox=x=0:y=0:w=iw:h=ih:c=white:t=fill:enable='eq(n,30)'[a];[1:v]trim=end_frame=75,setpts=PTS-STARTPTS[b];[0:v]trim=end_frame=90,setpts=PTS-STARTPTS[c];[a][b][c]concat=n=3:v=1:a=0,scale=960:540[v]",
  '-map',
  '[v]',
  '-map',
  '0:a',
  '-t',
  '7.5',
  '-c:a',
  'aac',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  file,
])
await project(
  'analysis',
  async ({ page, click, shot }) => {
    const check = page.locator('.review input[type=checkbox]')
    const analyze = async () => {
      await click('변경 미리보기')
      await page.getByRole('button', { name: '한 번에 적용' }).waitFor()
    }
    const start = async () =>
      page.locator('.V1 .clip').evaluateAll((q) => q.map((x) => +x.dataset.start).sort((a, b) => a - b))
    await click('클립 cuts.mp4')
    await click('편집 명령')
    await click('장면 찾기')
    await analyze()
    assert.equal(await check.count(), 2)
    await click('2번 위치 보기')
    await page.waitForSelector('canvas[data-frame="135"]')
    assert.equal(await check.nth(1).isChecked(), true)
    await click('모두 해제')
    assert.ok(await page.getByRole('button', { name: '한 번에 적용' }).isDisabled())
    await click('모두 선택')
    await check.first().uncheck()
    await page.getByText('선택 1 / 2').waitFor()
    await shot()
    await click('한 번에 적용')
    assert.deepEqual(await start(), [0, 135])
    await click('명령 실행 취소')
    assert.deepEqual(await start(), [0])
    await page.getByLabel('장면 처리').selectOption('markers')
    await analyze()
    await click('한 번에 적용')
    assert.equal(await page.locator('.marker').count(), 2)
    assert.deepEqual(await start(), [0])
    await click('명령 실행 취소')
    await click('빠른 명령')
    await page.getByLabel('편집 지시').fill('장면 찾아서 분할')
    await analyze()
    await click('한 번에 적용')
    assert.deepEqual(await start(), [0, 60, 135])
    await click('명령 실행 취소')
    await page
      .getByLabel('편집 지시')
      .fill(
        '선택한 인터뷰에서 0.7초 이상 무음은 앞뒤 0.1초씩 남기고 줄여. 잠긴 트랙은 그대로 두고 먼저 바뀔 부분만 보여줘.',
      )
    await analyze()
    const count = await check.count()
    assert.ok(count >= 6)
    await click('취소')
    assert.deepEqual(await start(), [0])
    return { sceneCuts: [60, 135], flashIgnored: 30, selectedCut: 135, silent: count }
  },
  [file],
)
