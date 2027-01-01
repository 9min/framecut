import {
  outputRates,
  outputTiming,
  editTicks,
  videoTicks,
  displayDuration,
  strideTicks,
} from '../src/output-rates.ts'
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
  assert.equal(transport.safeParse({ ...action, fps: 48 }).success, false)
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

test('integer timestamps remain exact across 24-hour edits and fractional frame rates', () => {
  const rates = [
    [24000, 1001],
    [24, 1],
    [25, 1],
    [30000, 1001],
    [30, 1],
    [50, 1],
    [60000, 1001],
    [60, 1],
  ]
  for (const [index, label] of outputRates.entries()) {
    const [num, den] = rates[index]
    const command = viewRequest('구간 ' + label + 'fps MP4 내보내기')
    assert.equal(command.fps, label)
    assert.ok(transport.safeParse(command).success)
    for (const length of [1, 3, 19, 87, 299, 1001, 3600 * 30, 24 * 3600 * 30]) {
      const { ticks, count, step, rate } = outputTiming(label, length)
      assert.equal(ticks * num, den * videoTicks)
      assert.equal(rate, num / den)
      assert.equal(strideTicks(step), ticks)
      assert.equal(count, Math.ceil((length * num) / (30 * den)))
      assert.ok(count * ticks >= length * editTicks && (count - 1) * ticks < length * editTicks)
    }
  }
  assert.equal(displayDuration(videoTicks * 86400), '24:00:00.000')
  assert.equal(displayDuration(videoTicks * 59 + 119999), '00:01:00.000')
  assert.throws(() => outputTiming(23.98, 60))
  assert.throws(() => strideTicks(0))
  assert.equal(viewRequest('48fps MP4 내보내기'), undefined)
})
test('odd-length nested timelines finish without a stray frame across large source offsets', async () => {
  const p = blank()
  const video = { id: 'v', kind: 'video', name: 'cut.mp4', width: 1280, height: 720, frames: 108300 }
  p.assets = [video]
  const cut = { ...clip(video, 0), offset: 108000, len: 300 }
  p.clips = [cut]
  const nested = edit(p, { type: 'nest', ids: [cut.id], name: 'Interviews' })
  const bank = {
    video: async () => ({
      origin: 0,
      video: {
        async *samplesAtTimestamps(stamps) {
          for (const t of stamps) {
            assert.ok(t >= 3600 && t < 3610)
            yield { close() {} }
          }
        },
      },
    }),
  }
  for (const label of outputRates) {
    const { ticks, step, count } = outputTiming(label, 299)
    let n = 0
    for await (const frame of frames(nested, bank, 1, 300, false, step)) {
      assert.equal(frame.index, (editTicks + n * ticks) / editTicks)
      frame.close()
      n++
    }
    assert.equal(n, count)
  }
})
