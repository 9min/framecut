import { ChevronLeft, ChevronDown, CornerLeftUp, Layers, ListVideo, Plus } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from './ui.tsx'
import { parentPositions } from './sequences.ts'
import { tc, type Project } from './model.ts'
import './sequences.css'

type JumpProps = { p: Project; head: number; back: (depth?: number) => void; pause: () => void }
export function SequenceBack({ p, head, back, pause }: JumpProps) {
  const [opened, show] = useState(false)
  const path = p.focus!.path.map((x) => p.sequences?.find((s) => s.id === x.seq)?.name)
  const name = path.at(-1)
  const parents = opened ? parentPositions(p, head) : []
  return (
    <div className="seq-nav">
      <button
        className="seq-back"
        aria-label="상위 시퀀스로"
        title={[p.title, ...path].join(' / ') + ' · 상위로 이동'}
        onClick={() => back()}
      >
        <ChevronLeft size={16} />
        <span>{name}</span>
        <small>{path.length}단계</small>
      </button>
      <button
        className="seq-levels"
        aria-label="시퀀스 경로"
        aria-haspopup="dialog"
        title="시퀀스 경로"
        onClick={() => {
          pause()
          show(true)
        }}
      >
        <ChevronDown size={15} />
      </button>
      {opened &&
        createPortal(
          <Modal title="시퀀스 경로" close={() => show(false)}>
            <div className="path-tree">
              <p>돌아갈 시퀀스를 선택하세요. 오른쪽은 각 편집본에서 재생을 시작할 위치입니다.</p>
              {parents.map(({ depth, name, head, edge }) => (
                <button
                  key={depth}
                  data-depth={depth}
                  aria-label={depth === 0 ? '메인 시퀀스로' : depth + '단계 시퀀스로'}
                  onClick={() => {
                    show(false)
                    back(depth)
                  }}
                >
                  <span>{depth === 0 ? '메인' : depth + '단계'}</span>
                  <strong title={name}>{name}</strong>
                  <time>
                    {edge && <small>{edge === 'start' ? '첫 장' : '끝 장'}</small>}
                    {tc(head)}
                  </time>
                  <CornerLeftUp size={14} />
                </button>
              ))}
              <div className="path-current" aria-current="location">
                <span>{path.length}단계</span>
                <strong title={name}>{name}</strong>
                <time>{tc(head)}</time>
                <Layers size={14} />
              </div>
              {parents.some((x) => x.edge) && (
                <small>잘라낸 구간에 있을 때는 가장 가까운 끝점으로 맞춥니다.</small>
              )}
            </div>
          </Modal>,
          document.body,
        )}
    </div>
  )
}
export function SequenceBin({
  p,
  insert,
  query,
}: {
  p: Project
  insert: (id: string) => void
  query: string
}) {
  const options = p.sequences?.filter(
    (x) => !p.focus?.path.some((a) => a.seq === x.id) && x.name.toLowerCase().includes(query.toLowerCase()),
  )
  if (!options?.length) return null
  return (
    <details open className="seq-bin">
      <summary>시퀀스 · {options.length}</summary>
      {options.map((s) => (
        <button
          key={s.id}
          title={s.name + ' · 타임라인 끝에 배치'}
          aria-label={s.name + ' 시퀀스 추가'}
          onClick={() => insert(s.id)}
        >
          <ListVideo size={16} />
          <span>{s.name}</span>
          <small>{tc(s.frames)}</small>
          <Plus size={15} />
        </button>
      ))}
    </details>
  )
}
