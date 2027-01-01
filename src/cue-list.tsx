import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { tc, type Clip } from './model.ts'

const row = 46
const visible = 5,
  buffer = 5
// Keep the scroll range stable as the mounted buttons change, even for
// multiline dialogue. The editor shows the complete cue on activation.
export function CueList({ items, jump }: { items: Clip[]; jump: (clip: Clip) => void }) {
  const list = useRef<HTMLDivElement>(null)
  const pending = useRef<number | null>(null)
  const [scroll, setScroll] = useState(0)
  const count = items.length
  const top = Math.min(Math.max(0, count - visible), scroll)
  const first = Math.max(0, top - buffer)
  const end = Math.min(count, top + visible + buffer)
  useLayoutEffect(() => {
    if (pending.current === null) return
    list.current?.querySelector<HTMLButtonElement>('[data-index="' + pending.current + '"]')?.focus()
    pending.current = null
  })
  function focus(i: number) {
    const box = list.current!
    const next = Math.max(0, Math.min(count - 1, i))
    const ahead = Math.max(0, (next + 1) * row - box.clientHeight)
    const y = Math.max(ahead, Math.min(next * row, box.scrollTop))
    box.scrollTop = y
    const index = Math.floor(box.scrollTop / row)
    if (index === scroll) box.querySelector<HTMLButtonElement>('[data-index="' + next + '"]')?.focus()
    else {
      pending.current = next
      setScroll(index)
    }
  }
  return (
    <div
      className="cues"
      ref={list}
      role="group"
      aria-label="자막 목록"
      onScroll={(e) => {
        const next = Math.floor(e.currentTarget.scrollTop / row)
        // A scrollbar jump can skip the entire buffer in a single event.
        if (Math.abs(next - scroll) > buffer) flushSync(() => setScroll(next))
        else if (next !== scroll) setScroll(next)
      }}
      style={{ height: Math.min(visible, Math.max(1, count)) * row }}
    >
      {!count ? (
        <p>검색 결과가 없습니다.</p>
      ) : (
        <div style={{ height: count * row, position: 'relative' }}>
          {items.slice(first, end).map((c, i) => {
            const n = first + i
            return (
              <button
                key={c.id}
                data-index={n}
                style={{ height: row, top: n * row }}
                title={c.text}
                aria-label={tc(c.start) + ' ' + c.text}
                onClick={() => jump(c)}
                onKeyDown={(e) => {
                  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
                  const destination: Record<string, number> = {
                    ArrowUp: n - 1,
                    ArrowDown: n + 1,
                    PageUp: n - visible,
                    PageDown: n + visible,
                    Home: 0,
                    End: count - 1,
                  }
                  if (!(e.key in destination)) return
                  e.preventDefault()
                  e.stopPropagation()
                  focus(destination[e.key])
                }}
              >
                <time>{tc(c.start)}</time>
                <span>{c.text}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
