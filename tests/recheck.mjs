import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { compare } from '../scripts/compare.mjs'

// Compare committed application sources with identical dependencies, test
// runner and playback sequence. Neither the working tree nor HEAD changes.
const task = process.argv[2]
const measurements = {
  stepping: ['reads', 'rightReads', 'leftReads', 'p50', 'p95', 'input95', 'right50', 'left50'],
  paused: ['reads', 'p50', 'p95', 'worst', 'input95'],
  retained: ['early', 'late', 'nodes', 'listeners'],
  'frame-index': ['first', 'p50', 'p95', 'total', 'checked'],
  'dense-markers': ['loadMs', 'p50', 'p95', 'groups'],
  'sequence-bin': ['nodes', 'p50', 'p95', 'worst'],
  'mask-rate': ['calls', 'p50', 'p95', 'elapsed', 'frames'],
  'dense-selection': ['p50', 'p95', 'worst', 'linked'],
  large: ['loadMs', 'p95', 'clips', 'nodes'],
  gestures: ['sampleCount', 'p95'],
  'multicam-dense': [
    'buttons',
    'drawn',
    'missed',
    'maxGap',
    'starved',
    'TaskDuration',
    'ScriptDuration',
    'LayoutDuration',
    'RecalcStyleDuration',
  ],
  live: ['p95', 'commitP95', 'frameP95', 'frameP99', 'over50', 'maxGap', 'drawn', 'missed', 'underruns'],
  'inspect-cache': ['reads', 'p50', 'p95', 'display95', 'visits'],
  'live-mix': ['opens', 'p50', 'p95', 'missed', 'starved', 'underruns', 'maxGap'],
  'live-cuts': [
    'p95',
    'maxGap',
    'drawn',
    'missed',
    'underruns',
    'TaskDuration',
    'ScriptDuration',
    'LayoutDuration',
    'RecalcStyleDuration',
  ],
  'many-captions': ['open', 'p50', 'p95', 'narrow', 'reset', 'scroll', 'nodes'],
  layers: ['p50', 'p95', 'max'],
  startup: ['firstUI', 'firstFrame', 'js'],
  proxy: ['originalP50', 'originalP95', 'proxyP50', 'proxyP95', 'generate'],
  'proxy-warm': ['first', 'original', 'reads'],
  'output-load': [
    'elapsed',
    'appCalls',
    'TaskDuration',
    'ScriptDuration',
    'LayoutDuration',
    'RecalcStyleDuration',
  ],
}
if (task && !Object.hasOwn(measurements, task))
  throw Error('지원하는 검사 · ' + Object.keys(measurements).join(', '))
const base = process.env.BASE_REF
const run = process.env.RUN
if (!base || !/^[0-9a-f]{7,40}$/i.test(base) || !run || !/^[\w-]+$/.test(run))
  throw Error('신뢰하는 이전 커밋 해시 BASE_REF와 결과를 기록할 RUN을 지정하세요.')
const commit = (ref) =>
  execFileSync('git', ['rev-parse', '--verify', ref + '^{commit}'], { encoding: 'utf8' }).trim()
