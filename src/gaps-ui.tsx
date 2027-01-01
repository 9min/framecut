import { useMemo, useState } from 'react'
import { ArrowRight, Check, FoldHorizontal, Lock } from 'lucide-react'
import { duration, tc, type Lane, type Project, type Range } from './model.ts'
import { rows, layout } from './tracks.ts'
import { closeGaps, shiftPosition } from './gaps.ts'
import { Modal } from './ui.tsx'
import './gaps.css'

const modes = { all: '전체 길이', frame: '현재 위치', range: 'IN–OUT' }
type Props = {
  p: Project
  head: number
  range?: Range
  close: () => void
  apply: (project: Project, to: number) => void
}
export function GapPanel({ p, head, range, apply, close }: Props) {
  const [mode, scope] = useState<keyof typeof modes>('all')
  const [includeStart, leading] = useState(true)
  const [length, limit] = useState(0)
  const [lanes, choose] = useState<Lane[]>()
  const [page, show] = useState(0)
  const tracks = layout(p)
  const all = rows(tracks)
  const preview = useMemo(() => {
    try {
      return {
        value: closeGaps(p, {
          type: 'closeGaps',
          lanes,
          frame: mode === 'frame' ? head : undefined,
          range: mode === 'range' ? range : undefined,
          maxFrames: length || undefined,
          includeStart,
        }),
      }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [p, lanes, mode, head, range, length, includeStart])
  const result = preview.value
  const perPage = 5
  const pages = Math.ceil((result?.gaps.length ?? 0) / perPage)
  const current = Math.max(0, Math.min(page, pages - 1))
  function toggle(l: Lane) {
    const previous = lanes ?? all
    const next = previous.includes(l) ? previous.filter((x) => x !== l) : [...previous, l]
    choose(next)
    show(0)
  }
  const whole = !lanes || lanes.length === all.length
  const affected = useMemo(() => {
    const count = new Map<Lane, number>()
    for (const c of p.clips) count.set(c.lane, (count.get(c.lane) ?? 0) + 1)
    return count
  }, [p])
  return (
    <Modal close={close} title="빈 구간 닫기">
      <div className="gap-tool">
        <div className="gap-mode" role="group" aria-label="빈 구간 범위">
          {(Object.keys(modes) as (keyof typeof modes)[]).map((id) => (
            <button
              key={id}
              disabled={id === 'range' && !range}
              onClick={() => {
                scope(id)
                show(0)
              }}
              aria-pressed={mode === id}
            >
              {modes[id]}
            </button>
          ))}
        </div>
        <div className="gap-filters">
          <label>
            길이
            <select
              aria-label="빈 구간 길이"
              value={length}
              onChange={(e) => {
                limit(+e.target.value)
                show(0)
              }}
            >
              <option value={0}>제한 없음</option>
              {[1, 2, 3, 5, 10, 15, 30, 60].map((v) => (
                <option key={v} value={v}>
                  {v}프레임 이하
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={includeStart}
              onChange={(e) => {
                leading(e.target.checked)
                show(0)
              }}
            />
            맨 앞 빈 구간 포함
          </label>
        </div>
        <div className="gap-tracks">
          <div>
            <strong>함께 옮길 트랙</strong>
            <button
              onClick={() => {
                choose(undefined)
                show(0)
              }}
              aria-pressed={!lanes}
            >
              전체 트랙
            </button>
          </div>
          <div role="group" aria-label="이동할 트랙">
            {all.map((l) => (
              <button
                key={l}
                aria-label={l + ' 함께 이동'}
                title={(tracks.names[l] || l) + ' · ' + (affected.get(l) || 0) + '개'}
                aria-pressed={!lanes || lanes.includes(l)}
                onClick={() => toggle(l)}
              >
                {p.locks[l] ? <Lock size={11} /> : (!lanes || lanes.includes(l)) && <Check size={12} />} {l}
              </button>
            ))}
          </div>
          <small>
            {whole
              ? '선택한 트랙이 동시에 비는 부분만 닫습니다. 숨긴 클립도 보호합니다.'
              : '선택하지 않은 트랙과 마커, 메모는 움직이지 않습니다. 소리와 자막의 싱크를 확인하세요.'}
          </small>
        </div>
        {preview.error && (
          <div className="gap-alert" role="alert">
            {preview.error}
          </div>
        )}
        {result && (
          <>
            <div className="gap-estimate" role="status">
              <div>
                <strong>
                  {result.gaps.length}곳 · {result.removed}프레임
                </strong>
                <span>{result.moved}개 클립 이동</span>
              </div>
              <div>
                <time>{tc(duration(p))}</time>
                <ArrowRight size={14} />
                <time>{tc(duration(result.project))}</time>
              </div>
            </div>
            <div className="gap-list">
              {result.gaps.slice(current * perPage, (current + 1) * perPage).map((g) => (
                <div key={g.a}>
                  <FoldHorizontal size={14} />
                  <time>
                    {tc(g.a)} – {tc(g.b)}
                  </time>
                  <span>{g.b - g.a}프레임</span>
                </div>
              ))}
              {pages > 1 && (
                <nav aria-label="빈 구간 목록">
                  <button className="secondary" disabled={!current} onClick={() => show(current - 1)}>
                    이전
                  </button>
                  <small>
                    {current + 1} / {pages}
                  </small>
                  <button
                    className="secondary"
                    disabled={current === pages - 1}
                    onClick={() => show(current + 1)}
                  >
                    다음
                  </button>
                </nav>
              )}
            </div>
          </>
        )}
        <div className="gap-foot">
          <small>
            {p.focus
              ? '열린 시퀀스 안에서만 이동합니다. 바깥 컷의 길이는 유지됩니다.'
              : whole
                ? '마커와 메모도 이동합니다. 빈 구간 안의 메모는 연결 지점에 남습니다.'
                : '적용한 편집은 한 번에 취소할 수 있습니다.'}
          </small>
          <button
            className="primary"
            disabled={!result}
            onClick={() => {
              if (result)
                apply(
                  result.project,
                  whole ? shiftPosition(result.gaps, head) : Math.min(head, duration(result.project)),
                )
            }}
          >
            <FoldHorizontal size={16} />빈 구간 닫기
          </button>
        </div>
      </div>
    </Modal>
  )
}
