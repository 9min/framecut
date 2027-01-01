import { useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  LocateFixed,
  ArrowRightToLine,
  ArrowRight,
  Minus,
  Plus,
} from 'lucide-react'
import { Icon, Modal } from './ui.tsx'
import { tc, clamp, duration, type Project, type Range } from './model.ts'
import { markerBatch, type MarkerEdit } from './marker-edits.ts'
import { lowerBound, markerIndex } from './markers.ts'
import './marker-list.css'

type Props = {
  p: Project
  head: number
  range?: Range
  close: () => void
  seek: (frame: number) => void
  apply: (op: MarkerEdit) => void
}
const batch = 8
const fmt = (n: number) => n.toLocaleString('ko-KR')
const actions = { shift: '이동', thin: '간격 정리', remove: '삭제' }
export function MarkerList({ p, head, range, close, seek, apply }: Props) {
  const points = markerIndex(p.markers)
  const end = duration(p)
  const count = points.length
  const near = clamp(lowerBound(points, head), 0, Math.max(0, count - 1))
  const [anchor, setAnchor] = useState(near)
  const [focus, setFocus] = useState(near)
  const [page, turn] = useState(Math.floor(near / batch))
  const [change, setChange] = useState<MarkerEdit['mode']['kind']>('shift')
  const [offset, shift] = useState('0')
  const [period, divide] = useState('2')
  const [keepLast, keep] = useState(true)
  const first = Math.min(anchor, focus),
    last = Math.max(anchor, focus)
  const a = points[first],
    b = points[last]
  const n = last - first + 1
  const ra = range ? lowerBound(points, range.a) : 0
  const rb = range ? lowerBound(points, range.b) - 1 : -1
  const pages = Math.ceil(count / batch)
  const select = (i: number, until = i) => {
    setAnchor(i)
    setFocus(until)
    turn(Math.floor(until / batch))
  }
  const proposal = useMemo(() => {
    if (!count || a === undefined || b === undefined) return {}
    const mode: MarkerEdit['mode'] =
      change === 'shift'
        ? { kind: change, frames: +offset }
        : change === 'thin'
          ? { kind: change, every: +period, keepLast }
          : { kind: change }
    if (mode.kind === 'shift' && !mode.frames && Number.isFinite(mode.frames)) return {}
    try {
      const op: MarkerEdit = { type: 'editMarkers', target: { first: a, last: b }, mode }
      return { op, data: markerBatch(points, end, op) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [a, b, change, count, end, keepLast, offset, period, points])
  const { op, data, error } = proposal
  const after = data?.next
  const title =
    change === 'shift'
      ? fmt(n) + '개 이동'
      : change === 'thin'
        ? fmt(data?.removed ?? 0) + '개 정리'
        : fmt(n) + '개 삭제'
  return (
    <Modal title="마커 목록" close={close}>
      {!count ? (
        <div className="mark-empty">
          <MapPin />
          <b>아직 마커가 없습니다.</b>
          <span>타임라인에서 M을 누르거나 편집 명령에서 강세 찾기를 사용하세요.</span>
        </div>
      ) : (
        <div className="mark-manager">
          <section>
            <div className="mark-top">
              <b>
                시퀀스 마커 <em>{fmt(count)}</em>
              </b>
              <button className="secondary" onClick={() => select(0, count - 1)}>
                전체 선택
              </button>
              <button className="secondary" disabled={rb < ra} onClick={() => select(ra, rb)}>
                IN·OUT 선택
              </button>
              <Icon icon={LocateFixed} label="재생 위치에서 마커 찾기" onClick={() => select(near)} />
            </div>
            <div className="mark-caption">
              <span>번호</span>
              <span>시간 코드</span>
              <span>다음까지</span>
              <span>범위</span>
              <span>보기</span>
            </div>
            <div className="mark-rows">
              {points.slice(page * batch, page * batch + batch).map((f, j) => {
                const i = page * batch + j
                const active = i >= first && i <= last
                return (
                  <div className="mark-row" key={f} data-active={active}>
                    <button
                      aria-label={'마커 ' + (i + 1) + ' 선택'}
                      aria-pressed={active}
                      onClick={(e) => (e.shiftKey ? select(anchor, i) : select(i))}
                    >
                      <small>{fmt(i + 1)}</small>
                      <span>
                        <MapPin size={13} fill={f === head ? 'currentColor' : 'none'} />
                        {tc(f)}
                      </span>
                      <small>
                        {f > end ? '범위 밖' : i + 1 < count ? fmt(points[i + 1] - f) + 'f' : '—'}
                      </small>
                    </button>
                    <Icon
                      label={'마커 ' + (i + 1) + '까지 선택'}
                      icon={ArrowRightToLine}
                      size={15}
                      onClick={() => select(anchor, i)}
                    />
                    <Icon
                      label={tc(f) + '로 이동'}
                      icon={ArrowRight}
                      size={15}
                      disabled={f > end}
                      onClick={() => {
                        close()
                        seek(f)
                      }}
                    />
                  </div>
                )
              })}
            </div>
            <div className="mark-nav">
              <label>
                번호로 찾기{' '}
                <input
                  type="number"
                  aria-label="찾을 마커 번호"
                  placeholder={String(focus + 1)}
                  min="1"
                  max={count}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    const i = e.currentTarget.valueAsNumber
                    if (Number.isInteger(i) && i >= 1 && i <= count) {
                      select(i - 1)
                      e.currentTarget.value = ''
                    } else e.currentTarget.reportValidity()
                  }}
                />
              </label>
              <Icon
                icon={ChevronLeft}
                label="이전 마커 페이지"
                disabled={page === 0}
                onClick={() => turn(page - 1)}
              />
              <span>
                {fmt(page + 1)} / {fmt(pages)}
              </span>
              <Icon
                icon={ChevronRight}
                label="다음 마커 페이지"
                disabled={page + 1 >= pages}
                onClick={() => turn(page + 1)}
              />
            </div>
          </section>
          <section className="mark-change">
            <div className="mark-selection">
              <span>선택한 마커</span>
              <b>{fmt(n)}개</b>
              <p>
                {tc(a)}
                {n > 1 ? ' – ' + tc(b) : ''}
              </p>
            </div>
            <small>
              한 줄을 선택한 뒤 Shift를 누르고 다른 줄을 클릭하거나 범위 버튼으로 끝을 지정하세요.
            </small>
            <div className="mark-tabs">
              {(Object.keys(actions) as (keyof typeof actions)[]).map((k) => (
                <button key={k} aria-pressed={change === k} onClick={() => setChange(k)}>
                  {actions[k]}
                </button>
              ))}
            </div>
            {change === 'shift' ? (
              <>
                <div className="mark-shift">
                  <span>이동할 프레임</span>
                  <Icon
                    icon={Minus}
                    label="마커 한 프레임 앞으로"
                    onClick={() => shift(String(+offset - 1))}
                  />
                  <input
                    aria-label="마커 이동 프레임"
                    type="number"
                    step={1}
                    value={offset}
                    onChange={(e) => shift(e.target.value)}
                  />
                  <Icon icon={Plus} label="마커 한 프레임 뒤로" onClick={() => shift(String(+offset + 1))} />
                </div>
                <button className="secondary" onClick={() => shift(String(head - a))}>
                  첫 마커를 재생 위치에 맞추기
                </button>
              </>
            ) : change === 'thin' ? (
              <>
                <label>
                  첫 마커부터{' '}
                  <input
                    aria-label="남길 마커 간격"
                    type="number"
                    min={2}
                    max={100}
                    value={period}
                    onChange={(e) => divide(e.target.value)}
                  />
                  개마다 남기기
                </label>
                <label>
                  <input type="checkbox" checked={keepLast} onChange={(e) => keep(e.target.checked)} />
                  마지막 마커 유지
                </label>
              </>
            ) : (
              <p>선택한 마커만 삭제합니다. 이미 배치한 컷과 검토 메모는 유지됩니다.</p>
            )}
            <div className="mark-result" role={error ? 'alert' : 'status'}>
              {error ||
                (!data
                  ? '음수는 앞으로, 양수는 뒤로 이동합니다.'
                  : after?.length
                    ? change === 'shift'
                      ? '이동 후 · ' + tc(after[0]) + (after.length > 1 ? ' – ' + tc(after.at(-1)!) : '')
                      : '선택한 마커 중 ' + fmt(after.length) + '개 유지 · ' + fmt(data.removed) + '개 삭제'
                    : '삭제 후 시퀀스 마커 ' + fmt(data.markers.length) + '개')}
            </div>
            <div className="mark-footer">
              <button className="secondary" onClick={close}>
                취소
              </button>
              <button
                className={'primary' + (change === 'remove' ? ' mark-danger' : '')}
                disabled={!op}
                onClick={() => op && apply(op)}
              >
                {title}
              </button>
            </div>
          </section>
        </div>
      )}
    </Modal>
  )
}
