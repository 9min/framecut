import { memo, useRef, useState, useLayoutEffect, type KeyboardEvent } from 'react'
import type { Sequence } from './sequences.ts'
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

const height = 35
const windowSize = 16
type Props = { options: Sequence[]; insert: (id: string) => void; inspect: (id: string) => void }
export const SequenceBin = memo(function SequenceBin({ options, insert, inspect }: Props) {
  const [row, scroll] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const pending = useRef<string>('')
  const size = options.length
  // Keep overscan above and below the three visible rows. Move the window
  // in small groups, not once per pixel or pointer event.
  const first = Math.max(0, Math.min(size - windowSize, Math.floor(row / 3) * 3 - 5))
  function restoreFocus() {
    if (!pending.current) return
    const button = box.current?.querySelector<HTMLButtonElement>(pending.current)
    if (button) {
      button.focus({ preventScroll: true })
      pending.current = ''
    }
  }
  useLayoutEffect(restoreFocus, [first, size])
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const el = e.target as HTMLElement
    const pos = Number(el.closest<HTMLElement>('[data-seq-index]')?.dataset.seqIndex)
    if (!Number.isSafeInteger(pos)) return
    const right = el.classList.contains('seq-view')
    const last = size - 1
    const jump: Record<string, number> = {
      ArrowUp: pos - 1,
      ArrowDown: pos + 1,
      Home: 0,
      End: last,
      PageUp: pos - 3,
      PageDown: pos + 3,
    }
    const tab = e.key === 'Tab'
    if (tab) {
      if (e.shiftKey ? right || !pos : !right || pos === last) return
    } else if (!Object.hasOwn(jump, e.key)) return
    e.preventDefault()
    e.stopPropagation()
    const to = Math.max(0, Math.min(last, tab ? pos + (e.shiftKey ? -1 : 1) : jump[e.key]))
    const viewport = e.currentTarget
    const top = viewport.scrollTop
    if (to * height < top) viewport.scrollTop = to * height
    else if ((to + 1) * height > top + viewport.clientHeight)
      viewport.scrollTop = (to + 1) * height - viewport.clientHeight
    const next = Math.floor(viewport.scrollTop / height)
    pending.current = '[data-seq-index="' + to + '"] .' + ((tab ? !right : right) ? 'seq-view' : 'seq-append')
    scroll(next)
    restoreFocus()
  }
  if (!size) return null
  return (
    <details open className="seq-bin">
      <summary>시퀀스 · {size}</summary>
      <div
        className="seq-scroll"
        ref={box}
        onScroll={(e) => scroll(Math.floor(e.currentTarget.scrollTop / height))}
        onKeyDown={key}
      >
        <div
          role="list"
          aria-label="시퀀스"
          style={{ boxSizing: 'border-box', height: size * height, paddingTop: first * height }}
        >
          {options.slice(first, first + windowSize).map((s, i) => (
            <div
              className="seq-bin-row"
              key={s.id}
              role="listitem"
              data-seq-index={first + i}
              aria-posinset={first + i + 1}
              aria-setsize={size}
              style={{ height }}
            >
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
        </div>
      </div>
    </details>
  )
})
