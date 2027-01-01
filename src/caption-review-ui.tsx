import { useMemo, useState } from 'react'
import { CheckCircle, ChevronLeft, ChevronRight, LocateFixed, WrapText } from 'lucide-react'
import { Modal, NumberBox } from './ui.tsx'
import { tc, stop, type Clip, type Project, type Action } from './model.ts'
import { captionTarget, layout, textRows, type TextLane } from './tracks.ts'
import type { Transport } from './commands.ts'
import { audit, profiles, issues, type Profile, type Issue, type Rules } from './caption-review.ts'
import './caption-review.css'

type Props = {
  p: Project
  initial?: Extract<Transport, { type: 'review_captions' }>
  act: (a: Action, selection?: string, frame?: number) => boolean
  close: () => void
  jump: (c: Clip) => void
}
export function CaptionReview({ p, initial, act, close, jump }: Props) {
  const [lane, select] = useState(initial?.lane ?? captionTarget(p))
  const [rules, setRules] = useState<Rules>({
    profile: initial?.profile ?? 'korean',
    minGap: initial?.minGap ?? 2,
    maxWidth: initial?.maxWidth,
    maxCps: initial?.maxCps,
  })
  const [filter, setFilter] = useState<Issue | 'all'>('all')
  const [position, setPosition] = useState(initial?.offset ?? 0)
  const [status, setStatus] = useState('')
  const tracks = layout(p)
  const { counts, problems, total, limits } = useMemo(() => audit(p, lane, rules), [p, lane, rules])
  const list = useMemo(
    () => (filter === 'all' ? problems : problems.filter((r) => r.codes.includes(filter))),
    [filter, problems],
  )
  const index = Math.min(position, list.length - 1)
  const item = list[index]
  const locked = p.locks[lane]
  function reset() {
    setPosition(0)
    setFilter('all')
    setStatus('')
  }
  function tune(next: Partial<Rules>) {
    reset()
    setRules({ ...rules, ...next })
  }
  function move(i: number) {
    setPosition(i)
    setStatus('')
  }
  function apply() {
    if (!item?.suggestion || locked) return
    const { clip, suggestion } = item
    if (act({ type: 'change', id: clip.id, patch: { text: suggestion } }, clip.id, clip.start)) {
      setStatus(tc(clip.start) + ' 자막에 줄바꿈을 적용했습니다.')
      setPosition(index)
    } else setStatus('자막을 변경하지 못했습니다.')
  }
  return (
    <Modal title="자막 가독성 검사" close={close}>
      <div className="caption-review">
        <div className="caption-rules">
          <select
            aria-label="검사할 자막 트랙"
            value={lane}
            onChange={(e) => {
              reset()
              select(e.target.value as TextLane)
            }}
          >
            {textRows(tracks).map((id) => (
              <option key={id} value={id}>
                {id} · {tracks.names[id] || '자막'}
                {p.muted[id] ? ' (숨김)' : ''}
              </option>
            ))}
          </select>
          <select
            aria-label="자막 검사 기준"
            value={rules.profile}
            onChange={(e) =>
              tune({ profile: e.target.value as Profile, maxWidth: undefined, maxCps: undefined })
            }
          >
            {Object.entries(profiles).map(([id, info]) => (
              <option key={id} value={id}>
                {info.label}
              </option>
            ))}
          </select>
          <NumberBox
            label="한 줄 최대 글자 수"
            prefix="한 줄"
            value={limits.width}
            min={2}
            max={100}
            change={(v) => tune({ maxWidth: Math.round(v) })}
          />
          <NumberBox
            label="초당 최대 글자 수"
            prefix="초당"
            value={limits.cps}
            min={1}
            max={60}
            change={(v) => tune({ maxCps: Math.round(v) })}
          />
          <NumberBox
            label="최소 자막 간격"
            prefix="간격"
            value={limits.gap}
            min={0}
            max={30}
            unit="f"
            change={(v) => tune({ minGap: Math.round(v) })}
          />
        </div>
        <p>
          {profiles[rules.profile].weighted
            ? '영문·숫자·공백·문장부호는 0.5자로 셉니다.'
            : '문자 종류에 관계없이 각 글자를 1자로 셉니다.'}{' '}
          두 줄까지 허용합니다.
        </p>
        <div className="caption-filters">
          <button aria-pressed={filter === 'all'} onClick={reset}>
            확인할 자막{' '}
            <b>
              {problems.length} / {total}
            </b>
          </button>
          {(Object.keys(issues) as Issue[])
            .filter((id) => counts[id] || filter === id)
            .map((id) => (
              <button
                key={id}
                aria-pressed={filter === id}
                onClick={() => {
                  move(0)
                  setFilter(id)
                }}
              >
                {issues[id]} <b>{counts[id]}</b>
              </button>
            ))}
        </div>
        {item ? (
          <>
            <div className="review-location">
              <time>
                {tc(item.clip.start)} — {tc(stop(item.clip))}
              </time>
              <button aria-label="이전 자막 문제" disabled={!index} onClick={() => move(index - 1)}>
                <ChevronLeft />
              </button>
              <span>
                {index + 1} / {list.length}
              </span>
              <button
                aria-label="다음 자막 문제"
                disabled={index === list.length - 1}
                onClick={() => move(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            <div className="review-reading" aria-live="polite">
              <div className="review-counts">
                <span className={item.codes.includes('width') ? 'over' : ''}>최장 {item.longest}자</span>
                <span className={item.codes.includes('speed') ? 'over' : ''}>
                  초당 {item.speed.toFixed(1)}자
                </span>
                <span className={item.codes.includes('lines') ? 'over' : ''}>{item.lines}줄</span>
                {item.gap !== undefined && (
                  <span className={item.codes.includes('gap') ? 'over' : ''}>앞 간격 {item.gap}f</span>
                )}
              </div>
              <div>
                <small>현재 자막</small>
                {item.clip.text.trim() || '빈 자막'}
              </div>
              {item.suggestion && (
                <div className="proposed">
                  <small>줄바꿈 제안</small>
                  {item.suggestion}
                </div>
              )}
            </div>
            <div className="review-buttons">
              <button className="secondary" onClick={() => jump(item.clip)}>
                <LocateFixed />
                타임라인으로 이동
              </button>
              {item.suggestion && (
                <button className="primary" disabled={!!locked} onClick={apply}>
                  <WrapText />
                  {locked ? '트랙 잠김' : '줄바꿈 적용'}
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="review-empty">
            <CheckCircle />
            {!total
              ? '검사할 자막이 없습니다.'
              : problems.length
                ? '이 항목에서 확인할 자막이 없습니다.'
                : '모든 자막이 선택한 기준 안에 있습니다.'}
          </div>
        )}
        {!!status && <p role="status">{status}</p>}
      </div>
    </Modal>
  )
}
