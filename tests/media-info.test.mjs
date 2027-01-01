import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readInfo, frameLabel, codecLabel } from '../src/media-info.ts'
import { blank } from '../src/model.ts'
import { summarize } from '../src/commands.ts'
import { agentInput } from '../src/agent-input.ts'

test('a missing optional field or a still packet cannot invent a frame rate', async () => {
  const failed = async () => {
    throw Error('unavailable')
  }
  const sound = { getCodec: failed, getNumberOfChannels: async () => 2, getSampleRate: async () => NaN }
  const video = { getCodec: async () => 'avc', computeFrameRateMetrics: failed }
  const safe = { bytes: 1000, containerBps: 8000, videoCodec: 'avc', channels: 2 }
  assert.deepEqual(await readInfo(1000, 1, video, sound), safe)
  video.computeFrameRateMetrics = async () => ({
    bestGuessFrameRate: 90000,
    frameRateIsConstant: true,
    probedPacketCount: 1,
  })
  assert.deepEqual(await readInfo(1000, 1, video, sound), safe)
  assert.equal(frameLabel(safe), '')
  assert.equal(codecLabel('avc'), 'H.264')
})

test('distinguishes sampled irregular timing and a constant fractional rate', async () => {
  const video = {
    getCodec: async () => 'hevc',
    computeFrameRateMetrics: async ({ targetPacketCount }) => ({
      averageFrameRate: 23.50497,
      bestGuessFrameRate: 24000 / 1001,
      frameRateIsConstant: false,
      probedPacketCount: targetPacketCount,
    }),
  }
  const info = await readInfo(24000, 12, video, null)
  assert.equal(frameLabel(info), '평균 23.505 fps')
  assert.equal(info.sampledFrames, 256)
  const probe = video.computeFrameRateMetrics
  video.computeFrameRateMetrics = async (opt) => ({ ...(await probe(opt)), frameRateIsConstant: true })
  assert.equal(frameLabel(await readInfo(24000, 12, video, null)), '23.976 fps')
})

test('agent and MCP summarize technical data without file handles or arbitrary nested fields', () => {
  const p = blank()
  p.assets = [
    {
      id: 'a',
      kind: 'video',
      name: 'take',
      width: 1920,
      height: 1080,
      frames: 60,
      hasSound: false,
      sourceTag: 'private',
      info: { bytes: 1032, videoCodec: 'avc', estimatedFps: 60, path: 'private' },
    },
    { id: 'b', name: 'old', kind: 'audio', frames: 120, hasSound: true, width: 0, height: 0 },
  ]
  const project = { ...summarize(p), head: 0, selection: '' }
  assert.ok(!JSON.stringify(project).includes('private'))
  const out = agentInput.parse({ project, prompt: '원본 확인' })
  assert.equal(out.project.assets[0].info.estimatedFps, 60)
  assert.equal(out.project.fps, 30)
  assert.equal(out.project.assets[1].info, undefined)
})
