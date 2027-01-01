import { useMemo, useState } from 'react'
import { Link2, Combine, MoveHorizontal } from 'lucide-react'
import { audioPairs, pairLimits, pairLabels, type PairEdit } from './audio-edits.ts'
import { tc, type Project, type Clip } from './model.ts'
type Props = { p: Project; first: Clip; other?: Clip; act: (edit: PairEdit) => void }

export function AudioPairPanel({ p, first, other, act }: Props) {
  const candidates = useMemo(() => audioPairs(p, other ? [first, other] : [first]), [p, first, other])
  const [which, choose] = useState('')
  if (!candidates.length) return null
  const pair =
    candidates.length === 1
      ? candidates[0]
      : candidates.find((x) => (x.video.id === first.id ? x.audio : x.video).id === which)
  const limits = pair && pairLimits(p, pair)
  const drift = pair?.drift ?? 0
  function run(mode: PairEdit['mode']) {
    if (pair) act({ type: 'pairAudio', id: pair.video.id, audioId: pair.audio.id, mode })
  }
  return (
    <div className="audio-pair">
      {candidates.length > 1 && (
        <select
          aria-label="같은 원본의 연결 대상"
          value={pair ? which : ''}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">연결 대상 선택 · {candidates.length}개</option>
          {candidates.map((x) => {
            const c = x.video.id === first.id ? x.audio : x.video
            return (
              <option key={c.id} value={c.id}>
                {c.lane} · {tc(c.start)} · {c.len}f
              </option>
            )
          })}
        </select>
      )}
      {pair && limits && (
        <>
          <div>
            <strong>
              {pair.video.lane} <Link2 size={12} /> {pair.audio.lane}
            </strong>
            <span className={drift ? 'drift' : ''}>
              {drift
                ? '오디오 ' + Math.abs(drift) + 'f ' + (drift > 0 ? '늦음' : '빠름')
                : limits.linked
                  ? '연결됨 · 싱크 일치'
                  : '싱크 일치'}
            </span>
          </div>
          {drift ? (
            <button className="secondary" disabled={!!limits.move} onClick={() => run('move')}>
              <MoveHorizontal size={14} />
              {pairLabels.move}
            </button>
          ) : (
            <div className="pair-actions">
              {!limits.linked && !other && (
                <button
                  className="secondary"
                  aria-label={pairLabels.link}
                  disabled={!!limits.link}
                  title="두 클립을 그룹으로 묶어 선택하고 이동합니다."
                  onClick={() => run('link')}
                >
                  <Link2 size={13} />
                  연결
                </button>
              )}
              <button className="secondary" disabled={!!limits.merge} onClick={() => run('merge')}>
                <Combine size={13} />
                {pairLabels.merge}
              </button>
            </div>
          )}
          <small>
            {drift
              ? limits.move || '원본 시각을 기준으로 오디오만 이동합니다.'
              : limits.merge || '오디오 설정을 영상에 옮기고 별도 음원 클립을 제거합니다.'}
          </small>
        </>
      )}
    </div>
  )
}
