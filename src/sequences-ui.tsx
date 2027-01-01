import { ChevronLeft, ChevronDown, ListVideo, Plus, PanelsTopLeft } from 'lucide-react'
import { tc, type Project } from './model.ts'
import './sequences.css'
export function SequenceBack({ p, back, overview }: { p: Project; back: () => void; overview: () => void }) {
  const path = p.focus!.path.map((x) => p.sequences?.find((s) => s.id === x.seq)?.name)
  const name = path.at(-1)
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
        onClick={overview}
      >
        <ChevronDown size={15} />
      </button>
    </div>
  )
}
export function SequenceBin({
  p,
  insert,
  inspect,
  query,
}: {
  p: Project
  insert: (id: string) => void
  inspect: (id: string) => void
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
        <div key={s.id} className="seq-bin-row">
          <button
            className="seq-append"
            title={s.name + ' · 타임라인 끝에 배치'}
            aria-label={s.name + ' 시퀀스 추가'}
            onClick={() => insert(s.id)}
          >
            <ListVideo size={16} />
            <span>{s.name}</span>
            <small>{tc(s.frames)}</small>
            <Plus size={15} />
          </button>
          <button
            className="seq-view"
            aria-haspopup="dialog"
            onClick={() => inspect(s.id)}
            title="원본 모니터에서 구간 선택"
            aria-label={s.name + ' 시퀀스 구간 선택'}
          >
            <PanelsTopLeft size={15} />
            구간
          </button>
        </div>
      ))}
    </details>
  )
}
