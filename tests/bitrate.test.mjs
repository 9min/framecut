import test from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../src/model.ts'
import { videoSize, videoBitrate, checkBundleSize } from '../src/language-delivery.ts'
import { describeView, viewRequest } from '../src/view-commands.ts'
import { transport } from '../src/commands.ts'
import { languageZip } from '../src/zip-delivery.ts'

test('custom Mbps uses one validation rule in chat, MCP, size estimates and worker settings', () => {
  const cmd = viewRequest('구간 언어별 29.97fps 8.2Mbps MP4 일괄 내보내기')
  assert.deepEqual(cmd, {
    type: 'prepare_export',
    format: 'mp4',
    size: 1080,
    useRange: true,
    editions: 'all',
    fps: 29.97,
    bitrateMbps: 8.2,
  })
  assert.match(describeView(cmd, blank(), 0), /29\.97 fps · 8\.2 Mbps/)
  assert.equal(viewRequest('8Mbps MP4 내보내기').bitrateMbps, 8)
  assert.equal(viewRequest('8Mbps WAV 내보내기'), undefined)
  assert.equal(viewRequest('20fps 3Mbps MP4 내보내기'), undefined)
  for (const bitrateMbps of [0.5, 3, 8.2, 34.3, 120]) {
    assert.equal(transport.safeParse({ ...cmd, bitrateMbps }).success, true)
    assert.equal(videoBitrate(2160, 60, bitrateMbps), Math.round(bitrateMbps * 1e6))
  }
  for (const bitrateMbps of [0, -1, 0.4, 1.11, 120.1, NaN, Infinity, null, '3']) {
    assert.equal(transport.safeParse({ ...cmd, bitrateMbps }).success, false)
    assert.throws(() => videoBitrate(720, 25, bitrateMbps), /비트레이트/)
    if (typeof bitrateMbps === 'number')
      assert.equal(viewRequest(String(bitrateMbps) + 'Mbps MP4 내보내기'), undefined)
  }
  assert.equal(videoSize(87, 720, 25, 8.2), (2.92 * 8200000 + 2.9 * 192000) / 8)
})
test('ZIP uses the selected bitrate before any file access or encoding', async () => {
  const size = videoSize(60 * 30, 720, 30, 120)
  assert.throws(() => checkBundleSize(size, 1, true), /512MiB/)
  let opens = 0
  await assert.rejects(
    languageZip(
      blank(),
      { a: 0, b: 60 * 30 },
      720,
      ['clean'],
      async () => {
        opens++
        return new ArrayBuffer(1)
      },
      {
        createWritable() {
          opens++
        },
      },
      30,
      120,
    ),
    /512MiB/,
  )
  assert.equal(opens, 0)
})
