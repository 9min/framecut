import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Download,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { Icon } from './ui.tsx'
import { tc, type Project } from './model.ts'
import { noteKinds, noteLimit, noteLabels, type FrameNote, type NoteEdit, type NoteKind } from './notes.ts'
import { noteSheet } from './note-sheet.ts'
import { download } from './archive.ts'
import './notes.css'

const empty: FrameNote[] = []
const pageSize = 24
const statuses = ['전체', '미해결', '해결'] as const

export type DraftNote = { scope: string; kind: NoteKind; at?: number; text: string; editing?: string }
export function FrameNotes({
  draft,
  scope,
  request,
  p,
  head,
  frames,
  act,
  pause,
  seek,
  close,
}: {
  draft: { current: DraftNote | undefined }
  scope: string
  request: { id?: string }
  p: Project
  head: number
  frames: number
  act: (a: NoteEdit) => boolean
  pause: () => void
  seek: (n: number) => void
  close: () => void
}) {
  const notes = p.notes ?? empty
  const [key, choose] = useState(request.id)
  const saved = draft.current?.scope === scope ? draft.current : undefined
  const [editing, edit] = useState<string | undefined>(saved?.editing)
  const [text, write] = useState(saved?.text ?? '')
  const [kind, pick] = useState<NoteKind>(saved?.kind ?? 'edit')
  const [anchor, pin] = useState<number | undefined>(saved?.at)
  const at = anchor ?? head
  useLayoutEffect(() => {
    draft.current = text || editing ? { scope, kind, editing, text, at: anchor } : undefined
  }, [scope, kind, editing, text, anchor, draft])
  const [status, filter] = useState<(typeof statuses)[number]>('전체')
  const [category, select] = useState<NoteKind | ''>('')
  const [query, search] = useState('')
  const [page, show] = useState(0)
  const [issue, error] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const target = editing ? notes.find((n) => n.id === editing) : undefined
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return notes
      .map((n, i) => ({ n, number: i + 1 }))
      .filter(
        ({ n }) =>
          (status === '전체' || n.done === (status === '해결')) &&
          (!category || category === n.kind) &&
          (!q || (tc(n.frame) + ' ' + n.text).toLowerCase().includes(q)),
      )
  }, [notes, status, category, query])
  const position = visible.findIndex(({ n }) => n.id === key)
  const pages = Math.ceil(visible.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const displayed = visible.slice(current * pageSize, (current + 1) * pageSize)
  const unresolved = notes.filter((n) => !n.done).length
  const reset = () => {
    search('')
    filter('전체')
    select('')
    show(0)
  }
  useLayoutEffect(() => {
    if (request.id) {
      reset()
      choose(request.id)
    } else field.current?.focus()
  }, [request])
  useLayoutEffect(() => {
    if (position >= 0) show(Math.floor(position / pageSize))
  }, [key, position])
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [key, current, position])
  function visit(n: FrameNote) {
    choose(n.id)
    seek(Math.min(n.frame, Math.max(0, frames - 1)))
  }
  function step(dir: number) {
    const next =
      position < 0 ? (dir > 0 ? 0 : visible.length - 1) : (position + dir + visible.length) % visible.length
    if (visible[next]) visit(visible[next].n)
  }
  function done() {
    edit(undefined)
    pin(undefined)
    write('')
    error('')
  }
  function save() {
    if (!text.trim()) return
    if (editing && !target) {
      error('수정하던 메모가 없습니다. 취소 후 새로 작성하세요.')
      return
    }
    const op: NoteEdit = editing
      ? { type: 'editNote', id: editing, kind, text }
      : { type: 'addNote', frame: at, kind, text }
    if (act(op)) {
      done()
      field.current?.blur()
      if (!editing) {
        reset()
        choose(undefined)
        show(Math.floor(notes.filter((n) => n.frame <= at).length / pageSize))
      }
    }
  }
  return (
    <aside className="inspector panel notes-panel" aria-label="검토 메모">
      <div className="inspector-head">
        <b>검토 메모</b>
        <span className="notes-open">미해결 {unresolved}</span>
        <Icon
          icon={Download}
          size={16}
          className="right"
          label="표시된 메모 CSV 저장"
          disabled={!visible.length}
          onClick={() =>
            download(
              new Blob(
                [
                  noteSheet(
                    visible.map((x) => x.n),
                    frames,
                  ),
                ],
                { type: 'text/csv;charset=utf-8' },
              ),
              'Framecut-notes.csv',
            )
          }
        />
        <Icon icon={X} label="메모 닫기" onClick={close} />
      </div>
      <div className="notes-scroll">
        <div className="note-compose" data-kind={kind}>
          <div className="note-line">
            <i />
            <select value={kind} aria-label="메모 분류" onChange={(e) => pick(e.target.value as NoteKind)}>
              {noteKinds.map((k) => (
                <option value={k} key={k}>
                  {noteLabels[k]}
                </option>
              ))}
            </select>
            <span className="right">{editing ? '수정 중' : ''}</span>
            {!editing && at !== head && head < frames && (
              <Icon icon={MapPin} label="작성 시점을 재생 위치로 변경" size={14} onClick={() => pin(head)} />
            )}
            <time>{tc(target?.frame ?? at)}</time>
          </div>
          <textarea
            aria-label="검토 메모 내용"
            rows={2}
            maxLength={noteLimit}
            placeholder="이 프레임에서 수정할 내용"
            value={text}
            onFocus={pause}
            onChange={(e) => {
              write(e.target.value)
              error('')
              if (!editing) pin(e.target.value ? at : undefined)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                save()
              }
              if (e.key === 'Escape') {
                if (editing) done()
                field.current?.blur()
              }
            }}
            ref={field}
          />
          <div className="note-line">
            <small>{text.length ? text.length + ' / ' + noteLimit : '⌘ / Ctrl + Enter'}</small>
            {editing && (
              <button className="secondary right" onClick={done}>
                취소
              </button>
            )}
            <button
              className={editing ? 'primary' : 'primary right'}
              onClick={save}
              disabled={!text.trim() || (!editing && at >= frames)}
            >
              {editing ? <Check size={14} /> : <Plus size={14} />}
              {editing ? '수정 저장' : '메모 추가'}
            </button>
          </div>
          {issue && <p role="alert">{issue}</p>}
          {!editing && at >= frames && <small>시퀀스 안의 프레임을 선택하세요.</small>}
        </div>
        <div className="notes-filter">
          <div className="note-line">
            <label>
              <Search size={14} />
              <input
                type="search"
                placeholder="내용, 타임코드"
                aria-label="메모 검색"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  show(0)
                }}
              />
            </label>
            <select
              value={category}
              aria-label="메모 분류 필터"
              onChange={(e) => {
                select(e.target.value as NoteKind | '')
                show(0)
              }}
            >
              <option value="">모든 분류</option>
              {noteKinds.map((k) => (
                <option key={k} value={k}>
                  {noteLabels[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="note-line">
            {statuses.map((s) => (
              <button
                key={s}
                aria-pressed={status === s}
                onClick={() => {
                  filter(s)
                  show(0)
                }}
              >
                {s}
                {s === status ? ' ' + visible.length : ''}
              </button>
            ))}
            <Icon
              icon={ArrowUp}
              label="이전 메모"
              disabled={!visible.length}
              className="right"
              size={15}
              onClick={() => step(-1)}
            />
            <Icon
              icon={ArrowDown}
              label="다음 메모"
              disabled={!visible.length}
              size={15}
              onClick={() => step(1)}
            />
          </div>
        </div>
        <div className="note-list" ref={list}>
          {displayed.map(({ n, number }) => {
            const warning = n.frame >= frames ? '시퀀스 밖' : n.displaced ? '리플 편집점' : ''
            const label = number + '번 메모 '
            return (
              <article key={n.id} data-kind={n.kind} data-done={n.done} aria-current={key === n.id}>
                <div className="note-line">
                  <Icon
                    icon={n.done ? CheckCircle2 : Circle}
                    size={16}
                    label={label + (n.done ? '다시 열기' : '해결')}
                    onClick={() => act({ type: 'editNote', id: n.id, done: !n.done })}
                  />
                  <button aria-label={label + '위치로 이동'} onClick={() => visit(n)}>
                    <time>{tc(n.frame)}</time>
                  </button>
                  <span className="note-tag">{noteLabels[n.kind]}</span>
                  <small className="right">#{number}</small>
                </div>
                <button className="note-copy" onClick={() => visit(n)}>
                  {n.text}
                </button>
                <div className="note-line">
                  <small className={warning ? 'displaced' : ''}>
                    {warning || (n.done ? '해결' : '미해결')}
                  </small>
                  <Icon
                    icon={MapPin}
                    className="right"
                    size={14}
                    label={label + '재생 위치로 옮기기'}
                    disabled={head >= frames || (!n.displaced && n.frame === head)}
                    onClick={() => act({ type: 'editNote', id: n.id, frame: head })}
                  />
                  <Icon
                    icon={Pencil}
                    size={14}
                    label={label + '수정'}
                    onClick={() => {
                      if (editing === n.id) {
                        field.current?.focus()
                        return
                      }
                      if (text.trim()) {
                        error('작성 중인 메모를 먼저 저장하거나 비워 주세요.')
                        field.current?.focus()
                        return
                      }
                      visit(n)
                      edit(n.id)
                      pin(undefined)
                      write(n.text)
                      pick(n.kind)
                      field.current?.focus()
                    }}
                  />
                  <Icon
                    icon={Trash2}
                    size={14}
                    label={label + '삭제'}
                    onClick={() => {
                      if (act({ type: 'removeNote', id: n.id }) && editing === n.id) done()
                    }}
                  />
                </div>
              </article>
            )
          })}
          {!visible.length && (
            <div className="no-notes">
              <b>{notes.length ? '일치하는 메모가 없습니다' : '아직 검토 메모가 없습니다'}</b>
              {notes.length ? (
                <button className="secondary" onClick={reset}>
                  필터 초기화
                </button>
              ) : (
                <p>
                  재생 중 <kbd>R</kbd>을 누르면 화면이 멈추고
                  <br />
                  해당 프레임에 메모를 남길 수 있습니다.
                </p>
              )}
            </div>
          )}
          {pages > 1 && (
            <div className="note-line note-pages">
              <button disabled={!current} onClick={() => show(current - 1)}>
                이전
              </button>
              {current + 1} / {pages}
              <button disabled={current >= pages - 1} onClick={() => show(current + 1)}>
                다음
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}