const sha = [commit(base), commit('HEAD')]
if (sha[0] === sha[1]) throw Error('두 버전의 커밋이 같습니다.')
const ids = [run + '-base', run + '-current']
const evidence = resolve('.loop/evidence')
const record = (id, file, obj) => {
  const dir = join(evidence, id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, file + '.json'), JSON.stringify(obj, null, 2))
}
const scratch = mkdtempSync(join(tmpdir(), 'framecut-pair-'))
const order = [0, 1, 1, 0, 0, 1]
try {
  const dirs = ids.map((name, i) => {
    const dest = join(scratch, name)
    mkdirSync(dest)
    const archive = dest + '.tar'
    execFileSync('git', [
      'archive',
      '--format=tar',
      '--output=' + archive,
      sha[i],
      'src',
      'public',
      'scripts',
      'index.html',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
    ])
    execFileSync('tar', ['-xf', archive, '-C', dest])
    mkdirSync(join(dest, 'tests'))
    for (const file of [
      'bench-page.mjs',
      'retained.mjs',
      'paused.mjs',
      'stepping.mjs',
      'bench.mjs',
      'seek-driver.mjs',
      'bench-sequence.mjs',
      'live.mjs',
      'large.mjs',
      'dense-markers.mjs',
      'dense-selection.mjs',
      'sequence-bin.mjs',
      'mask-rate.mjs',
      'gestures.mjs',
      'multicam-dense.mjs',
      'dual.mjs',
      'trial.mjs',
      'live-cuts.mjs',
      'inspect-cache.mjs',
      'live-mix.mjs',
      'audio-tap.mjs',
      'edit-kit.mjs',
      'many-captions.mjs',
      'proxy.mjs',
      'output-load.mjs',
      'proxy-warm.mjs',
      'frame-index.mjs',
      'layers.mjs',
      'startup.mjs',
    ])
      copyFileSync(join('tests', file), join(dest, 'tests', file))
    symlinkSync(resolve('node_modules'), join(dest, 'node_modules'), 'dir')
    mkdirSync(join(dest, '.loop/media'), { recursive: true })
    for (const m of ['A.mp4', 'B.mp4']) copyFileSync(join('.loop/media', m), join(dest, '.loop/media', m))
    if (task === 'proxy' || task === 'proxy-warm')
      copyFileSync('.loop/media/long-gop.mp4', join(dest, '.loop/media/long-gop.mp4'))
    if (task === 'startup')
      execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], { cwd: dest })
    return dest
  })
  const groups = [[], []]
  for (const [step, i] of order.entries()) {
    if (existsSync('.loop/PAUSE')) throw Error('재측정을 일시 정지했습니다.')
    const id = String(step + 1)
    console.log(new Date().toISOString(), id, ids[i], sha[i])
    if (task) {
      execFileSync(process.execPath, task === 'startup' ? ['tests/startup.mjs'] : ['tests/trial.mjs', task], {
        cwd: dirs[i],
        stdio: 'inherit',
        env: { ...process.env, RUN: id, FRAMECUT_RECHECK: '1' },
      })
      const sample = JSON.parse(readFileSync(join(dirs[i], '.loop/evidence', id, task + '.json'), 'utf8'))
      record(run, task + '-' + id, { ...(task === 'startup' ? { runs: sample } : sample), commit: sha[i] })
      groups[i].push(
        task === 'proxy'
          ? {
              originalP50: sample.before.p50,
              originalP95: sample.before.p95,
              proxyP50: sample.after.p50,
              proxyP95: sample.after.p95,
              generate: sample.generate,
            }
          : task === 'live-mix' || task === 'inspect-cache'
            ? sample.summary
            : task === 'startup'
              ? {
                  firstUI: sample.map((x) => x.firstUI).toSorted((a, b) => a - b)[2],
                  firstFrame: sample.map((x) => x.firstFrame).toSorted((a, b) => a - b)[2],
                  js: sample[0].js.reduce((a, b) => a + b, 0),
                }
              : sample,
      )
      continue
    }
    execFileSync(process.execPath, ['tests/bench.mjs', '--full', '--single-trial'], {
      cwd: dirs[i],
      stdio: 'inherit',
      env: { ...process.env, RUN: id, FRAMECUT_RECHECK: '1' },
    })
    const sample = JSON.parse(readFileSync(join(dirs[i], '.loop/evidence', id, 'trial.json'), 'utf8'))
    sample.results[0].selection = JSON.parse(
      readFileSync(join(dirs[i], '.loop/evidence', id, 'live.json'), 'utf8'),
    )
    record(run, 'recheck-' + id, { ...sample, commit: sha[i] })
    groups[i].push(sample)
  }
  if (task) {
    const keys = measurements[task]
    const medians = keys.map((key) => {
      const [baseline, current] = groups.map((g) => g.map((s) => s[key]).toSorted((a, b) => a - b)[1])
      return { key, baseline, current, change: baseline === 0 ? null : 100 * (current / baseline - 1) }
    })
    console.table(medians)
    record(run, task + '-paired', { ids, sha, order, medians, groups })
  } else {
    const results = groups.map((trials, i) => {
      const { results: _results, ...meta } = trials[0]
      for (const { results, ...rest } of trials) {
        if (results.length !== 1 || JSON.stringify(meta) !== JSON.stringify(rest))
          throw Error('회차별 환경을 확인하세요.')
      }
      const batch = {
        ...meta,
        commit: sha[i],
        results: trials.map((t, index) => ({ ...t.results[0], n: index + 1 })),
      }
      record(ids[i], 'full', batch)
      return batch
    })
    const report = compare(...results)
    const selection = results.map((group) => group.results.map((r) => r.selection.p95))
    const medians = selection.map((a) => [...a].sort((x, y) => x - y)[1])
    const change = 100 * (medians[1] / medians[0] - 1)
    console.log('재생 중 클립 선택 p95', selection, medians, change.toFixed(2) + '%')
    record(run, 'recheck', { ids, sha, order, selection, medians, change, ...report })
    if (!report.comparable) throw Error('측정 환경이 다릅니다.')
    console.table(report.rows)
    console.log('BASE_RUN=' + ids[0] + ' BENCH_RUN=' + ids[1] + ' RUN=' + run + ' npm run report')
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
