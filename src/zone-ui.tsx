import './zone.css'
import { useMemo, useState } from 'react'
import { BetweenVerticalStart, ChevronsLeftRight, Lock, MoveRight } from 'lucide-react'
import { duration, edit, stop, tc, type Action, type Lane, type Project } from './model.ts'
import { layout, rows as allRows, isText } from './tracks.ts'
import { Modal } from './ui.tsx'

type Mode = 'lift' | 'ripple'
type Props = {
  p: Project
  a: number
  b: number
  mode: Mode
  apply: (op: Action) => void
  close: () => void
}

export function ZonePanel({ p, a, b, mode, apply, close }: Props) {
  const [type, setType] = useState(mode)
  const { names } = layout(p)
  const rows = allRows(layout(p))
  const [manual, setExcluded] = useState<Lane[]>()
  const excluded =
    manual ?? (type === 'ripple' ? rows.filter((l) => p.tracks?.sync?.[l]?.ripple === false) : [])
  const lift = type === 'lift'
  const before = duration(p)
  const affected = useMemo(() => {
    const result = new Map<Lane, number>()
    for (const c of p.clips)
      if (stop(c) > a && (!lift || c.start < b)) result.set(c.lane, (result.get(c.lane) ?? 0) + 1)
    return result
  }, [p, a, b, lift])
  const lanes = rows.filter((l) => !p.locks[l] && affected.has(l) && !excluded.includes(l))
  const op = { type, a, b, lanes }
  let problem = '',
    after = p
  if (lanes.length) {
    try {
      after = edit(p, op)
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error)
    }
  } else problem = '편집할 트랙을 하나 이상 선택하세요.'
  // Focus the diagram on the edit. Batch paths by track so long sequences
  // don't require a DOM element for every clip.
  const lo = Math.max(0, a - (b - a) * 1.5),
    hi = Math.min(before, b + (b - a) * 1.5)
  const x = (frame: number) => (100 * (frame - lo)) / (hi - lo)
  const shapes = new Map<Lane, string[]>()
  for (const c of after.clips) {
    if (c.start >= hi || stop(c) <= lo) continue
    const path = shapes.get(c.lane) ?? []
    const left = x(Math.max(lo, c.start)),
      right = x(Math.min(hi, stop(c)))
    path.push('M' + left + ' 3 H' + Math.max(left + 0.1, right - 0.45) + ' V17 H' + left + ' Z')
    shapes.set(c.lane, path)
  }
  return (
    <Modal title="구간 편집" close={close}>
      <div className="zone-panel">
        <div className="zone-time">
          <span>
            IN <b>{tc(a)}</b>
          </span>
          <MoveRight size={16} />
          <span>
            OUT <b>{tc(b)}</b>
          </span>
          <strong>{b - a} 프레임</strong>
        </div>
        <div className="zone-modes">
          <button aria-pressed={lift} onClick={() => setType('lift')}>
            <BetweenVerticalStart size={16} />
            들어내기<small>뒤 클립 위치 유지</small>
          </button>
          <button aria-pressed={!lift} onClick={() => setType('ripple')}>
            <ChevronsLeftRight size={16} />
            리플 삭제<small>뒤 클립 {b - a}프레임 당김</small>
          </button>
        </div>
        <div className="zone-top">
          <strong>대상 트랙</strong>
          <span>편집 후 미리보기</span>
          <button onClick={() => setExcluded([])}>전체 선택</button>
          <button onClick={() => setExcluded(rows)}>해제</button>
        </div>
        <div className="zone-list">
          {rows.map((lane) => {
            const count = affected.get(lane) || 0,
              locked = !!p.locks[lane]
            const on = lanes.includes(lane),
              name = names[lane] || (isText(lane) ? '자막' : '')
            return (
              <label key={lane} className={on ? 'on' : ''}>
                <input
                  type="checkbox"
                  aria-label={lane + ' 구간 편집'}
                  checked={on}
                  disabled={locked || !count}
                  onChange={() => setExcluded(on ? [...excluded, lane] : excluded.filter((t) => t !== lane))}
                />
                <b>{lane}</b>
                <span title={name}>{name || (lane.startsWith('V') ? '영상' : '오디오')}</span>
                <svg aria-hidden="true" viewBox="0 0 100 20" preserveAspectRatio="none">
                  <path d={shapes.get(lane)?.join(' ') || ''} />
                  <rect x={x(a)} y="0" width={x(b) - x(a)} height="20" opacity={on && lift ? 0.12 : 0.04} />
                  <line x1={x(a)} y1="0" x2={x(a)} y2="20" />
                  {(lift || !on) && <line x1={x(b)} y1="0" x2={x(b)} y2="20" />}
                </svg>
                <small>
                  {locked ? (
                    <>
                      <Lock size={11} /> 잠금
                    </>
                  ) : on ? (
                    count + '개 변경'
                  ) : (
                    '유지'
                  )}
                </small>
              </label>
            )
          })}
        </div>
        <div className="zone-total" aria-live="polite">
          시퀀스 길이 <b>{tc(before)}</b>
          <MoveRight size={15} />
          <b>{tc(duration(after))}</b>
        </div>
        <p>{problem || '선택한 트랙만 편집합니다. 시퀀스 마커는 현재 위치에 남습니다.'}</p>
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary" disabled={!!problem} onClick={() => apply(op)}>
            {lanes.length}개 트랙에 적용
          </button>
        </footer>
      </div>
    </Modal>
  )
}
