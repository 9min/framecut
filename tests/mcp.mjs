import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const folder = '.loop/evidence/' + (process.env.RUN || '005')
mkdirSync(folder, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
const client = new Client({ name: 'framecut-test', version: '1.0' })
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text().slice(0, 130))
})
page.on('pageerror', (e) => console.error(e.message))
page.setDefaultTimeout(8000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const dismiss = async () => {
  const panel = page.locator('dialog[open]')
  await panel.waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  assert.equal((await invoke('editor_context')).viewer.panel, undefined)
}
const tools = []
const invoke = async (name, args = {}, expectError = false) => {
  const r = await client.callTool({ name, arguments: args })
  const text = r.content[0].text
  const value = r.isError && text.startsWith('Input validation error:') ? { error: text } : JSON.parse(text)
  assert.equal(!!r.isError, expectError, value.error || 'unexpected response')
  tools.push([name, r.isError ? 'rejected' : 'ok'])
  return value
}
const confirm = async (tool, args, yes = true) => {
  const req = invoke(tool, args, !yes)
  await btn(yes ? '편집 적용' : '거절').click()
  return req
}
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
  console.log((await client.listTools()).tools.map((x) => x.name))
  await invoke('editor_context', {}, true)
  await page.goto('http://127.0.0.1:5180')
  await btn('프로젝트 메뉴').click()
  await btn('새 프로젝트').click()
  await page.locator('input[multiple]').setInputFiles(['.loop/media/A.mp4', '.loop/media/B.mp4'])
  await page.locator('.V1 .clip').nth(1).waitFor()
  const { code } = await invoke('editor_pair')
  await btn('MCP 연결').click()
  await page.getByLabel('일회용 코드').fill(code)
  await btn('이 프로젝트 연결').click()
  await page.locator('.connected').waitFor()
  const ctx = await invoke('editor_context')
  assert.equal(ctx.viewer.playback, null)
  assert.equal(ctx.assets[0].info.videoCodec, 'avc')
  assert.equal(ctx.assets[0].info.estimatedFps, 30)
  assert.equal(ctx.assets[0].info.sampleRate, 48000)
  assert.equal(ctx.assets[0].sourceTag, undefined)
  const { projectId, revision } = ctx
  const scope = { projectId, revision }
  const previousCuts = await invoke('editor_transport', {
    ...scope,
    control: { type: 'track_select', direction: 'backward', lane: 'V1', frame: 300 },
  })
  assert.deepEqual(previousCuts.selectedIds, [ctx.clips[0].id])
  const ahead = await invoke('editor_transport', {
    ...scope,
    control: { type: 'track_select', direction: 'forward', clipId: ctx.clips[1].id },
  })
  assert.deepEqual(ahead.selectedIds, [ctx.clips[1].id])
  await invoke(
    'editor_transport',
    { ...scope, control: { type: 'track_select', direction: 'forward', clipId: ctx.clips[1].id, frame: 0 } },
    true,
  )
  assert.equal((await invoke('editor_context')).head, ctx.head)
  const selection = await invoke('editor_select', { ...scope, ids: ctx.clips.map((x) => x.id) })
  assert.equal(selection.selectedIds.length, 2)
  const blend = { type: 'change', id: ctx.clips[0].id, patch: { blend: 'screen' } }
  const mixdown = await invoke('edit_preview', { ...scope, operations: [blend] })
  assert.match(mixdown.changes[0], /혼합 모드 → 스크린/)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ ...blend, patch: { blend: 'destination-out' } }] },
    true,
  )
  const moveLook = { type: 'sourceColor', asset: ctx.assets[0].id, name: '다큐', moveFrom: ctx.clips[0].id }
  const chain = [
    { type: 'change', id: moveLook.moveFrom, patch: { temperature: 14 } },
    { type: 'saveColorPreset', id: moveLook.moveFrom, name: moveLook.name },
  ]
  const promoted = await invoke('edit_preview', { ...scope, operations: [...chain, moveLook] })
  assert.match(promoted.changes[2], /원본으로 이동/)
  await invoke(
    'edit_preview',
    { ...scope, operations: [...chain, { ...moveLook, asset: ctx.assets[1].id }] },
    true,
  )
  const globalLook = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'saveColorPreset', id: ctx.clips[0].id, name: '자연광' },
      { type: 'sourceColor', asset: ctx.assets[1].id, name: '자연광' },
      { type: 'sourceColor', asset: ctx.assets[1].id, name: null },
    ],
  })
  assert.match(globalLook.changes[1], /없음 → 자연광[\s\S]*원본 사용 컷 1개/)
  assert.match(globalLook.changes[2], /자연광 → 해제/)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ type: 'sourceColor', asset: ctx.assets[0].id, name: '미등록' }] },
    true,
  )
  const palette = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'saveColorPreset', id: ctx.clips[0].id, name: '지중해' },
      { type: 'applyColorPreset', ids: ctx.clips.map((c) => c.id), name: '지중해' },
      { type: 'deleteColorPreset', name: '지중해' },
    ],
  })
  assert.match(palette.changes[1], /지중해 · 영상 2개 · 기존 LUT 유지/)
  assert.match(palette.changes[2], /기존 컷 유지/)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ type: 'applyColorPreset', ids: [ctx.clips[0].id], name: '지중해' }] },
    true,
  )
  const colors = await invoke('editor_analyze', {
    ...scope,
    clipId: ctx.clips[0].id,
    analysis: { type: 'matchColor', frame: 25, reference: 355, mode: 'all', strength: 50 },
  })
  assert.equal(colors.operations[0].type, 'change')
  assert.equal(colors.operations[0].id, ctx.clips[0].id)
  assert.ok(Number.isFinite(colors.operations[0].patch.temperature))
  assert.equal((await invoke('editor_context')).revision, revision)
  await invoke(
    'editor_analyze',
    { ...scope, clipId: ctx.clips[0].id, analysis: { type: 'matchColor', reference: 600 } },
    true,
  )
  const neutral = await invoke('editor_analyze', {
    ...scope,
    clipId: ctx.clips[0].id,
    analysis: { type: 'whiteBalance', frame: 0, x: 4, y: 60.7, size: 1 },
  })
  assert.equal(neutral.operations.length, 1)
  assert.equal(neutral.operations[0].type, 'change')
  assert.ok(Math.abs(neutral.operations[0].patch.temperature + 84) <= 5)
  assert.ok(Math.abs(neutral.operations[0].patch.tint - 48) <= 5)
  assert.equal(neutral.data, undefined)
  await invoke(
    'editor_analyze',
    { ...scope, clipId: ctx.clips[0].id, analysis: { type: 'whiteBalance', frame: 0, x: 90, y: 10 } },
    true,
  )
  const analysis = await invoke('editor_analyze', {
    ...scope,
    clipId: ctx.clips[0].id,
    analysis: { type: 'silence', minimum: 0.7, padding: 0.1 },
  })
  assert.equal(analysis.operations.length, 9)
  assert.ok(analysis.framesAfter < 600)
  assert.equal(analysis.operations[0].type, 'ripple')
  assert.equal((await invoke('editor_context')).frames, 600)
  const beats = await invoke('editor_analyze', {
    ...scope,
    clipId: ctx.clips[0].id,
    analysis: { type: 'beats', every: 2 },
  })
  assert.deepEqual(
    beats.operations.map((op) => op.frame),
    [255, 195, 135, 75, 15],
  )
  assert.ok(beats.operations.every((op) => op.type === 'marker'))
  assert.equal((await invoke('editor_context')).revision, revision)
  await invoke(
    'editor_analyze',
    { ...scope, clipId: ctx.clips[0].id, analysis: { type: 'beats', minimumFrames: 0 } },
    true,
  )
  const shiftMarkers = {
    type: 'editMarkers',
    target: { first: 75, last: 195 },
    mode: { kind: 'shift', frames: 3 },
  }
  const shifted = await invoke('edit_preview', { ...scope, operations: [...beats.operations, shiftMarkers] })
  assert.deepEqual(shifted.result.markers, [15, 78, 138, 198, 255])
  await invoke(
    'edit_preview',
    { ...scope, operations: [...beats.operations, { ...shiftMarkers, mode: { kind: 'shift', frames: 60 } }] },
    true,
  )
  const montage = {
    type: 'montage',
    lane: 'V2',
    sources: [{ asset: ctx.assets[1].id, span: { a: 20, b: 80 } }, { asset: ctx.assets[0].id }],
    repeat: true,
  }
  const musicCut = await invoke('edit_preview', { ...scope, operations: [...beats.operations, montage] })
  assert.deepEqual(
    musicCut.result.clips.filter((c) => c.lane === 'V2').map((c) => [c.start, c.offset, c.len, c.muted]),
    [
      [15, 20, 60, true],
      [75, 0, 60, true],
      [135, 20, 60, true],
      [195, 0, 60, true],
    ],
  )
  await invoke(
    'edit_preview',
    { ...scope, operations: [...beats.operations, { ...montage, lane: 'V1' }] },
    true,
  )
  assert.equal((await invoke('editor_context')).revision, revision)
  const tempo = { ...montage, tempo: { bpm: 120, beats: 4, mark: true }, range: { a: 0, b: 180 } }
  const beatGrid = await invoke('edit_preview', { ...scope, operations: [tempo] })
  assert.deepEqual(beatGrid.result.markers, [0, 60, 120])
  assert.deepEqual(
    beatGrid.result.clips.filter((c) => c.lane === 'V2').map((c) => c.start),
    [0, 60, 120],
  )
  await invoke('edit_preview', { ...scope, operations: [{ ...tempo, tempo: { bpm: 0, beats: 4 } }] }, true)
  const ambiguous = await invoke(
    'editor_analyze',
    { ...scope, clipId: ctx.clips[0].id, analysis: { type: 'cameraSync', camera: 2 } },
    true,
  )
  assert.match(ambiguous.error, /반복/)
  const peak = await invoke('editor_analyze', {
    ...scope,
    clipId: ctx.clips[0].id,
    analysis: { type: 'normalize', targetDb: -6 },
  })
  assert.equal(peak.operations[0].type, 'change')
  assert.equal(peak.operations[0].patch.gain, peak.peak.next)
  assert.ok(Math.abs(peak.peak.db - peak.peak.gain + peak.peak.next + 6) < 0.002)
  assert.equal((await invoke('editor_context')).revision, revision)
  const master = await invoke('editor_loudness', { ...scope, measurement: { targetLufs: -26, ceiling: -2 } })
  assert.ok(master.reading.integrated < 0 && master.reading.truePeak > master.reading.integrated)
  assert.equal(master.operations.length, 1)
  assert.equal(master.operations[0].bus, 'master')
  assert.ok(master.suggestion.peak <= -2 + 1e-7)
  const sample = await invoke('editor_loudness', { ...scope, measurement: { range: { a: 0, b: 30 } } })
  assert.equal(sample.operations.length, 0)
  assert.equal(sample.reading.blocks, 7)
  await invoke('editor_loudness', { ...scope, measurement: { range: { a: 70, b: 10 } } }, true)
  assert.equal((await invoke('editor_context')).revision, revision)
  const gapPreview = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'lift', a: 120, b: 150 },
      { type: 'lift', a: 280, b: 285 },
      { type: 'closeGaps', maxFrames: 10 },
    ],
  })
  assert.equal(gapPreview.framesAfter, 595)
  assert.match(gapPreview.changes[2], /1곳 · 5프레임/)
  assert.equal(gapPreview.result.clips.find((c) => c.offset === 285)?.start, 280)
  await invoke('edit_preview', { ...scope, operations: [{ type: 'closeGaps', frame: 210 }] }, true)
  const nested = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'nest', ids: ctx.clips.map((c) => c.id), name: 'Interview' }],
  })
  assert.match(nested.changes[0], /시퀀스 중첩 · 2개 클립/)
  assert.equal(nested.framesAfter, 600)
  const layer = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'adjustment', a: 30, b: 450, preset: 'mono', opacity: 75 }],
  })
  assert.match(layer.changes[0], /조정 레이어 추가 · V2.*흑백 75%/)
  assert.equal(layer.framesAfter, 600)
  const polygon = [
    { x: 10, y: 90 },
    { x: 50, y: 15 },
    { x: 90, y: 90 },
  ]
  const shape = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'grade', id: ctx.clips[0].id, patch: { polygon, feather: 17 } }],
  })
  assert.match(shape.changes[0], /다각형 마스크 3점/)
  assert.deepEqual(shape.result.clips[0].grade.polygon, polygon)
  const gradient = { kind: 'linear', x1: 50, x2: 50, y1: 0, y2: 75, hold: 10, reverse: true }
  const gradientRequest = (g) => ({
    ...scope,
    operations: [{ type: 'grade', id: ctx.clips[0].id, patch: { gradient: g, polygon } }],
  })
  const ramp = await invoke('edit_preview', gradientRequest(gradient))
  assert.deepEqual(ramp.result.clips[0].grade.gradient, gradient)
  assert.deepEqual(ramp.result.clips[0].grade.polygon, polygon)
  await invoke('edit_preview', gradientRequest({ ...gradient, y2: 0 }), true)
  const gradientKeys = [0, 59].map((frame, i) => ({
    frame,
    x1: 50,
    y1: 10 + i * 25,
    x2: 50,
    y2: 70 + i * 25,
    hold: 0,
  }))
  const keyed = await invoke('edit_preview', gradientRequest({ ...gradient, keys: gradientKeys }))
  assert.deepEqual(keyed.result.clips[0].grade.gradient.keys, gradientKeys)
  await invoke(
    'edit_preview',
    gradientRequest({ ...gradient, keys: [gradientKeys[0], gradientKeys[0]] }),
    true,
  )
  await invoke(
    'edit_preview',
    {
      ...scope,
      operations: [{ type: 'grade', id: ctx.clips[0].id, patch: { polygon: [...polygon, polygon[0]] } }],
    },
    true,
  )
  const sequence = {
    type: 'multicam',
    id: ctx.clips[0].id,
    angles: ctx.clips.map((x) => ({ id: x.asset, delta: 0 })),
    cuts: [
      { frame: 0, camera: 1 },
      { frame: 115, camera: 2 },
    ],
  }
  const flat = await invoke('edit_preview', {
    ...scope,
    operations: [sequence, { type: 'flattenCamera', id: ctx.clips[0].id, scope: 'run' }],
  })
  assert.match(flat.changes[1], /2개 일반 컷/)
  const angle = flat.result.clips.find((c) => c.start === 115)
  assert.equal(angle.asset, ctx.clips[1].asset)
  assert.ok(!angle.rig && !angle.visual)
  const drift = { a: 0, b: 299, change: -6 }
  const aligned = await invoke('edit_preview', {
    ...scope,
    operations: [{ ...sequence, angles: [sequence.angles[0], { ...sequence.angles[1], delta: 2, drift }] }],
  })
  assert.deepEqual(aligned.result.clips.find((c) => c.visual).visual.drift, drift)
  assert.match(aligned.changes[0], /00:00:00:00 2f → 00:00:09:29 -4f/)
  const cameras = await invoke('edit_preview', {
    ...scope,
    operations: [
      sequence,
      { type: 'cameraRoll', id: ctx.clips[0].id, frame: 130, delta: -5 },
      { type: 'cameraReplace', id: ctx.clips[0].id, frame: 120, camera: 1 },
    ],
  })
  assert.match(cameras.changes[1], /전환점 이동.*-5프레임/)
  assert.match(cameras.changes[2], /컷 교체.*1번/)
  await invoke(
    'edit_preview',
    {
      ...scope,
      operations: [sequence, { type: 'cameraRoll', id: ctx.clips[0].id, frame: 130, delta: -115 }],
    },
    true,
  )
  assert.match(cameras.changes[0], /기준 소리 유지 · 2컷/)
  assert.equal(cameras.framesAfter, 600)
  const fixed = await invoke('edit_preview', {
    ...scope,
    operations: [sequence, { type: 'followCameraAudio', id: sequence.id, on: false, camera: 2 }],
  })
  assert.match(fixed.changes[1], /2번 마이크 고정/)
  assert.equal(fixed.result.clips.find((c) => c.id === sequence.id).pinnedMic, sequence.angles[1].id)
  await invoke(
    'edit_preview',
    { ...scope, operations: [sequence, { type: 'followCameraAudio', id: sequence.id, on: true, camera: 2 }] },
    true,
  )
  const dissolve = { type: 'cameraCrossfade', id: sequence.id, frames: 8, curve: 'power' }
  const micOverlap = await invoke('edit_preview', { ...scope, operations: [sequence, dissolve] })
  assert.match(micOverlap.changes[1], /마이크 교차 페이드 1곳/)
  assert.equal(micOverlap.result.clips.filter((c) => c.lane.startsWith('A')).length, 2)
  await invoke('edit_preview', { ...scope, operations: [sequence, { ...dissolve, frames: 31 }] }, true)
  const followMic = await invoke('edit_preview', {
    ...scope,
    operations: [sequence, { type: 'followCameraAudio', id: ctx.clips[0].id, on: true }],
  })
  assert.match(followMic.changes[1], /2컷 · 카메라 따라 소리 전환/)
  assert.equal(followMic.result.clips.filter((c) => c.followAudio).length, 2)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ type: 'followCameraAudio', id: ctx.clips[0].id, on: true }] },
    true,
  )
  const pitch = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'speed', id: ctx.clips[0].id, from: 125, preservePitch: true }],
  })
  assert.match(pitch.changes[0], /음높이 유지/)
  assert.equal(pitch.framesAfter, 540)
  const substitute = {
    type: 'replaceSource',
    id: ctx.clips[0].id,
    asset: ctx.clips[1].asset,
    offset: 97,
    frame: 97,
  }
  const swapped = await invoke('edit_preview', { ...scope, operations: [substitute] })
  assert.equal(swapped.result.clips[0].asset, ctx.clips[1].asset)
  assert.equal(swapped.framesAfter, 600)
  assert.match(swapped.changes[0], /B.mp4.*정렬.*길이와 효과 유지/)
  await invoke('edit_preview', { ...scope, operations: [{ ...substitute, offset: 98 }] }, true)
  const exactLength = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'fitDuration', id: ctx.clips[0].id, frames: 197, reverse: true, preservePitch: true },
    ],
  })
  assert.equal(exactLength.framesAfter, 497)
  assert.equal(exactLength.result.clips[0].clock.from, 30000 / 197)
  assert.match(exactLength.changes[0], /197프레임.*152.2843% · 역재생 · 음높이 유지/)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ type: 'fitDuration', id: ctx.clips[0].id, frames: 197, linked: true }] },
    true,
  )
  const fixedEnd = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'fitDuration', id: ctx.clips[0].id, frames: 163, anchor: 'end' }],
  })
  assert.equal(fixedEnd.result.clips[0].start, 137)
  assert.equal(fixedEnd.framesAfter, 600)
  assert.match(fixedEnd.changes[0], /끝 고정/)
  await invoke(
    'edit_preview',
    {
      ...scope,
      operations: [{ type: 'fitDuration', id: ctx.clips[0].id, frames: 163, anchor: 'end', ripple: true }],
    },
    true,
  )
  const independent = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'speed', id: ctx.clips[0].id, from: 150, linked: false }],
  })
  assert.equal(independent.framesAfter, 500)
  assert.doesNotMatch(independent.changes[0], /연결 클립/)
  const fractional = await invoke('edit_preview', {
    ...scope,
    operations: [{ type: 'speed', id: ctx.clips[0].id, from: 125.5 }],
  })
  assert.equal(fractional.framesAfter, 539)
  const linked = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'sync', lane: 'A1', mode: 'insert', on: true },
      { type: 'place', mode: 'insert', lane: 'V1', frame: 60, asset: ctx.clips[0].asset, offset: 0, len: 15 },
    ],
  })
  assert.match(linked.changes[0], /A1 삽입 동기화 켜기/)
  assert.match(linked.changes[1], /함께 이동 · A1/)
  assert.equal(linked.framesAfter, 615)
  for (const type of ['lift', 'ripple']) {
    const zone = await invoke('edit_preview', {
      ...scope,
      operations: [{ type, a: 30, b: 60, lanes: ['V1'] }],
    })
    assert.equal(zone.framesAfter, type === 'lift' ? 600 : 570)
    assert.match(zone.changes[0], /V1/)
  }
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ type: 'lift', a: 30, b: 60, lanes: ['A2'] }] },
    true,
  )
  assert.equal((await invoke('editor_context')).revision, revision)
  const audio = await invoke('edit_preview', {
    ...scope,
    operations: [
      {
        type: 'volume',
        id: ctx.clips[0].id,
        points: [
          { frame: 0, db: 0 },
          { frame: 30, db: -6 },
        ],
      },
      { type: 'detachAudio', id: ctx.clips[0].id },
    ],
  })
  assert.equal(audio.result.clips[0].muted, true)
  assert.equal(audio.result.clips.at(-1).volume[1].db, -6)
  assert.equal(audio.result.clips.at(-1).lane, 'A1')
  assert.equal(audio.result.clips.at(-1).asset, ctx.clips[0].asset)
  const rows = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'track', lane: 'V3', action: 'add', name: '오버레이' },
      { type: 'change', id: ctx.clips[0].id, patch: { lane: 'V3' } },
      { type: 'track', lane: 'A2', action: 'add' },
      { type: 'mixer', bus: 'A2', patch: { gain: -6 } },
    ],
  })
  assert.equal(rows.result.tracks.names.V3, '오버레이')
  assert.equal(rows.result.clips[0].lane, 'V3')
  assert.equal(rows.result.mixer.A2.gain, -6)
  assert.deepEqual((await invoke('editor_context')).tracks.order, ['V1', 'A1'])
  const batch = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'group', ids: selection.selectedIds },
      { type: 'speed', id: ctx.clips[0].id, from: 200, reverse: true },
      { type: 'transition', id: ctx.clips[0].id, kind: 'dissolve', frames: 20 },
    ],
  })
  assert.equal(batch.framesAfter, 450)
  assert.equal(batch.result.clips[0].exit.frames, 20)
  await invoke('editor_seek', { ...scope, frame: 210, select: ctx.clips[1].id })
  await page.waitForSelector('canvas[data-frame="210"]')
  const command = (control) => invoke('editor_transport', { ...scope, control })
  await command({ type: 'open_panel', name: 'markerList' })
  await page.locator('dialog .mark-empty').waitFor()
  await dismiss()
  await command({ type: 'open_panel', name: 'montage' })
  await page.locator('dialog .montage').waitFor()
  await dismiss()
  assert.deepEqual((await command({ type: 'mark_range', source: 'clip' })).range, { a: 0, b: 300 })
  assert.equal((await command({ type: 'jump', to: 'out' })).frame, 300)
  assert.equal((await command({ type: 'jump', to: 'previousPoint' })).frame, 0)
  assert.deepEqual((await command({ type: 'mark_range', source: 'selection' })).range, { a: 300, b: 600 })
  await invoke('editor_transport', { ...scope, control: { type: 'jump', to: 'nextMarker' } }, true)
  await command({ type: 'clear_range' })
  await command({ type: 'seek', frame: 210 })
  await page.waitForSelector('canvas[data-frame="210"]')
  let picked = 0
  page.on('filechooser', () => picked++)
  const recent = await command({ type: 'prepare_project', action: 'find', title: '영상 편집' })
  assert.deepEqual(recent, { awaitingSelection: true, reconnectAfterSwitch: true })
  assert.equal(await page.getByLabel('최근 프로젝트 검색').inputValue(), '영상 편집')
  await dismiss()
  const copy = await command({ type: 'prepare_project', action: 'duplicate', title: '미리보기용' })
  assert.deepEqual(copy, recent)
  await page.locator('dialog[open]').waitFor()
  const blocked = await invoke(
    'editor_transport',
    { ...scope, control: { type: 'prepare_sample', sample: 'studio' } },
    true,
  )
  assert.match(blocked.error, /열려 있는 창/)
  assert.equal(await page.getByLabel('새 프로젝트 이름').inputValue(), '미리보기용')
  await dismiss()
  assert.equal((await invoke('editor_context')).projectId, scope.projectId)
  const archive = await command({ type: 'prepare_project', action: 'archive' })
  assert.deepEqual(archive, recent)
  await btn('타임라인만 백업').waitFor()
  await dismiss()
  const practice = await command({ type: 'prepare_sample', sample: 'studio' })
  assert.equal(practice.awaitingSelection, true)
  await btn('멀티캠 실습 열기').waitFor()
  await dismiss()
  assert.equal((await invoke('editor_context')).projectId, scope.projectId)
  const awaiting = await command({ type: 'prepare_import', destination: 'media' })
  assert.equal(awaiting.awaitingSelection, true)
  assert.equal(awaiting.destination, 'media')
  await btn('파일 선택').waitFor()
  assert.equal(picked, 0)
  await dismiss()
  const invalidPath = await invoke(
    'editor_transport',
    { ...scope, control: { type: 'prepare_import', destination: 'media', path: '/not-a-user-selection' } },
    true,
  )
  assert.match(invalidPath.error, /path/)
  assert.equal((await invoke('editor_context')).revision, revision)
  await command({ type: 'seek', frame: 175 })
  await page.locator('.stage canvas[data-frame="175"]').waitFor()
  await command({ type: 'seek', frame: 210 })
  await page.locator('.stage canvas[data-frame="210"]').waitFor()
  await command({ type: 'zoom', factor: 2 })
  await page.waitForFunction(
    () =>
      Math.abs(Math.exp(Number(document.querySelector('[aria-label="타임라인 확대"]').value)) - 2) < 0.001,
  )
  assert.equal((await invoke('editor_context')).viewer.zoom, 2)
  await command({ type: 'zoom', factor: 1 })
  const languages = await invoke('edit_preview', {
    ...scope,
    operations: [
      { type: 'caption', text: '한글', a: 30, b: 60 },
      { type: 'captionTrack', lane: 'T1', action: 'duplicate', name: 'English' },
      { type: 'caption', lane: 'T2', text: 'Credits', a: 90, b: 120 },
      { type: 'captionTrack', lane: 'T1', action: 'solo' },
    ],
  })
  assert.deepEqual(
    languages.result.clips.filter((c) => c.lane === 'T2').map((c) => c.text),
    ['한글', 'Credits'],
  )
  assert.equal(languages.result.tracks.names.T2, 'English')
  assert.equal(languages.result.tracks.target, 'T1')
  const patched = await invoke('edit_preview', {
    ...scope,
    operations: [
      {
        type: 'place',
        mode: 'insert',
        frame: 30,
        len: 60,
        asset: ctx.clips[1].asset,
        lane: 'V1',
        audio: 'A1',
      },
    ],
  })
  const placements = patched.result.clips.filter((c) => c.start === 30)
  assert.equal(placements.length, 2)
  assert.ok(placements[0].group && placements[0].group === placements[1].group)
  assert.equal(patched.framesAfter, 660)
  const fourPoint = {
    type: 'place',
    mode: 'overwrite',
    asset: ctx.clips[1].asset,
    lane: 'V1',
    audio: 'A1',
    frame: 60,
    offset: 30,
    len: 120,
    fit: { method: 'speed', end: 150, preservePitch: true },
  }
  const fitted = await invoke('edit_preview', { ...scope, operations: [fourPoint] })
  assert.match(fitted.changes[0], /133.3333% · 음높이 유지/)
  assert.equal(fitted.framesAfter, 600)
  assert.equal(fitted.result.clips[0].len, 90)
  assert.ok(fitted.result.clips[0].clock.preservePitch)
  assert.deepEqual(fitted.result.clips[0].clock, fitted.result.clips[1].clock)
  await invoke(
    'edit_preview',
    { ...scope, operations: [{ ...fourPoint, fit: { method: 'speed', end: 65 } }] },
    true,
  )
  const temp = await invoke('edit_preview', {
    ...scope,
    operations: [
      {
        type: 'change',
        id: ctx.clips[0].id,
        patch: { brightness: 72, temperature: 45, tint: -5, exposure: 0.7, shadows: 11, highlights: -21 },
      },
      { type: 'pasteAttributes', sourceId: ctx.clips[0].id, ids: [ctx.clips[1].id], fields: ['color'] },
    ],
  })
  assert.equal(temp.result.clips[1].brightness, 72)
  assert.equal(temp.result.clips[1].temperature, 45)
  assert.equal(temp.result.clips[1].exposure, 0.7)
  assert.match(temp.changes[0], /색온도 → 45/)
  assert.match(temp.changes[0], /노출\(EV\) → 0.7/)
  await command({ type: 'guides', on: true })
  await command({ type: 'snap', on: false })
  await page.locator('[aria-label="안전 영역 (H)"].active').waitFor()
  await page.locator('[aria-label="스냅 (N)"]:not(.active)').waitFor()
  const view = (await invoke('editor_context')).viewer
  assert.ok(view.guides && !view.snap)
  await command({ type: 'guides', on: false })
  await command({ type: 'snap', on: true })
  const asset = ctx.clips[0].asset
  await invoke(
    'editor_transport',
    { ...scope, control: { type: 'open_source', asset, span: { a: 30, b: 302 } } },
    true,
  )
  await command({ type: 'open_source', asset, span: { a: 30, b: 90 } })
  assert.equal(await page.getByLabel('원본 시작 프레임').inputValue(), '30')
  assert.equal(await page.getByLabel('원본 끝 프레임').inputValue(), '90')
  await btn('닫기').click()
  await invoke(
    'editor_transport',
    { ...scope, control: { type: 'open_source', asset, colorFrame: 300 } },
    true,
  )
  await command({ type: 'open_source', asset, colorFrame: 59 })
  const panel = page.getByRole('dialog', { name: '원본 색 보정', exact: true })
  await panel.getByText('원본 · 00:00:01:29').waitFor()
  assert.equal(await panel.getByLabel('원본 보정 위치').inputValue(), '59')
  await panel.getByRole('button', { name: '닫기', exact: true }).click()
  assert.equal(await page.getByLabel('원본 시작 프레임').inputValue(), '30')
  assert.equal(await page.getByLabel('원본 끝 프레임').inputValue(), '90')
  await btn('닫기').click()
  const match = await command({ type: 'match_frame', frame: 124, clipId: ctx.clips[0].id })
  assert.equal(match.sourceFrame, 124)
  assert.equal(match.asset, asset)
  assert.equal(await page.getByLabel('원본 탐색').inputValue(), '124')
  assert.equal(await page.getByLabel('원본 시작 프레임').inputValue(), '30')
  await btn('닫기').click()
  await invoke(
    'editor_transport',
    { ...scope, control: { type: 'match_frame', frame: 301, clipId: ctx.clips[0].id } },
    true,
  )
  const where = await command({ type: 'find_source', asset, sourceFrame: 124 })
  assert.equal(where.total, 1)
  assert.equal(where.uses[0].clipId, ctx.clips[0].id)
  assert.deepEqual([where.uses[0].a, where.uses[0].b], [124, 125])
  const afterSource = await invoke('editor_context')
  assert.deepEqual(afterSource.viewer.sourceMarks[asset], { a: 30, b: 90 })
  assert.equal(afterSource.revision, revision)
  for (const [name, label] of [
    ['gaps', '빈 구간 닫기'],
    ['colorPresets', '프리셋 파일 가져오기'],
    ['whiteBalance', '색 맞추기'],
    ['mixer', '믹서 재생'],
    ['proxy', '편집기로 돌아가기'],
    ['queue', '대기열 정지'],
    ['tracks', '영상 트랙 추가'],
    ['exchange', 'OTIO 컷 목록 저장'],
  ]) {
    await command({ type: 'open_panel', name })
    await btn(label).waitFor()
    if (name === 'queue') await btn('대기열 정지').click()
    await btn('닫기').click()
  }
  const transcribe = await command({ type: 'transcribe' })
  assert.equal(transcribe.awaitingSelection, true)
  await btn('이 기기에서 음성 인식').waitFor()
  await btn('닫기').click()
  await command({ type: 'range', a: 30, b: 210 })
  await page.locator('.region').waitFor()
  assert.deepEqual((await invoke('editor_context')).viewer.range, { a: 30, b: 210 })
  await invoke('editor_transport', { ...scope, control: { type: 'range', a: 3, b: 700 } }, true)
  await invoke('editor_transport', { ...scope, control: { type: 'preview_rate', fps: 90 } }, true)
  await command({ type: 'scopes', mode: 'parade' })
  await page.locator('.video-scopes time[data-frame-index]').waitFor()
  const scopes = (await invoke('editor_context')).viewer.scopes
  assert.equal(scopes.mode, 'parade')
  assert.equal(scopes.reading.samples, 256 * 144)
  assert.ok(scopes.reading.max > scopes.reading.min)
  assert.equal(scopes.reading.pixels, undefined)
  await command({ type: 'scopes', mode: 'off' })
  assert.equal((await invoke('editor_context')).viewer.scopes, null)
  await command({ type: 'comparison', action: 'capture' })
  await page.locator('.reference-view.vertical').waitFor()
  await command({ type: 'comparison', action: 'layout', layout: 'horizontal', position: 28, swap: true })
  await page.locator('.reference-view.horizontal.swap').waitFor()
  const reference = (await invoke('editor_context')).viewer.comparison
  assert.equal(reference.position, 28)
  assert.equal(reference.layout, 'horizontal')
  assert.equal(reference.image, undefined)
  await command({ type: 'comparison', action: 'close' })
  assert.equal((await invoke('editor_context')).viewer.comparison, null)
  await invoke(
    'editor_transport',
    { ...scope, control: { type: 'comparison', action: 'capture', position: 101 } },
    true,
  )
  await command({ type: 'preview_color', on: false })
  await btn('미리보기 색 보정 다시 켜기').waitFor()
  assert.equal((await invoke('editor_context')).viewer.previewColor, false)
  await command({ type: 'preview_color', on: true })
  assert.equal((await invoke('editor_context')).viewer.previewColor, true)
  await command({ type: 'preview_rate', fps: 60 })
  assert.equal((await invoke('editor_context')).viewer.previewRate, 60)
  await command({ type: 'quality', size: 540 })
  await page.waitForFunction(() => document.querySelector('.stage canvas').height === 540)
  await command({ type: 'range', a: 3, b: 25 })
  await command({ type: 'preview_render_range', action: 'build' })
  await page.waitForSelector('[data-cache="ready"]', { timeout: 18000 })
  const cached = (await invoke('editor_context')).viewer.renderedRange
  assert.deepEqual([cached.a, cached.b, cached.fps, cached.size, cached.state], [3, 25, 60, 540, 'ready'])
  assert.ok(cached.bytes > 0 && !('file' in cached))
  await command({ type: 'preview_render_range', action: 'clear' })
  assert.equal((await invoke('editor_context')).viewer.renderedRange, undefined)
  await command({ type: 'clear_range' })
  await command({ type: 'play' })
  await btn('일시 정지').waitFor()
  await page.waitForFunction(() => window.__fcStats().drawn >= 3)
  const during = await invoke('editor_context')
  assert.equal(during.viewer.playing, true)
  assert.equal(during.viewer.playback.resolution, 540)
  assert.equal(during.viewer.playback.rate, 60)
  assert.ok(Number.isInteger(during.head))
  assert.ok(during.viewer.playback.drawn >= 3)
  assert.equal(during.viewer.playback.frames, undefined)
  assert.equal(during.revision, revision)
  await command({ type: 'range', a: 30, b: 60 })
  await command({ type: 'repeat', on: true })
  await page.waitForFunction(() => window.__fcStats().handoffs >= 1)
  await command({ type: 'range', a: 80, b: 81 })
  await page.waitForFunction(
    () => window.__fcStats().handoffs >= 2 && document.querySelector('.stage canvas').dataset.frame === '80',
  )
  await command({ type: 'clear_range' })
  await page.waitForFunction(() => window.__fcStats().handoffs >= 3)
  await command({ type: 'repeat', on: false })
  await page.waitForFunction(() => window.__fcStats().handoffs >= 4)
  const resumed = await invoke('editor_context')
  assert.equal(resumed.viewer.playing, true)
  assert.equal(resumed.revision, revision)
  assert.ok(resumed.viewer.playback.drawn > during.viewer.playback.drawn)
  await command({ type: 'pause' })
  await btn('재생').waitFor()
  await command({ type: 'seek', frame: 160 })
  await command({ type: 'play', speed: -2 })
  await page.waitForFunction(() => Number(document.querySelector('.stage canvas').dataset.frame) < 150)
  const scanning = await invoke('editor_context')
  assert.equal(scanning.viewer.speed, -2)
  assert.equal(scanning.viewer.playback, null)
  assert.equal(scanning.revision, revision)
  await command({ type: 'play', speed: 4 })
  await page.waitForFunction(
    (n) => Number(document.querySelector('.stage canvas').dataset.frame) > n + 3,
    scanning.head,
  )
  assert.equal((await invoke('editor_context')).viewer.speed, 4)
  await command({ type: 'pause' })
  assert.equal((await invoke('editor_context')).viewer.speed, 0)
  await invoke('editor_transport', { ...scope, control: { type: 'play', speed: -3 } }, true)
  await command({ type: 'seek', frame: resumed.head })
  const operations = [
    { type: 'ripple', a: 90, b: 150 },
    { type: 'caption', a: 210, b: 270, text: '컷 너머의 소리' },
    { type: 'change', id: ctx.clips[1].id, patch: { gain: -6 } },
  ]
  const preview = await invoke('edit_preview', { ...scope, operations })
  assert.equal(preview.framesAfter, 540)
  assert.equal((await invoke('editor_context')).frames, 600)
  const apply = { ...scope, previewId: preview.previewId, requestId: 'test-1' }
  await confirm('edit_apply', apply, false)
  assert.equal((await invoke('editor_context')).frames, 600)
  const req = invoke('edit_apply', apply)
  await btn('편집 적용').waitFor()
  await page.screenshot({ path: folder + '/approval.png' })
  await btn('편집 적용').click()
  const result = await req
  assert.equal(result.frames, 540)
  assert.deepEqual(await invoke('edit_apply', apply), result)
  await invoke('edit_preview', { ...scope, operations }, true)
  const back = await confirm('history_undo', { projectId, revision: result.revision, requestId: 'test-2' })
  assert.equal(back.frames, 600)
  const again = await confirm('history_redo', { projectId, revision: back.revision, requestId: 'test-3' })
  assert.equal(again.frames, 540)
  await invoke(
    'editor_transport',
    {
      projectId,
      revision: again.revision,
      control: { type: 'prepare_export', size: 1080, useRange: false, format: 'png', checkAudio: true },
    },
    true,
  )
  for (const editions of [['T8'], ['T1', 'T1']]) {
    await invoke(
      'editor_transport',
      {
        projectId,
        revision: again.revision,
        control: { type: 'prepare_export', size: 1080, useRange: false, editions },
      },
      true,
    )
  }
  const inspectCaptions = { type: 'review_captions', lane: 'T1', maxWidth: 5 }
  const audit = await invoke('editor_transport', {
    projectId,
    revision: again.revision,
    control: inspectCaptions,
  })
  assert.equal(audit.flagged, 1)
  assert.deepEqual(audit.rows[0].codes, ['width'])
  assert.equal(audit.rows[0].suggestion, '컷 너머의\n소리')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  const openReview = await invoke('editor_transport', {
    projectId,
    revision: again.revision,
    control: { ...inspectCaptions, show: true },
  })
  assert.equal(openReview.awaitingSelection, true)
  await btn('줄바꿈 적용').waitFor()
  await dismiss()
  assert.equal((await invoke('editor_context')).revision, again.revision)
  for (const control of [
    { type: 'prepare_export', format: 'mp4', size: 720, useRange: false, inspectFrame: 0 },
    { type: 'prepare_export', format: 'mp4', size: 720, useRange: false, inspectFrame: 9999999 },
    { type: 'prepare_export', format: 'wav', size: 720, useRange: false, inspectFrame: 2 },
    { type: 'prepare_export', format: 'mp4', size: 1080, useRange: false, bitrateMbps: 121 },
    { type: 'prepare_export', format: 'wav', size: 1080, useRange: false, bitrateMbps: 8 },
    { type: 'prepare_export', format: 'mp4', size: 1080, useRange: false, fps: 90 },
    { type: 'prepare_export', format: 'wav', size: 1080, useRange: false, fps: 60 },
  ])
    await invoke('editor_transport', { projectId, revision: again.revision, control }, true)
  const film = await invoke('editor_transport', {
    projectId,
    revision: again.revision,
    control: {
      type: 'prepare_export',
      format: 'mp4',
      size: 720,
      useRange: false,
      fps: 23.976,
      inspectFrame: 3,
      bitrateMbps: 5.3,
    },
  })
  assert.equal(film.awaitingSave, true)
  await page.locator('.check-canvas canvas[data-output="3"]').waitFor()
  assert.equal(await page.getByLabel('출력 프레임 속도').inputValue(), '23.976')
  assert.equal(await page.getByLabel('영상 목표 비트레이트').inputValue(), '5.3')
  assert.equal((await invoke('editor_context')).viewer.renderQueue, undefined)
  await btn('대기열에 추가').click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  const queued = (await invoke('editor_context')).viewer.renderQueue
  assert.deepEqual(queued, {
    paused: true,
    jobs: [{ id: 1, status: 'waiting', progress: 0, revision: again.revision }],
  })
  const lookAt = (frame, reject = false) =>
    invoke(
      'editor_transport',
      {
        projectId,
        revision: again.revision,
        control: { type: 'preview_render', job: 1, frame },
      },
      reject,
    )
  await lookAt(3, true)
  await btn('렌더 대기열').click()
  await btn('대기열 재개').click()
  await btn('1번 결과 확인').waitFor({ timeout: 40000 })
  await dismiss()
  const completed = (await invoke('editor_context')).viewer.renderQueue.jobs[0]
  assert.equal(completed.movie.fps, 23.976)
  assert.ok(completed.movie.frames >= 3)
  assert.equal(completed.file, undefined)
  await lookAt(completed.movie.frames + 1, true)
  assert.equal((await lookAt(3)).awaitingSelection, true)
  await btn('출력 재생').waitFor()
  await page.waitForFunction(() => {
    const v = document.querySelector('.proof-screen video')
    return v?.paused && !v.seeking && v.currentTime > 0.09 && v.currentTime < 0.12
  })
  assert.equal(await page.getByLabel('출력 결과 위치').inputValue(), '3')
  await btn('대기열').click()
  await btn('1번 삭제').click()
  await btn('지우기').click()
  await dismiss()
  const bundle = await invoke('editor_transport', {
    projectId,
    revision: again.revision,
    control: { type: 'prepare_export', size: 1080, fps: 60, useRange: false, editions: ['T1', 'clean'] },
  })
  assert.equal(bundle.awaitingSave, true)
  await btn('ZIP으로 저장 · 영상 2개').waitFor()
  assert.equal(await page.getByLabel('출력 프레임 속도').inputValue(), '60')
  assert.ok(await page.getByLabel('T1 출력').isChecked())
  assert.ok(await page.getByLabel('현재 자막 제외 · MP4').isChecked())
  await dismiss()
  const delivery = await invoke('editor_transport', {
    projectId,
    revision: again.revision,
    control: { type: 'prepare_export', size: 1080, useRange: false, checkAudio: true },
  })
  assert.ok(delivery.awaitingSave)
  assert.ok(await page.getByLabel('출력 후 음량 검수').isChecked())
  const d = page.waitForEvent('download', { timeout: 35000 })
  await btn('MP4로 저장').click()
  await (await d).saveAs(folder + '/mcp.mp4')
  writeFileSync(folder + '/mcp.json', execFileSync('node', ['scripts/verify.mjs', folder + '/mcp.mp4']))
  await page.locator('[data-output="peak"]').waitFor()
  const checked = (await invoke('editor_context')).viewer.outputAudio
  assert.ok(
    checked.hasAudio && Number.isFinite(checked.truePeak) && Number.isFinite(checked.before.integrated),
  )
  assert.equal(checked.frames, 540)
  assert.equal(checked.format, 'mp4')
  assert.equal(checked.name, undefined)
  await btn('편집기로 돌아가기').click()
  await btn('A.mp4 미리보기').click()
  await page.getByLabel('대상 트랙').selectOption('A1')
  await btn('트랙 끝에 추가').click()
  await page.locator('.A1 .clip').waitFor()
  const updated = await invoke('editor_context')
  assert.equal(updated.viewer.outputAudio, undefined)
  const target = updated.clips.find((c) => c.lane === 'A1')
  const syncId = updated.clips.find((c) => c.lane === 'V1' && c.asset === target.asset && c.start === 0).id
  const eq = { lowCut: 80, low: -2, mid: 3, frequency: 2800, q: 0.9, high: 1, bypass: false }
  const eqPlan = (patch) => ({
    projectId,
    revision: updated.revision,
    operations: [{ type: 'change', id: target.id, patch: { eq: patch } }],
  })
  const eqResult = await invoke('edit_preview', eqPlan(eq))
  assert.deepEqual(eqResult.result.clips.find((c) => c.id === target.id).eq, eq)
  await invoke('edit_preview', eqPlan({ ...eq, q: 0 }), true)
  const routedAudio = await invoke('edit_preview', {
    projectId,
    revision: updated.revision,
    operations: [{ type: 'change', id: target.id, patch: { audioChannels: 'right' } }],
  })
  assert.equal(routedAudio.result.clips.find((c) => c.id === target.id).audioChannels, 'right')
  await invoke(
    'edit_preview',
    {
      projectId,
      revision: updated.revision,
      operations: [{ type: 'change', id: target.id, patch: { audioChannels: 'unknown' } }],
    },
    true,
  )
  const overlap = await invoke('edit_preview', {
    projectId,
    revision: updated.revision,
    operations: [
      {
        type: 'move',
        ids: [target.id],
        delta: updated.clips.find((c) => c.id === syncId).len - 15 - target.start,
      },
      { type: 'audioCrossfade', ids: [target.id, syncId], curve: 'power' },
    ],
  })
  assert.equal(overlap.result.clips.find((c) => c.id === target.id).fadeIn.curve, 'power')
  const outgoing = overlap.result.clips.find((c) => c.id === syncId).fadeOut
  assert.equal(outgoing.b - outgoing.a, 15)
  assert.equal((await invoke('editor_context')).revision, updated.revision)
  const pair = await invoke('edit_preview', {
    projectId,
    revision: updated.revision,
    operations: [
      { type: 'change', id: syncId, patch: { muted: true } },
      { type: 'pairAudio', id: syncId, audioId: target.id, mode: 'move' },
      { type: 'pairAudio', id: syncId, audioId: target.id, mode: 'link' },
    ],
  })
  assert.equal(pair.result.clips.find((c) => c.id === target.id).start, 30)
  assert.match(pair.changes[1], /\+30프레임/)
  assert.ok(pair.result.clips.find((c) => c.id === syncId).group)
  const duck = await invoke('editor_analyze', {
    projectId,
    revision: updated.revision,
    clipId: target.id,
    analysis: { type: 'duck', lane: 'V1', reductionDb: 9 },
  })
  // The source monitor kept the 30..90 edit from open_source above.
  assert.deepEqual([target.offset, target.len], [30, 60])
  assert.deepEqual(duck.duckRegions, [
    { a: 15, b: 17 },
    { a: 45, b: 47 },
  ])
  assert.ok(
    duck.operations[0].points.every((k) => k.frame >= target.start && k.frame < target.start + target.len),
  )
  assert.equal(duck.operations[0].type, 'volume')
  assert.ok(duck.operations[0].points.some((k) => k.db === -9))
  const speech = updated.clips.find((c) => c.lane === 'T1' && c.start === 210)
  const music = updated.clips.find(
    (c) => c.lane === 'V1' && c.start <= speech.start && c.start + c.len > speech.start,
  )
  const timing = await invoke('editor_analyze', {
    projectId,
    revision: updated.revision,
    clipId: music.id,
    analysis: { type: 'duck', lane: 'T1', reductionDb: 10 },
  })
  assert.deepEqual(timing.duckRegions, [
    { a: speech.start, b: Math.min(speech.start + speech.len, music.start + music.len) },
  ])
  assert.equal(timing.operations[0].id, music.id)
  assert.ok(timing.operations[0].points.some((k) => k.db === -10))
  assert.equal((await invoke('editor_context')).revision, updated.revision)
  const wrap = await invoke('edit_preview', {
    projectId,
    revision: updated.revision,
    operations: [{ type: 'nest', ids: [music.id], name: '현장음' }],
  })
  await confirm('edit_apply', {
    projectId,
    revision: updated.revision,
    previewId: wrap.previewId,
    requestId: 'test-group',
  })
  const grouped = await invoke('editor_context')
  const entry = grouped.clips.find((x) => x.sequence && x.text === '현장음')
  assert.ok(entry)
  const part = {
    type: 'placeSequence',
    sequence: entry.sequence,
    frame: grouped.frames,
    lane: 'V1',
    mode: 'insert',
    range: { a: 1, b: 13 },
  }
  const manageEntry = { type: 'manageSequence', sequence: entry.sequence }
  const binOps = await invoke('edit_preview', {
    projectId,
    revision: grouped.revision,
    operations: [
      { ...manageEntry, action: 'rename', name: '현장 믹스' },
      { ...manageEntry, action: 'duplicate', name: '믹스 대안' },
    ],
  })
  assert.equal(binOps.result.clips.find((c) => c.id === entry.id).text, '현장 믹스')
  assert.equal(binOps.result.sequences.length, grouped.sequences.length + 1)
  await invoke(
    'edit_preview',
    { projectId, revision: grouped.revision, operations: [{ ...manageEntry, action: 'deleteUnused' }] },
    true,
  )
  const fitInstance = { type: 'fitSequence', id: entry.id, shift: true }
  const fittedInstance = await invoke('edit_preview', {
    projectId,
    revision: grouped.revision,
    operations: [{ type: 'change', id: entry.id, patch: { len: entry.len - 6 } }, fitInstance],
  })
  assert.match(fittedInstance.changes[1], /내용 끝.*\+6프레임/)
  assert.equal(fittedInstance.result.clips.find((x) => x.id === entry.id).len, entry.len)
  await invoke('edit_preview', { projectId, revision: grouped.revision, operations: [fitInstance] }, true)
  const subrange = await invoke('edit_preview', { projectId, revision: grouped.revision, operations: [part] })
  assert.match(subrange.changes[0], /원본.*삽입/)
  assert.equal(subrange.framesAfter, grouped.frames + 12)
  assert.equal(subrange.result.clips.find((c) => c.start === grouped.frames && c.lane === 'V1').offset, 1)
  await invoke(
    'edit_preview',
    { projectId, revision: grouped.revision, operations: [{ ...part, range: { a: 3, b: 3 } }] },
    true,
  )
  await invoke(
    'edit_preview',
    {
      projectId,
      revision: grouped.revision,
      operations: [{ type: 'fade', id: entry.id, side: 'in', frames: 9, curve: 'unsupported' }],
    },
    true,
  )
  const envelope = await invoke('edit_preview', {
    projectId,
    revision: grouped.revision,
    operations: [
      { type: 'fade', id: entry.id, side: 'in', frames: 9, curve: 'power' },
      { type: 'volume', id: entry.id, points: [{ frame: entry.start + 1, db: -4.5 }] },
    ],
  })
  await confirm('edit_apply', {
    projectId,
    revision: grouped.revision,
    previewId: envelope.previewId,
    requestId: 'test-levels',
  })
  const audible = await invoke('editor_context')
  const withLevels = audible.clips.find((x) => x.id === entry.id)
  assert.deepEqual(withLevels.volume, [{ frame: 1, db: -4.5 }])
  assert.deepEqual(withLevels.fadeIn, { a: 0, b: 9, curve: 'power' })
  assert.equal(audible.frames, updated.frames)
  const unpack = await invoke('edit_preview', {
    projectId,
    revision: audible.revision,
    operations: [{ type: 'expandSequence', id: entry.id }],
  })
  assert.match(unpack.changes[0], /시퀀스 펼치기 · 현장음 · 1개 클립/)
  await confirm('edit_apply', {
    projectId,
    revision: audible.revision,
    previewId: unpack.previewId,
    requestId: 'test-unpack',
  })
  const expanded = await invoke('editor_context')
  assert.equal(expanded.frames, audible.frames)
  assert.ok(!expanded.clips.some((x) => x.id === entry.id))
  assert.ok(expanded.sequences.some((s) => s.id === entry.sequence))
  const restored = expanded.clips.find((x) => x.lane === music.lane && x.start === music.start)
  assert.equal(restored.asset, music.asset)
  assert.deepEqual(restored.fadeIn, { a: music.offset, b: music.offset + 9, curve: 'power' })
  assert.ok(restored.volume.every((k) => k.db === -4.5))
  const note = await invoke('edit_preview', {
    projectId,
    revision: expanded.revision,
    operations: [{ type: 'addNote', frame: 2, kind: 'sound', text: '세 번째 프레임에 노이즈 확인' }],
  })
  assert.match(note.changes[0], /검토 메모 추가.*00:00:00:02/)
  assert.equal(note.result.notes, undefined)
  await confirm('edit_apply', {
    projectId,
    revision: expanded.revision,
    previewId: note.previewId,
    requestId: 'test-add-note',
  })
  const ordinary = await invoke('editor_context')
  assert.equal(ordinary.notes, undefined)
  const withNotes = await invoke('editor_context', { includeNotes: true })
  assert.equal(withNotes.notes[0].text, '세 번째 프레임에 노이즈 확인')
  assert.equal(withNotes.notes[0].frame, 2)
  const resolve = await invoke('edit_preview', {
    projectId,
    revision: ordinary.revision,
    operations: [
      { type: 'replyNote', id: withNotes.notes[0].id, text: '확인했습니다.' },
      { type: 'editNote', id: withNotes.notes[0].id, done: true },
    ],
  })
  await confirm('edit_apply', {
    projectId,
    revision: ordinary.revision,
    previewId: resolve.previewId,
    requestId: 'test-resolve-note',
  })
  const answered = (await invoke('editor_context', { includeNotes: true })).notes[0]
  assert.equal(answered.done, true)
  assert.equal(answered.replies[0].text, '확인했습니다.')
  assert.equal((await invoke('editor_context')).notes, undefined)
  await btn('MCP 연결').click()
  await btn('연결 해제').click()
  await page.getByText('연결 해제됨').waitFor()
  await invoke('editor_context', {}, true)
  writeFileSync(folder + '/tools.json', JSON.stringify(tools))
  console.log('PASS MCP ·', tools.length, 'calls')
} catch (e) {
  console.error(await page.locator('.connect-state').allTextContents())
  throw e
} finally {
  await client.close()
  await b.close()
}
