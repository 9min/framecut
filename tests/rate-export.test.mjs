import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, clip, edit } from '../src/model.ts'
import { pose } from '../src/motion.ts'
import { pictureTime } from '../src/retime.ts'
import { frames } from '../src/media.ts'
import { checkBundleSize, videoBitrate, videoSize } from '../src/language-delivery.ts'
import { viewRequest, describeView } from '../src/view-commands.ts'
import { transport } from '../src/commands.ts'

test('MP4 frame rate stays explicit in chat, API, bitrate and ZIP limits', () => {
  const action = viewRequest('구간 언어별 60fps MP4 일괄 내보내기')
  assert.deepEqual(action, {
    type: 'prepare_export',
    size: 1080,
    format: 'mp4',
    fps: 60,
    useRange: true,
    editions: 'all',
  })
  assert.equal(transport.safeParse(action).success, true)
  assert.equal(transport.safeParse({ ...action, fps: 50 }).success, false)
  assert.match(describeView(action, blank(), 1), /60 fps/)
  assert.equal(videoBitrate(1080), 12000000)
  assert.equal(videoBitrate(1080, 60), 18000000)
  assert.equal(videoSize(90, 720, 60), (3 * 9192000) / 8)
  assert.doesNotThrow(() => checkBundleSize(videoSize(80 * 30, 2160), 1, true))
  assert.throws(() => checkBundleSize(videoSize(80 * 30, 2160, 60), 1, true), /512MiB/)
})

test('60p reverse reads and motion extend through the last half tick before a cut', () => {
  const base = {
    start: 0,
    len: 8,
    offset: 0,
    clock: { duration: 8, lo: 0, hi: 8, from: 100, to: 100, reverse: true },
  }
  for (let k = 0; k < 16; k++) assert.equal(pictureTime(base, k / 2, 0.5), (15 - k) / 2)
  const move = {
    ...base,
    motion: [
      { frame: 0, x: 0, curve: 'linear' },
      { frame: 8, x: 80 },
    ],
  }
  assert.equal(pose(move, 7.5, 0.5).x, 75)
  assert.equal(pose(move, 7).x, 70)
})
test('nested 60p dissolve samples both handles and closes every frame', async () => {
  const p = blank()
  const a = { id: 'a', name: 'camera', kind: 'video', frames: 20, height: 540, width: 960 }
  p.assets = [a]
  const first = { ...clip(a, 0), len: 10 }
  const next = { ...clip(a, 10), len: 10, offset: 10 }
  p.clips = [first, next]
  const pair = edit(p, { type: 'transition', id: first.id, kind: 'dissolve', frames: 4 })
  const nested = edit(pair, { type: 'nest', ids: [first.id, next.id], name: 'crossfade' })
  let opened = 0,
    closed = 0
  const bank = {
    video: async () => ({
      origin: 0,
      video: {
        async *samplesAtTimestamps(times) {
          for (const t of times) {
            assert.ok(t >= 0 && t < 20 / 30)
            opened++
            yield { close: () => closed++ }
          }
        },
      },
    }),
  }
  const seen = []
  for await (const frame of frames(nested, bank, 7, 13, false, 0.5)) {
    seen.push(frame.index)
    frame.close()
  }
  assert.deepEqual(
    seen,
    Array.from({ length: 12 }, (_, i) => 7 + i / 2),
  )
  assert.equal(opened, 12 + 8)
  assert.equal(closed, opened)
})
