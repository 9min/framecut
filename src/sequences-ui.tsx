import { useState } from 'react'
import { ChevronLeft, Layers, ListVideo, Plus } from 'lucide-react'
import { tc, type Project, type Action } from './model.ts'
import { members } from './selection.ts'
import { Modal } from './ui.tsx'
import { expansion } from './expand-sequence.ts'
import { sequenceEdit, independentTarget } from './sequences.ts'
import './sequences.css'

export function NestDialog({
  p,
  ids,
  act,
  close,
}: {
  p: Project
  ids: string[]
  act: (a: Action) => boolean
  close: () => void
}) {
  const [name, setName] = useState('시퀀스 ' + String((p.sequences?.length ?? 0) + 1).padStart(2, '0'))
  const clips = members(p, ids)
  const op = { type: 'nest' as const, ids, name }
  let issue = '',
    lane = ''
  try {
    if (!name.trim()) throw Error('시퀀스 이름을 입력하세요.')
    lane = sequenceEdit(p, op).clips.at(-1)!.lane
  } catch (e) {
    issue = (e as Error).message
  }
  return (
    <Modal title="시퀀스 중첩" close={close}>
      <form
        className="nest-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!issue && act(op)) close()
        }}
      >
        <label>
          이름
          <input
            maxLength={80}
            autoFocus
            aria-label="시퀀스 이름"
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div>
          <Layers size={16} />
          {clips.length}개 클립 · {new Set(clips.map((c) => c.lane)).size}트랙 {lane && ' → ' + lane}
        </div>
        <p>
          한 클립으로 묶고 더블클릭해서 내부를 편집합니다. 같은 시퀀스를 다시 배치하면 편집 내용이 함께
          바뀝니다.
        </p>
        {issue && (
          <p className="warning" role="alert">
            {issue}
          </p>
        )}
        <footer>
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary" disabled={!!issue}>
            중첩 만들기
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function SequenceBack({ p, back }: { p: Project; back: () => void }) {
  const path = p.focus!.path.map((x) => p.sequences?.find((s) => s.id === x.seq)?.name)
  return (
    <button
      className="seq-back"
      aria-label="상위 시퀀스로"
      title={[p.title, ...path].join(' / ') + ' · 상위로 이동'}
      onClick={back}
    >
      <ChevronLeft size={16} />
      <span>{path.at(-1)}</span>
      <small>{path.length}단계</small>
    </button>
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

export function IndependentDialog({
  p,
  id,
  act,
  close,
}: {
  p: Project
  id: string
  act: (a: Action) => boolean
  close: () => void
}) {
  const [name, setName] = useState(() => independentTarget(p, id).name)
  let issue = ''
  try {
    independentTarget(p, id, name)
  } catch (error) {
    issue = (error as Error).message
  }
  return (
    <Modal title="이 배치만 따로 편집하기" close={close}>
      <form
        className="nest-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!issue && act({ type: 'independentSequence', id, name })) close()
        }}
      >
        <label>
          이름
          <input
            aria-label="독립 사본 이름"
            maxLength={80}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        <div>
          <Layers size={16} />
          하위 시퀀스 포함 · 원본 파일 공유
        </div>
        <p>
          선택한 클립의 위치, 길이와 효과를 유지합니다. 사본을 열어 편집해도 기존 시퀀스는 그대로 남습니다.
        </p>
        {p.focus && (
          <p>지금 열어 둔 상위 시퀀스를 다른 곳에서도 사용하면 그 배치에는 같은 변경이 반영됩니다.</p>
        )}
        {issue && (
          <p role="alert" className="warning">
            {issue}
          </p>
        )}
        <footer>
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary" disabled={!!issue}>
            사본으로 교체
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function ExpandDialog({
  p,
  id,
  act,
  close,
}: {
  p: Project
  id: string
  act: (a: Action) => boolean
  close: () => void
}) {
  let info: ReturnType<typeof expansion> | undefined
  let issue = ''
  try {
    info = expansion(p, id)
  } catch (e) {
    issue = (e as Error).message
  }
  const nested = info?.parts.filter((c) => c.sequence).length ?? 0
  return (
    <Modal title="시퀀스 펼치기" close={close}>
      <div className="nest-form">
        {info && (
          <>
            <b className="expand-name">
              {info.source.name} · {info.parts.length}개 클립
            </b>
            <div className="expand-bars">
              <div className="expand-time">
                <span>{tc(info.entry.start)}</span>
                <span>{tc(info.entry.start + info.entry.len)}</span>
              </div>
              {info.lanes.map((lane) => {
                const { entry, parts } = info
                const list = parts.filter((c) => c.lane === lane)
                return (
                  <div className="expand-row" key={lane}>
                    <b>{lane}</b>
                    <svg
                      viewBox={'0 0 ' + entry.len + ' 14'}
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={lane + ' ' + list.length + '개 클립'}
                    >
                      <path
                        d={list
                          .map((c) => 'M' + (c.start - entry.start) + ' 1h' + c.len + 'v12h-' + c.len + 'Z')
                          .join('')}
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    <span>{list.length}</span>
                  </div>
                )
              })}
            </div>
            {!!info.added.length && <p>추가할 트랙 · {info.added.join(' · ')}</p>}
            <p>
              선택한 구간을 원래 트랙에 복사하고 이 배치를 교체합니다. 원본 시퀀스와 다른 배치는 유지됩니다.
            </p>
            {nested > 0 && <p>안쪽에 있는 중첩 시퀀스 {nested}개는 묶인 상태로 남습니다.</p>}
            {p.focus && <p>현재 편집 중인 상위 시퀀스를 공유하는 모든 배치가 함께 바뀝니다.</p>}
          </>
        )}
        {issue && (
          <p role="alert" className="warning">
            {issue}
          </p>
        )}
        <footer>
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!info}
            onClick={() => {
              if (info && act({ type: 'expandSequence', id })) close()
            }}
          >
            개별 컷으로 펼치기
          </button>
        </footer>
      </div>
    </Modal>
  )
}
