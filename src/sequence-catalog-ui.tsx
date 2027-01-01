import { useState, useMemo } from 'react'
import { ListVideo, Trash2, Pencil, Search, Copy, PanelsTopLeft } from 'lucide-react'
import { catalog, type ManageSequence } from './sequence-catalog.ts'
import { copyName } from './sequences.ts'
import { type Project, tc } from './model.ts'
import { Modal } from './ui.tsx'
import './sequence-catalog.css'

type Props = {
  p: Project
  initial?: string
  apply: (op: ManageSequence) => boolean
  inspect: (id: string) => void
  close: () => void
}
const canonical = (s: string) => s.trim().normalize('NFC').toLowerCase()
export function SequenceCatalog({ p, initial, apply, inspect, close }: Props) {
  const rows = useMemo(() => [...catalog(p).rows.values()], [p])
  const [id, pick] = useState(initial)
  const [query, search] = useState('')
  const [loose, filter] = useState(false)
  const [mode, change] = useState<ManageSequence['action']>()
  const [name, set] = useState('')
  const [note, report] = useState('')
  const size = 12
  const [wanted, follow] = useState('')
  const [page, go] = useState(() =>
    Math.max(0, Math.floor(rows.findIndex((x) => x.sequence.id === initial) / size)),
  )
  const unused = rows.filter((r) => !r.count && !r.open)
  const results = (loose ? unused : rows).filter((r) => canonical(r.sequence.name).includes(canonical(query)))
  const index = Math.min(page, Math.max(0, Math.ceil(results.length / size) - 1))
  const selected =
    results.find((r) => r.sequence.id === id) ??
    (wanted ? results.find((r) => r.sequence.name === wanted) : undefined) ??
    (!mode ? results[index * size] : undefined)
  const s = selected?.sequence
  const names = useMemo(() => new Set(rows.map((r) => r.sequence.name)), [rows])
  const issue =
    mode !== 'deleteUnused' &&
    (!name.trim()
      ? '이름을 입력하세요.'
      : [...names].some((n) => n.normalize('NFC') === name.trim().normalize('NFC'))
        ? '이미 사용 중인 이름입니다.'
        : '')
  function reset() {
    follow('')
    change(undefined)
    report('')
  }
  function begin(next: ManageSequence['action']) {
    if (!s) return
    pick(s.id)
    follow('')
    change(next)
    report('')
    set(next === 'duplicate' ? copyName(names, s.name) : s.name)
  }
  function submit() {
    if (!mode || !s || issue) return
    const next = name.trim()
    if (
      !apply({
        type: 'manageSequence',
        sequence: s.id,
        action: mode,
        ...(mode !== 'deleteUnused' ? { name: next } : {}),
      })
    ) {
      report('적용하지 못했습니다. 시퀀스와 트랙 잠금을 확인하세요.')
      return
    }
    if (mode === 'deleteUnused') {
      pick(undefined)
      report(s.name + ' 시퀀스를 제거했습니다.')
    } else {
      search('')
      filter(false)
      // Sequence IDs are allocated by the editor, not by the catalog.
      if (mode === 'duplicate') {
        pick(undefined)
        follow(next)
        go(Math.floor(rows.length / size))
        report(next + ' 사본을 만들었습니다. 미디어 목록에서 배치하세요.')
      } else {
        pick(s.id)
        go(Math.floor(rows.indexOf(selected) / size))
        report(next + ' 이름을 저장했습니다.')
      }
    }
    change(undefined)
  }
  return (
    <Modal title="시퀀스 관리" close={close}>
      <div className="seq-catalog">
        <div className="catalog-list">
          <label className="seq-query">
            <Search size={15} />
            <input
              type="search"
              aria-label="시퀀스 검색"
              placeholder="시퀀스 검색"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                go(0)
                pick(undefined)
                reset()
              }}
            />
          </label>
          <div className="catalog-filter">
            {[false, true].map((v, i) => (
              <button
                key={i}
                aria-pressed={loose === v}
                onClick={() => {
                  filter(v)
                  go(0)
                  pick(undefined)
                  reset()
                }}
              >
                {v ? '미사용 ' + unused.length : '전체 ' + rows.length}
              </button>
            ))}
          </div>
          <div className="catalog-rows">
            {results.slice(index * size, (index + 1) * size).map((r) => (
              <button
                key={r.sequence.id}
                aria-pressed={s?.id === r.sequence.id}
                onClick={() => {
                  pick(r.sequence.id)
                  reset()
                }}
              >
                <ListVideo size={16} />
                <span title={r.sequence.name}>{r.sequence.name}</span>
                <small>{r.open ? '편집 중' : r.count ? r.count + '곳' : '미사용'}</small>
              </button>
            ))}
            {!results.length && <p>해당 시퀀스가 없습니다.</p>}
          </div>
          {results.length > size && (
            <footer>
              <button
                disabled={!index}
                onClick={() => {
                  go(index - 1)
                  pick(results[(index - 1) * size].sequence.id)
                  reset()
                }}
              >
                이전
              </button>
              <span>
                {index + 1} / {Math.ceil(results.length / size)}
              </span>
              <button
                disabled={(index + 1) * size >= results.length}
                onClick={() => {
                  go(index + 1)
                  pick(results[(index + 1) * size].sequence.id)
                  reset()
                }}
              >
                다음
              </button>
            </footer>
          )}
        </div>
        <div className="catalog-info">
          {s && selected ? (
            <>
              <h3>{s.name}</h3>
              <p>
                {tc(s.frames)} · 내부 {s.clips.length}컷 · 직접 배치 {selected.count}곳
              </p>
              {!mode ? (
                <>
                  <div className="catalog-parents">
                    {selected.parents.map((t) => (
                      <div key={t.id}>
                        <span>{t.name}</span>
                        <small>
                          {t.locked && t.locked + ' 잠김 · '}
                          {t.count}곳
                        </small>
                      </div>
                    ))}
                    {!selected.count && <p>아직 다른 타임라인에서 사용하지 않습니다.</p>}
                  </div>
                  {selected.locked && <small>이름을 바꾸려면 {selected.locked} 잠금을 해제하세요.</small>}
                  <div className="catalog-actions">
                    <button
                      className="secondary"
                      disabled={!!selected.locked}
                      onClick={() => begin('rename')}
                    >
                      <Pencil size={14} />
                      이름 변경
                    </button>
                    <button className="secondary" onClick={() => begin('duplicate')}>
                      <Copy size={14} />
                      독립 복제
                    </button>
                    <button
                      className="secondary"
                      disabled={!!selected.count || selected.open}
                      onClick={() => begin('deleteUnused')}
                    >
                      <Trash2 size={14} />
                      미사용 제거
                    </button>
                    <button className="primary" disabled={selected.open} onClick={() => inspect(s.id)}>
                      <PanelsTopLeft size={15} />
                      구간 선택
                    </button>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    submit()
                  }}
                >
                  {mode === 'deleteUnused' ? (
                    <p>
                      이 시퀀스를 목록에서 제거합니다. 하위 시퀀스와 원본 미디어는 보존됩니다. 편집 화면에서
                      실행 취소할 수 있습니다.
                    </p>
                  ) : (
                    <>
                      <label>
                        {mode === 'duplicate' ? '사본 이름' : '새 이름'}
                        <input
                          value={name}
                          ref={focusName}
                          maxLength={80}
                          onChange={(e) => set(e.target.value)}
                        />
                      </label>
                      <p>
                        {mode === 'duplicate'
                          ? '하위 시퀀스도 독립적으로 복제합니다. 원본 파일은 함께 사용하며 타임라인에 자동으로 놓이지 않습니다.'
                          : '기존 이름을 쓰던 배치에 함께 반영됩니다. 개별 이름은 유지됩니다.'}
                      </p>
                      {issue && <small role="alert">{issue}</small>}
                    </>
                  )}
                  <footer>
                    <button type="button" className="secondary" onClick={reset}>
                      취소
                    </button>
                    <button className="primary" disabled={!!issue} type="submit">
                      {mode === 'deleteUnused'
                        ? '시퀀스 제거'
                        : mode === 'duplicate'
                          ? '사본 만들기'
                          : '이름 저장'}
                    </button>
                  </footer>
                </form>
              )}
            </>
          ) : (
            <p>관리할 시퀀스를 선택하세요.</p>
          )}
          {note && <p role="status">{note}</p>}
        </div>
      </div>
    </Modal>
  )
}
const focusName = (field: HTMLInputElement | null) => {
  if (field) {
    field.focus()
    field.select()
  }
}
