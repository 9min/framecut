import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { Modal, NumberBox, Icon } from './ui.tsx'
import { sequenceUses } from './sequence-uses.ts'
import { clamp, tc, type Project } from './model.ts'
import './sequence-uses.css'

const pageSize = 8
type Props = {
  p: Project
  sequence: string
  initial: number
  close: () => void
  go: (id: string, f: number) => void
}
export function SequenceUses({ p, sequence, initial, go, close }: Props) {
  const { uses, name, frames } = useMemo(() => sequenceUses(p, sequence), [p, sequence])
  const [frame, set] = useState(() => clamp(initial, 0, Math.max(0, frames - 1)))
  const [only, filter] = useState(false)
  const [page, choose] = useState(0)
  const hits = useMemo(() => uses.filter((u) => u.from <= frame && frame < u.to), [uses, frame])
  const rows = only ? hits : uses
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const index = clamp(page, 0, pages - 1)
  return (
    <Modal title="시퀀스 사용 위치" close={close}>
      <div className="usage-list">
        <div className="usage-summary">
          <strong title={name}>{name}</strong>
          <b>메인 배치 {uses.length}곳</b>
        </div>
        <div className="usage-filter">
          <NumberBox
            prefix="내부"
            label="시퀀스 안의 프레임"
            value={frame}
            min={0}
            max={Math.max(0, frames - 1)}
            unit="f"
            change={(n) => {
              set(Math.round(n))
              choose(0)
            }}
          />
          <time>{tc(frame)}</time>
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => {
                filter(e.target.checked)
                choose(0)
              }}
            />
            이 장면만 · {hits.length}곳
          </label>
        </div>
        <p>
          메인의 구간을 누르면 해당 배치로 이동합니다. 선택한 장면이 들어 있는 구간은 그 장면으로 바로
          이동합니다.
        </p>
        {rows.slice(index * pageSize, (index + 1) * pageSize).map((row, i) => {
          const match = row.from <= frame && frame < row.to
          const at = match ? row.a + frame - row.from : row.a
          return (
            <button
              className="usage-row"
              key={row.via.join('/')}
              data-at={at}
              data-match={match}
              aria-label={index * pageSize + i + 1 + '번 배치로 이동'}
              onClick={() => go(row.clipId, at)}
            >
              <span>{row.lane}</span>
              <div>
                <strong>
                  {tc(row.a)} – {tc(row.b)}
                </strong>
                <small>
                  내부 {row.from}–{row.to - 1}f · {row.via.length}단계{row.hidden ? ' · 숨김' : ''}
                </small>
              </div>
              <time>{match ? tc(at) : '첫 장'}</time>
              <ArrowUpRight size={14} />
            </button>
          )
        })}
        {!rows.length && (
          <p role="status">{only ? '이 장면이 들어간 배치가 없습니다.' : '메인에 연결된 배치가 없습니다.'}</p>
        )}
        {pages > 1 && (
          <div className="usage-pages">
            <Icon
              label="이전 배치 목록"
              icon={ChevronLeft}
              disabled={!index}
              onClick={() => choose(index - 1)}
            />
            {index + 1} / {pages}
            <Icon
              label="다음 배치 목록"
              icon={ChevronRight}
              disabled={index + 1 === pages}
              onClick={() => choose(index + 1)}
            />
          </div>
        )}
        <p>
          각 단계에서 잘라낸 구간은 제외합니다. 트랙 숨김과 클립 비활성화는 표시하며 다른 트랙이 화면을
          가리는지는 계산하지 않습니다.
        </p>
      </div>
    </Modal>
  )
}
