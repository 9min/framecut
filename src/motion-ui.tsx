import { ChevronLeft, ChevronRight, Diamond, DiamondPlus, RotateCcw } from 'lucide-react'
import { at, tc, type Clip } from './model.ts'
import { Icon } from './ui.tsx'
import { pose, type Curve, type MotionEdit } from './motion.ts'

export function MotionUI({
  c,
  head,
  dispatch,
  seek,
}: {
  c: Clip
  head: number
  dispatch: (a: MotionEdit) => void
  seek: (f: number) => void
}) {
  const keys = c.motion || []
  const id = c.id
  const frames = keys.map((k) => k.frame + c.start - c.offset).filter((f) => at(c, f))
  const prev = frames.findLast((f) => f < head),
    next = frames.find((f) => f > head)
  const here = frames.includes(head),
    inside = at(c, head)
  const set = (curve?: Curve) => dispatch({ type: 'keyframe', id, frame: head, patch: {}, curve })
  return (
    <div className="motion">
      <div className="motion-row">
        <span title="크기, 위치, 회전, 불투명도를 시간에 따라 변경">키프레임</span>
        <Icon
          icon={ChevronLeft}
          size={14}
          label="이전 키프레임"
          disabled={prev === undefined}
          onClick={() => seek(prev!)}
        />
        <Icon
          icon={here ? Diamond : DiamondPlus}
          size={15}
          label={here ? '현재 키프레임 삭제' : '키프레임 추가'}
          active={here}
          disabled={!inside}
          onClick={() => (here ? dispatch({ type: 'removeKey', id, frame: head }) : set())}
        />
        <Icon
          icon={ChevronRight}
          size={14}
          label="다음 키프레임"
          disabled={next === undefined}
          onClick={() => seek(next!)}
        />
        {keys.length > 0 && (
          <>
            <select
              aria-label="모션 보간"
              title="현재 위치에서 다음 키프레임까지"
              value={pose(c, head).curve}
              disabled={!inside}
              onChange={(e) => set(e.target.value as Curve)}
            >
              <option value="smooth">부드럽게</option>
              <option value="linear">선형</option>
              <option value="hold">유지</option>
            </select>
            <Icon
              icon={RotateCcw}
              size={13}
              label="모션 초기화"
              onClick={() => dispatch({ type: 'resetMotion', id })}
            />
          </>
        )}
      </div>
      {keys.length > 0 && (
        <div className="key-track">
          {frames.map((f) => (
            <button
              key={f}
              style={{ left: ((f - c.start) / Math.max(1, c.len - 1)) * 100 + '%' }}
              aria-label={tc(f) + ' 키프레임으로 이동'}
              title={tc(f)}
              className={f === head ? 'on' : ''}
              onClick={() => seek(f)}
            />
          ))}
          {inside && <i style={{ left: ((head - c.start) / Math.max(1, c.len - 1)) * 100 + '%' }} />}
        </div>
      )}
      {!inside && <small>클립 안에 재생 헤드를 놓으세요.</small>}
      {inside && keys.length > 0 && <small>변형과 불투명도를 바꾸면 현재 위치에 기록됩니다.</small>}
    </div>
  )
}
