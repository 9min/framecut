import { InspectorSection } from './inspector-section.tsx'
import { useLayoutEffect, useState } from 'react'
import { Blend, ChevronDown } from 'lucide-react'
import type { Clip, Project } from './model.ts'
import {
  transitionKinds,
  transitionNames,
  neighbour,
  transitionIssue,
  repeats,
  type Effect,
  type TransitionEdit,
} from './transitions.ts'
import { NumberBox } from './ui.tsx'

export function TransitionUI({
  c,
  p,
  dispatch,
  seek,
}: {
  c: Clip
  p: Project
  dispatch: (a: TransitionEdit) => void
  seek: (n: number) => void
}) {
  const adjacent = neighbour(p, c)
  const issue = transitionIssue(c, adjacent)
  const next = issue ? undefined : adjacent
  const max = Math.min(150, c.len, next?.len ?? 0)
  const [kind, choose] = useState<Effect>('dissolve')
  const [frames, set] = useState(18)
  useLayoutEffect(() => {
    choose(c.exit?.kind ?? 'dissolve')
    set(c.exit?.frames ?? Math.min(18, max))
  }, [c.id, c.exit, max])
  const repeat = next && kind !== 'white' && kind !== 'black' ? repeats(p, c, next, frames) : 0
  return (
    <InspectorSection
      className="edit-tool transition-ui"
      heading={
        <>
          <Blend size={16} />
          영상 전환<span>{c.exit ? transitionNames[c.exit.kind] + ' ' + c.exit.frames + 'f' : '없음'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => (
        <>
          <div>
            {next && max >= 2 ? (
              <>
                <div className="property">
                  <select
                    aria-label="전환 종류"
                    value={kind}
                    onChange={(e) => choose(e.target.value as Effect)}
                  >
                    {transitionKinds.map((v) => (
                      <option key={v} value={v}>
                        {transitionNames[v]}
                      </option>
                    ))}
                  </select>
                  <NumberBox
                    label="전환 길이"
                    min={2}
                    max={max}
                    value={frames}
                    unit="f"
                    change={(v) => set(Math.round(v))}
                  />
                </div>
                <div className="speed-list">
                  {[6, 12, 18, 24, 30, 60]
                    .filter((n) => n <= max)
                    .map((n) => (
                      <button key={n} aria-pressed={n === frames} onClick={() => set(n)}>
                        {n}f
                      </button>
                    ))}
                </div>
                <small>
                  {c.disabled || next.disabled
                    ? '꺼진 클립을 켜면 전환을 볼 수 있습니다.'
                    : repeat
                      ? '원본 여유가 부족해 끝 또는 첫 화면을 총 ' + repeat + '프레임 반복합니다.'
                      : '컷 앞뒤로 ' + (frames / 30).toFixed(2) + '초 · 소리와 길이 유지'}
                </small>
                <div className="transition-actions">
                  <button
                    className="secondary"
                    onClick={() => dispatch({ type: 'transition', id: c.id, kind, frames })}
                  >
                    전환 적용
                  </button>
                  <button className="secondary" onClick={() => seek(next.start)}>
                    컷 보기
                  </button>
                  {c.exit && (
                    <button
                      className="secondary"
                      onClick={() => dispatch({ type: 'transition', id: c.id, kind: 'none' })}
                    >
                      제거
                    </button>
                  )}
                </div>
              </>
            ) : (
              <small>
                {issue ||
                  '바로 이어지는 두 영상이나 사진 중 앞쪽을 선택하세요. 각 클립에 최소 2프레임이 필요합니다.'}
              </small>
            )}
          </div>
        </>
      )}
    </InspectorSection>
  )
}
