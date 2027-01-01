import { useMemo, useState } from 'react'
import { fitSequence, sequenceRemainder, type FitSequence } from './fit-sequence.ts'
import { tc, stop, type Project, type Clip } from './model.ts'
import './fit-sequence.css'

export function FitSequenceFields({
  item,
  p,
  apply,
}: {
  item: Clip
  p: Project
  apply: (op: FitSequence) => void
}) {
  const [shift, toggle] = useState(false)
  const { plan, issue, op, after, following } = useMemo(() => {
    const op: FitSequence = { type: 'fitSequence', id: item.id, shift }
    const after = sequenceRemainder(p, item)
    const following = p.clips.some((x) => x.lane === item.lane && x.start >= stop(item))
    try {
      return { plan: fitSequence(p, op), op, after, following }
    } catch (e) {
      return { issue: (e as Error).message, op, after, following }
    }
  }, [p, item, shift])
  return (
    <div className="fit-length">
      {after > 0 && (
        <>
          <div>
            <span>현재 길이</span>
            <time>{tc(item.len)}</time>
          </div>
          <div>
            <span>맞춘 길이</span>
            <time>{tc(after)}</time>
          </div>
          <p>원본 시작점 {tc(item.offset)}을 유지합니다. 같은 시퀀스의 다른 배치는 길이를 바꾸지 않습니다.</p>
          {following && (
            <label>
              <input type="checkbox" checked={shift} onChange={(e) => toggle(e.target.checked)} />뒤 컷 함께
              이동
            </label>
          )}
          {plan && !!plan.moved && (
            <p>
              {plan.lanes.join(' · ')}에서 {plan.moved}개 클립을 {Math.abs(plan.delta)}프레임{' '}
              {plan.delta > 0 ? '뒤로' : '앞으로'} 옮깁니다. 마커와 검토 메모는 원래 위치에 남습니다.
            </p>
          )}
          {plan?.anchored && <p>끝 페이드도 함께 옮깁니다.</p>}
        </>
      )}
      {issue && <p role="alert">{issue}</p>}
      <button className="secondary wide" onClick={() => apply(op)} disabled={!plan}>
        배치 길이 맞추기
      </button>
    </div>
  )
}
