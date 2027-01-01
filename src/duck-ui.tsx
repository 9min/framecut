import { useEffect, useRef, useState } from 'react'
import { AudioLines, Check } from 'lucide-react'
import type { Session } from './store.ts'
import { type Action, tc } from './model.ts'
import { Modal, NumberBox } from './ui.tsx'
import { analyze } from './analyze.ts'
import { controlTracks, duckDefaults, type DuckResult } from './duck.ts'
import { isText, type Lane } from './tracks.ts'

export function DuckPanel({ s, act, close }: { s: Session; act: (a: Action) => boolean; close: () => void }) {
  const [{ project, selection, revision }] = useState(() => s.state)
  const target = project.clips.find((c) => c.id === selection)
  const choices = target ? controlTracks(project, target) : []
  const [lane, choose] = useState<Lane | undefined>(choices[0])
  const captions = isText(lane)
  const [settings, update] = useState(duckDefaults)
  const [result, set] = useState<DuckResult>()
  const [error, fail] = useState(''),
    [percent, progress] = useState<number>()
  const job = useRef<AbortController | null>(null)
  const running = percent !== undefined
  const stale = revision !== s.state.revision
  useEffect(() => () => job.current?.abort(), [])
  async function scan() {
    if (!lane || !target || running) return
    fail('')
    const c = new AbortController()
    job.current = c
    progress(0)
    try {
      const { duck } = await analyze(
        project,
        target.id,
        s.files,
        {
          type: 'duck',
          lane,
          ...(captions
            ? {
                reductionDb: settings.reductionDb,
                fadeFrames: settings.fadeFrames,
                gapFrames: settings.gapFrames,
              }
            : settings),
        },
        c.signal,
        (f) => progress(Math.round(f * 100)),
      )
      if (!c.signal.aborted) set(duck)
    } catch (e) {
      if (!c.signal.aborted) fail(e instanceof Error ? e.message : '오디오 분석에 실패했습니다.')
    } finally {
      if (!c.signal.aborted) progress(undefined)
    }
  }
  const rows = [
    ['thresholdDb', '감지 기준', -60, -6, 'dBFS'],
    ['reductionDb', '줄일 음량', 1, 36, 'dB'],
    ['fadeFrames', '페이드', 1, 90, '프레임'],
    ['gapFrames', '짧은 쉼 묶기', 0, 150, '프레임'],
  ] as const
  function clear() {
    set(undefined)
    fail('')
  }
  const a = target?.start ?? 0,
    span = Math.max(1, (target?.len ?? 1) - 1)
  const points = result?.points
  return (
    <Modal title="자동 덕킹" close={close}>
      <div className="peak-panel duck-panel">
        <p>
          {captions
            ? '선택한 트랙의 자막이 있는 동안 음량을 줄입니다. 효과음 자막과 제목도 포함되므로 대사 트랙을 선택하세요.'
            : '기준 트랙에서 큰 소리가 들리는 동안 선택한 클립의 음량을 줄입니다. 대사와 효과음을 모두 감지합니다.'}
        </p>
        <div className="duck-source">
          <AudioLines size={15} />
          <b>{target?.lane}</b>
          {project.assets.find((x) => x.id === target?.asset)?.name}
        </div>
        {lane ? (
          <fieldset disabled={running || stale}>
            <label className="source-target">
              기준 트랙
              <select
                aria-label="기준 트랙"
                value={lane}
                onChange={(e) => {
                  choose(e.target.value as Lane)
                  clear()
                }}
              >
                {choices.map((l) => (
                  <option key={l} value={l}>
                    {l}
                    {isText(l) ? ' · 자막 구간' + (project.muted[l] ? ' (숨김)' : '') : ''}
                    {project.tracks?.names[l] ? ' · ' + project.tracks.names[l] : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="duck-fields">
              {rows
                .filter(([id]) => !captions || id !== 'thresholdDb')
                .map(([id, label, min, max, unit]) => (
                  <div className="property" key={id}>
                    <span>{label}</span>
                    <NumberBox
                      label={label}
                      value={settings[id]}
                      min={min}
                      max={max}
                      unit={unit}
                      change={(n) => {
                        update({ ...settings, [id]: unit === '프레임' ? Math.round(n) : n })
                        clear()
                      }}
                    />
                  </div>
                ))}
            </div>
          </fieldset>
        ) : (
          <p className="warning">같은 시각에 대사 자막이나 소리가 있는 다른 트랙을 추가하세요.</p>
        )}
        {running && (
          <div className="peak-progress" role="status">
            기준 트랙 분석 중 · {percent}%<progress max={100} value={percent} />
          </div>
        )}
        {result && points && (
          <div className="duck-review">
            <strong>
              {result.ranges.length}개 구간 · 키프레임 {points.length}개
            </strong>
            <svg role="img" aria-label="덕킹 미리보기" viewBox="0 0 380 54" preserveAspectRatio="none">
              {result.ranges.map(({ a: start, b }) => (
                <rect
                  key={start}
                  x={((start - a) * 380) / span}
                  y="0"
                  width={((b - start) * 380) / span}
                  height="54"
                  fill="#b28af62e"
                />
              ))}
              <polyline
                fill="none"
                stroke="var(--mint)"
                strokeWidth="1.5"
                points={
                  '0,' +
                  (6 - points[0].db) +
                  ' ' +
                  points.map((k) => ((k.frame - a) * 380) / span + ',' + (6 - k.db)).join(' ') +
                  ' 380,' +
                  (6 - points.at(-1)!.db)
                }
              />
            </svg>
            <small>
              {result.ranges
                .slice(0, 3)
                .map((r) => tc(r.a) + ' – ' + tc(r.b))
                .join('　')}
              {result.ranges.length > 3 ? ' …' : ''}
            </small>
          </div>
        )}
        {stale || error ? (
          <p className="warning" role="alert">
            {stale ? '프로젝트가 바뀌었습니다. 다시 열어 주세요.' : error}
          </p>
        ) : null}
        {target?.volume && (
          <p className="warning">적용하면 기존 음량 키프레임 {target.volume.length}개를 교체합니다.</p>
        )}
        {!!lane && (
          <small>
            {captions
              ? '숨긴 트랙도 사용할 수 있습니다. 꺼 둔 자막과 빈 자막은 제외합니다.'
              : '기준 트랙의 믹서 적용 전 소리를 측정합니다.'}{' '}
            키프레임은 적용 후에도 편집할 수 있습니다.
          </small>
        )}
        <footer>
          <button className="secondary" onClick={close}>
            {running ? '분석 중지' : '취소'}
          </button>
          {points ? (
            <button
              className="primary"
              disabled={stale}
              onClick={() => {
                if (
                  s.state.revision === revision &&
                  act({ type: 'volume', id: selection, points, replace: true })
                )
                  close()
              }}
            >
              <Check size={15} />
              덕킹 적용
            </button>
          ) : (
            <button className="primary" disabled={!lane || running || stale} onClick={() => void scan()}>
              구간 분석
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}
