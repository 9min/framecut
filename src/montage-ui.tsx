import { useMemo, useState } from 'react'
import { ChevronUp, ChevronDown, Film, Plus, Search, Trash2 } from 'lucide-react'
import { MontagePreview } from './montage-preview.tsx'
import type { Bank } from './media.ts'
import { montage, montagePoints, shotFor } from './montage.ts'
import { tc, duration, stop, type Project, type Range, type Asset } from './model.ts'
import { layout, isVideo, nextLane, type Lane } from './tracks.ts'
import { Modal, Icon } from './ui.tsx'
import './montage.css'

type Props = {
  p: Project
  bank: Bank
  range?: Range
  marks: Map<string, Range>
  close: () => void
  apply: (next: Project, id: string, frame: number) => void
}
const still = (a: Asset) => (a.poster ? <img src={a.poster} alt="" loading="lazy" /> : <Film size={18} />)
export function MontagePanel({ p, range, marks, bank, close, apply }: Props) {
  const [review, watch] = useState(false)
  const tracks = layout(p)
  const existing = tracks.order.filter(isVideo)
  const extra = nextLane(p, 'video')
  const lanes = extra ? [extra, ...existing] : existing
  const [scope, setScope] = useState(range ? 'range' : p.markers.length >= 2 ? 'marks' : 'all')
  const total = duration(p)
  const span = useMemo(
    () => (scope === 'range' ? range : scope === 'all' ? { a: 0, b: total } : undefined),
    [scope, range, total],
  )
  const points = useMemo(() => montagePoints(p, span && total ? span : undefined), [p, span, total])
  const slots = Math.max(0, points.length - 1)
  const [lane, choose] = useState<Lane>(
    () =>
      existing.find(
        (l) =>
          !p.locks[l] &&
          !p.muted[l] &&
          !p.clips.some((c) => c.lane === l && c.start < points.at(-1)! && stop(c) > points[0]),
      ) ??
      extra ??
      existing[0],
  )
  const [method, fit] = useState<'trim' | 'speed'>('trim')
  const [sound, mix] = useState(false)
  const [repeat, cycle] = useState(false)
  const [useMarks, limit] = useState(true)
  const [query, search] = useState('')
  const [page, turn] = useState(0)
  const [list, update] = useState<Asset[]>([])
  const source = useMemo(
    () =>
      p.assets.filter(
        (a) => a.kind !== 'audio' && a.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      ),
    [p.assets, query],
  )
  const shots = useMemo(
    () => list.map((a) => (useMarks ? shotFor(a, marks) : { asset: a.id })),
    [list, useMarks, marks],
  )
  const trial = useMemo(() => {
    if (!slots) return { error: '타임라인에 마커를 두 개 이상 찍거나 IN과 OUT을 지정하세요.' }
    if (!shots.length) return {}
    try {
      return {
        result: montage(p, { type: 'montage', sources: shots, lane, range: span, method, repeat, sound }),
      }
    } catch (err) {
      return { error: (err as Error).message }
    }
  }, [p, shots, lane, span, method, repeat, sound, slots])
  const { result, error } = trial
  const batch = 24
  const pageCount = Math.ceil(source.length / batch)
  function move(i: number, dir: -1 | 1) {
    const next = [...list]
    next.splice(i + dir, 0, ...next.splice(i, 1))
    update(next)
  }
  const last = result?.clips.at(-1)
  function commit() {
    if (result) apply(result.project, result.clips[0].id, result.clips[0].start)
  }
  if (review && result)
    return (
      <Modal key="review" title="자동 배치 미리보기" close={() => watch(false)}>
        <MontagePreview
          p={result.project}
          cuts={result.clips}
          bank={bank}
          back={() => watch(false)}
          apply={commit}
        />
      </Modal>
    )
  return (
    <Modal title="마커에 자동 배치" close={close}>
      <div className="montage">
        <div className="montage-settings">
          <label>
            대상 트랙
            <select
              aria-label="배치할 영상 트랙"
              value={lane}
              onChange={(e) => choose(e.target.value as Lane)}
            >
              {lanes.map((l) => (
                <option key={l} value={l} disabled={!!p.locks[l] || !!p.muted[l]}>
                  {l}
                  {l === extra
                    ? ' · 새 트랙'
                    : p.locks[l]
                      ? ' · 잠김'
                      : p.muted[l]
                        ? ' · 숨김'
                        : tracks.names[l]
                          ? ' · ' + tracks.names[l]
                          : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            배치 범위
            <select aria-label="마커 배치 범위" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="marks">첫 마커부터 마지막까지</option>
              <option value="range" disabled={!range}>
                IN부터 OUT까지
              </option>
              <option value="all">시퀀스 처음부터 끝까지</option>
            </select>
          </label>
          <label>
            영상 길이
            <select
              aria-label="마커 길이 맞추기"
              value={method}
              onChange={(e) => fit(e.target.value as 'trim' | 'speed')}
            >
              <option value="trim">원본 IN부터 자르기</option>
              <option value="speed">배속으로 맞추기</option>
            </select>
          </label>
        </div>
        <div className="montage-checks">
          <label>
            <input type="checkbox" checked={useMarks} onChange={(e) => limit(e.target.checked)} />
            소스 IN·OUT 사용
          </label>
          <label>
            <input type="checkbox" checked={repeat} onChange={(e) => cycle(e.target.checked)} />
            끝까지 순서 반복
          </label>
          <label>
            <input type="checkbox" checked={sound} onChange={(e) => mix(e.target.checked)} />
            원본 소리 포함
          </label>
        </div>
        <div className="montage-lists">
          <div>
            <div className="montage-sub">
              <b>프로젝트 미디어</b>
              <span>{source.length}</span>
              <button
                className="secondary"
                disabled={!source.length || list.length + source.length > 200}
                onClick={() => update([...list, ...source])}
              >
                모두 추가
              </button>
            </div>
            <div className="montage-filter">
              <Search size={14} />
              <input
                type="search"
                aria-label="배치할 미디어 검색"
                placeholder="영상과 사진 검색"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  turn(0)
                }}
              />
            </div>
            <div className="montage-scroll">
              {!source.length && (
                <p>{query ? '일치하는 원본이 없습니다.' : '먼저 영상이나 사진을 가져오세요.'}</p>
              )}
              {source.slice(page * batch, (page + 1) * batch).map((a) => {
                const part = useMarks && a.kind === 'video' ? marks.get(a.id) : undefined
                return (
                  <button
                    className="montage-media"
                    key={a.id}
                    aria-label={a.name + ' 배치 목록에 추가'}
                    disabled={list.length >= 200}
                    onClick={() => update([...list, a])}
                  >
                    {still(a)}
                    <span>
                      <b title={a.name}>{a.name}</b>
                      <small>
                        {a.kind === 'image' ? '사진' : part ? tc(part.a) + ' – ' + tc(part.b) : tc(a.frames)}
                      </small>
                    </span>
                    <Plus size={14} />
                  </button>
                )
              })}
            </div>
            {pageCount > 1 && (
              <div className="montage-page">
                <button disabled={!page} onClick={() => turn(page - 1)}>
                  이전
                </button>
                {page + 1} / {pageCount}
                <button disabled={page === pageCount - 1} onClick={() => turn(page + 1)}>
                  다음
                </button>
              </div>
            )}
          </div>
          <div>
            <div className="montage-sub">
              <b>배치 순서</b>
              <span>{list.length}</span>
              <button className="secondary" disabled={!list.length} onClick={() => update([])}>
                목록 비우기
              </button>
            </div>
            <div className="montage-scroll">
              {!list.length && (
                <div className="montage-empty">
                  <Film size={26} />
                  <b>원하는 순서로 원본을 추가하세요</b>
                  <span>같은 원본을 여러 번 쓸 수 있습니다.</span>
                </div>
              )}
              {list.map((a, i) => {
                const cut = result?.clips[i]
                return (
                  <div className="montage-picked" key={i}>
                    <em>{i + 1}</em>
                    {still(a)}
                    <span>
                      <b title={a.name}>{a.name}</b>
                      <small>
                        {points[i + 1] === undefined
                          ? '빈 구간 없음'
                          : tc(points[i]) +
                            ' · ' +
                            (points[i + 1] - points[i]) +
                            'f' +
                            (cut?.clock ? ' · ' + Number(cut.clock.from.toFixed(2)) + '%' : '')}
                      </small>
                    </span>
                    <Icon
                      icon={ChevronUp}
                      label={i + 1 + '번 원본 위로'}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    />
                    <Icon
                      icon={ChevronDown}
                      label={i + 1 + '번 원본 아래로'}
                      disabled={i === list.length - 1}
                      onClick={() => move(i, 1)}
                    />
                    <Icon
                      icon={Trash2}
                      label={i + 1 + '번 원본 제외'}
                      onClick={() => update(list.filter((_, j) => i !== j))}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        {error ? (
          <p className="montage-warning" role="alert">
            {error}
          </p>
        ) : (
          <div className="montage-summary" role="status">
            <div>
              <b>{slots}개 구간</b> ·{' '}
              {last
                ? tc(points[0]) + ' – ' + tc(stop(last)) + ' · ' + result!.clips.length + '컷'
                : '선택한 원본을 빈 구간에 순서대로 넣습니다.'}
            </div>
            {!!slots && slots <= 200 && (
              <div className="montage-strip" aria-hidden="true">
                {points.slice(1).map((end, i) => {
                  const use = result?.clips[i]
                  return (
                    <span
                      style={{ flex: end - points[i] }}
                      title={use ? list[i % list.length].name + ' · ' + tc(points[i]) : '빈 구간'}
                      data-used={!!use}
                      key={end}
                    >
                      {use ? (i % list.length) + 1 : ''}
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        )}
        <div className="montage-footer">
          <span>
            {method === 'speed'
              ? '영상은 25~400% 범위에서 배속을 조절합니다.'
              : '사진은 구간 길이에 맞춰집니다.'}
          </span>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button className="secondary" disabled={!result} onClick={() => watch(true)}>
            미리 재생
          </button>
          <button className="primary" disabled={!result} onClick={commit}>
            {result ? result.clips.length + '컷 배치' : '자동 배치'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
