import { createServer } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const url = 'http://127.0.0.1:5180'
const run = process.env.RUN || new Date().toISOString().replace(/[:.]/g, '-')
const folder = '.loop/evidence/' + run
mkdirSync(folder, { recursive: true })
const log = []
let server
const group = process.argv.slice(2)
const jobs = group.length
  ? group
  : [
      'm1',
      'commands',
      'view-commands',
      'mcp',
      'mcp-pages',
      'connection',
      'host',
      'agent',
      'agent-stream',
      'agent-context',
      'takes',
      'ingest',
      'probe',
      'media-info',
      'multicam',
      'multicam-grid',
      'multicam-trim',
      'camera-time',
      'camera-audio',
      'follow-camera',
      'pin-camera',
      'camera-listen',
      'flatten-camera',
      'multicam-dense',
      'sync-audio',
      'sync-drift',
      'recording',
      'captions',
      'languages',
      'editions',
      'caption-review',
      'many-captions',
      'gestures',
      'group',
      'track-select',
      'tracks',
      'sync',
      'track-move',
      'zone',
      'detach',
      'pair',
      'normalize',
      'volume',
      'duck',
      'duck-captions',
      'attributes',
      'source',
      'fit-source',
      'replace-source',
      'patch',
      'match',
      'retime',
      'fine-speed',
      'paired-rate',
      'stretch-edge',
      'rate-export',
      'inspect-output',
      'inspect-cache',
      'bitrate',
      'pitch',
      'audio-plan',
      'audio-levels',
      'loudness',
      'postflight',
      'queue',
      'queue-recovery',
      'render-playback',
      'transition',
      'analysis',
      'beats',
      'montage',
      'montage-preview',
      'tempo',
      'mixer',
      'overlay',
      'blends',
      'exchange',
      'nested-otio',
      'color-engine',
      'tone',
      'balance',
      'match-color',
      'match-build',
      'presets',
      'source-color',
      'promote-color',
      'source-monitor-color',
      'paused',
      'stepping',
      'navigation',
      'gaps',
      'grade',
      'scopes',
      'reference',
      'preview-color',
      'mosaic',
      'track-mask',
      'track-polygon',
      'mask-keys',
      'soft-mask',
      'gradient',
      'gradient-keys',
      'polygon',
      'adjustment',
      'sequence',
      'sequence-nav',
      'sequence-uses',
      'path-preview',
      'nested-transition',
      'sequence-volume',
      'unpack',
      'notes',
      'replies',
      'independent',
      'sequence-perf',
      'sequence-layers',
      'lifecycle',
      ...(process.env.FRAMECUT_TEST_WHISPER === '1' ? ['voice'] : []),
      'large',
      'dense-timeline',
      'dense-selection',
      'dense-markers',
      'marker-list',
      'frame-index',
      'live',
      'shuttle',
      'live-cuts',
      'live-edit',
      'live-mix',
      'live-fader',
      'live-equalizer',
      'late-audio',
      'live-uhd',
      'live-ingest',
      'loop',
      'live-repeat',
      'health',
      'preview-rate',
      'engine',
      'layers',
      'proxy',
      'proxy-batch',
      'proxy-rate',
      'proxy-multicam',
      'proxy-warm',
      'motion',
      'range',
      'fades',
      'fade-shapes',
      'fade-handles',
      'crossfade',
      'audio-channels',
      'equalizer',
      'split-stereo',
      'stills',
      'showcase',
      'tour',
      'studio',
      'screens',
      'startup',
      'runtime-cache',
      'panels',
      'shortcuts',
      'inspector',
      'inspector-bundle',
      'recovery',
      'projects',
      'relink',
      'archive-scope',
      'production',
    ]
try {
  const existing = await fetch(url).catch(() => null)
  if (existing) {
    const text = await existing.text()
    if (!text.includes('Framecut') || !text.includes('/src/main.tsx'))
      throw Error('5180 포트를 Framecut 개발 서버에 연결하세요.')
  } else {
    server = await createServer({ server: { host: '127.0.0.1', port: 5180, strictPort: true } })
    await server.listen()
  }
  let failures = 0
  for (const name of jobs) {
    if (!/^[a-z0-9-]+$/.test(name)) throw Error('테스트 이름을 확인하세요.')
    const t = performance.now()
    console.log('>>>', name)
    const test = spawn(process.execPath, ['tests/' + name + '.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, RUN: run },
    })
    const [status] = await once(test, 'exit')
    if (status !== 0) failures++
    log.push({ name, status, elapsed: Math.round(performance.now() - t) })
    writeFileSync(folder + '/suite.json', JSON.stringify(log, null, 2))
  }
  console.table(log)
  if (failures) process.exitCode = 1
} finally {
  await server?.close()
}
