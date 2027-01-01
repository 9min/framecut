import { InspectorSection } from './inspector-section.tsx'
import { useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Diamond, RotateCcw } from 'lucide-react'
import { at, clamp, tc, type Clip } from './model.ts'
import { volumeDb, type VolumeEdit, type VolumePoint } from './volume.ts'
import { Icon, NumberBox } from './ui.tsx'

export function VolumeUI({
  c,
  head,
  seek,
  dispatch,
}: {
  c: Clip
  head: number
  seek: (f: number) => void
  dispatch: (a: VolumeEdit) => void
}) {
  const [draft, set] = useState<{ point: VolumePoint; original?: number }>()
  const end = c.offset + c.len - 1,
    span = Math.max(1, c.len - 1)
  const seq = (f: number) => c.start + f - c.offset
  const keys = (c.volume ?? []).filter((k) => k.frame >= c.offset && k.frame <= end)
  const now = c.offset + head - c.start,
    here = keys.some((k) => k.frame === now)
  const prev = keys.findLast((k) => k.frame < now),
    next = keys.find((k) => k.frame > now)
  const value = volumeDb(c.volume, now)
  const save = (frame: number, db: number | null) =>
    dispatch({ type: 'volume', id: c.id, points: [{ frame: seq(frame), db }] })
  const x = (f: number) => 6 + (228 * (f - c.offset)) / span
  const y = (db: number) => 6 + 12 - db
  const mark = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const frame =
      c.offset + Math.round(clamp((((e.clientX - r.left) * 240) / r.width - 6) / 228, 0, 1) * span)
    const db = clamp(Math.round((18 - ((e.clientY - r.top) * 84) / r.height) * 2) / 2, -60, 12)
    return { frame, db: Math.abs(db) <= 1 ? 0 : db }
  }
  const display = draft
    ? [...keys.filter((k) => k.frame !== draft.original && k.frame !== draft.point.frame), draft.point].sort(
        (a, b) => a.frame - b.frame,
      )
    : keys
  const curve = [
    { frame: c.offset, db: volumeDb(c.volume, c.offset) },
    ...display,
    { frame: end, db: volumeDb(c.volume, end) },
  ]
  const time = draft?.point.frame ?? now
  return (
    <InspectorSection
      className="volume-ui"
      heading={
        <>
          음량 키프레임 <span>{keys.length ? keys.length + '개' : '없음'}</span>
        </>
      }
    >
      {() => (
        <>
          <div className="volume-bar">
            <time>{at(c, seq(time)) ? tc(seq(time)) : '구간 밖'}</time>
            <Icon
              label="이전 음량 키프레임"
              icon={ChevronLeft}
              disabled={!prev}
              onClick={() => prev && seek(seq(prev.frame))}
            />
            <Icon
              label={here ? '음량 키프레임 삭제' : '음량 키프레임 추가'}
              active={here}
              icon={Diamond}
              disabled={!at(c, head)}
              onClick={() => save(now, here ? null : +value.toFixed(3))}
            />
            <Icon
              label="다음 음량 키프레임"
              icon={ChevronRight}
              disabled={!next}
              onClick={() => next && seek(seq(next.frame))}
            />
            <Icon
              label="음량 키프레임 초기화"
              icon={RotateCcw}
              size={14}
              disabled={!c.volume}
              onClick={() => dispatch({ type: 'volume', id: c.id, points: [], replace: true })}
            />
          </div>
          <svg
            viewBox="0 0 240 84"
            preserveAspectRatio="none"
            role="img"
            aria-label="클립 시간별 음량"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              const key = (e.target as SVGElement).getAttribute('data-frame')
              const original = key === null ? undefined : Number(key)
              set({
                original,
                point:
                  original === undefined ? mark(e) : { frame: original, db: volumeDb(c.volume, original) },
              })
            }}
            onPointerMove={(e) => {
              if (draft && e.currentTarget.hasPointerCapture(e.pointerId)) set({ ...draft, point: mark(e) })
            }}
            onPointerCancel={() => set(undefined)}
            onPointerUp={(e) => {
              if (!draft || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const { original, point } = draft
              set(undefined)
              const frame = seq(point.frame)
              if (original !== point.frame || volumeDb(c.volume, original) !== point.db) {
                dispatch({
                  type: 'volume',
                  id: c.id,
                  points: [
                    ...(original !== undefined && original !== point.frame
                      ? [{ frame: seq(original), db: null }]
                      : []),
                    { frame, db: point.db },
                  ],
                })
              }
              seek(frame)
            }}
          >
            {[0, -12, -24, -36, -48].map((n) => (
              <line
                key={n}
                x1="0"
                y1={y(n)}
                x2="240"
                y2={y(n)}
                stroke={n ? '#282d34' : '#4c545d'}
                strokeDasharray="3 2"
              />
            ))}
            <polyline
              fill="none"
              stroke="var(--mint)"
              strokeWidth="1.5"
              points={curve.map((k) => x(k.frame) + ',' + y(k.db)).join(' ')}
            />
            {at(c, seq(time)) && <line x1={x(time)} y1="0" x2={x(time)} y2="84" stroke="#ff757b" />}
            {display.map((k) => (
              <circle
                key={k.frame}
                data-frame={k.frame}
                cx={x(k.frame)}
                cy={y(k.db)}
                r={k.frame === time ? 4 : 3}
                fill={k.frame === time ? 'white' : 'var(--mint)'}
                stroke="#101719"
              />
            ))}
          </svg>
          <div className="property">
            <span>변화량</span>
            <fieldset disabled={!at(c, head)}>
              <NumberBox
                label="음량 키프레임 값"
                min={-60}
                max={12}
                unit="dB"
                value={draft?.point.db ?? +value.toFixed(2)}
                change={(db) => save(now, db)}
              />
            </fieldset>
          </div>
          <small>그래프를 눌러 추가하고 점을 끌어 옮기세요. 클립 음량에 더해지는 값입니다.</small>
        </>
      )}
    </InspectorSection>
  )
}
