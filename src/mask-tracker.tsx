import { hasTone } from './tone.ts'
import { useState, useEffect, useRef, useMemo, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Scan, Undo2, Redo2 } from 'lucide-react'
import { clamp, stop, tc, fitAspect, type Clip, type Project } from './model.ts'
import type { Sources } from './media.ts'
import { Monitor } from './playback.ts'
import { analyze } from './analyze.ts'
import {
  maskReplacement,
  maskSource,
  maskRegion,
  applyPath,
  type MaskPath,
  type MaskRegion,
  type Shape,
  type TrackingResult,
} from './mask-path.ts'
import { Modal, Icon, NumberBox, fill } from './ui.tsx'
import './mask-tracker.css'

type Props = {
  p: Project
  layer: Clip
  files: Sources
  head: number
  close: () => void
  apply: (a: MaskPath, f: number) => void
}
const round = (n: number) => Math.round(n * 100) / 100
const rounded = (box: MaskRegion) => ({
  x: round(box.x),
  y: round(box.y),
  width: round(box.width),
  height: round(box.height),
})
const shapeName = { none: '사각형', round: '둥근 사각형', ellipse: '타원', polygon: '다각형 유지' }
type Point = { x: number; y: number }
type Grab = { origin: Point; region: MaskRegion; mode: 'move' | 'draw' | 'size'; id: number }

function startingBox(c: Clip, f: number) {
  const q = maskRegion(c, f)
  if (c.grade?.polygon)
    return {
      x: clamp(q.x, 0, 100),
      y: clamp(q.y, 0, 100),
      width: clamp(q.width, 2, 100),
      height: clamp(q.height, 2, 100),
    }
  if (
    q.width > 80 ||
    q.height > 80 ||
    q.width < 2 ||
    q.height < 2 ||
    q.x < 0 ||
    q.x > 100 ||
    q.y < 0 ||
    q.y > 100
  )
    return { x: 50, y: 50, width: 20, height: 32 }
  return rounded(q)
}

export function MaskTracker(props: Props) {
  const input = useMemo(() => {
    try {
      return maskSource(props.p, props.layer)
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }, [props.p, props.layer])
  return (
    <Modal title="마스크 추적" close={props.close}>
      {typeof input === 'string' ? <p role="alert">{input}</p> : <Editor {...props} input={input} />}
    </Modal>
  )
}

function Editor({ p, layer: c, files, head, input, apply }: Props & { input: Project }) {
  const last = stop(c) - 1
  const [f, seek] = useState(() => clamp(head, c.start, last))
  const [box, setBox] = useState(() => startingBox(c, f))
  const [shape, setShape] = useState<Shape>(c.grade?.polygon ? 'polygon' : (c.grade?.matte ?? 'ellipse'))
  const existing = c.grade?.pixelSize
  const neutral =
    !hasTone(c) && !c.grade?.look && c.saturation === 100 && c.brightness === 100 && c.contrast === 100
  const [block, setBlock] = useState(existing ?? (neutral ? 36 : 0))
  const [result, setResult] = useState<TrackingResult>()
  const [steps, setSteps] = useState<MaskPath[]>([]),
    [cursor, step] = useState(0)
  const [compare, setCompare] = useState(false)
  const [agree, setAgree] = useState(false)
  const [progress, update] = useState<number>()
  const [error, setError] = useState('')
  const [ready, setReady] = useState<number>()
  const [monitor] = useState(() => new Monitor())
  const grab = useRef<Grab | undefined>(undefined)
  const request = useRef<AbortController | undefined>(undefined)
  const [w, h] = fitAspect(p.ratio, 540)
  const working = progress !== undefined
  const replace = maskReplacement(c, shape)
  const allowed = !replace || agree
  const path: MaskPath = useMemo(
    () => ({
      ...(result
        ? steps[cursor]
        : {
            type: 'maskPath',
            id: c.id,
            width: box.width,
            height: box.height,
            points: [{ x: box.x, y: box.y, frame: f }],
          }),
      shape,
      replace: replace || undefined,
      pixelSize: block || undefined,
    }),
    [result, steps, cursor, c, box, f, shape, replace, block],
  )
  const temporary = useMemo(() => ({ ...c, ...applyPath(c, path) }), [c, path])
  const visible = result ? maskRegion(temporary, f) : box
  const preview = useMemo(
    () => (compare ? { ...input, clips: [...input.clips, temporary] } : input),
    [compare, input, temporary],
  )
  const tmp = useRef<MaskRegion | undefined>(undefined)
  const [moving, setMoving] = useState<MaskRegion>()
  const display = moving ?? visible
  const numbers = rounded(display)
  useEffect(() => {
    monitor.bank.files = files
    monitor.onError = setError
    monitor.onReady = setReady
    return () => {
      request.current?.abort()
      monitor.halt()
      monitor.bank.dispose()
    }
  }, [monitor, files])
  useEffect(() => {
    monitor.seek(preview, f)
    return () => monitor.halt()
  }, [monitor, preview, f])
  function alter(next: MaskRegion) {
    setError('')
    const area = rounded({
      ...next,
      x: clamp(next.x, 0, 100),
      y: clamp(next.y, 0, 100),
      width: clamp(next.width, 2, 100),
      height: clamp(next.height, 2, 100),
    })
    if (!result) {
      setBox(area)
      return
    }
    const points = path.points.filter((p) => p.frame !== f)
    if (points.length >= 2000) {
      setError('경로에 키가 2,000개 있습니다. 기존 키를 수정하세요.')
      return
    }
    points.push({ x: area.x, y: area.y, frame: f })
    points.sort((a, b) => a.frame - b.frame)
    // Keep at most 100 corrections in this dialog, even on long paths.
    const history = steps.slice(Math.max(0, cursor - 99), cursor + 1)
    setSteps([...history, { ...path, points }])
    step(history.length)
  }
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp(((e.clientX - b.left) / b.width) * 100, 0, 100),
      y: clamp(((e.clientY - b.top) / b.height) * 100, 0, 100),
    }
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (working || compare || e.button !== 0 || grab.current || f !== ready) return
    const mode = result
      ? 'move'
      : (e.target as HTMLElement).dataset.handle === 'size'
        ? 'size'
        : (e.target as HTMLElement).closest('.mask-rect')
          ? 'move'
          : 'draw'
    e.currentTarget.setPointerCapture(e.pointerId)
    grab.current = { id: e.pointerId, origin: point(e), region: visible, mode }
    tmp.current = undefined
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const down = grab.current
    if (!down || down.id !== e.pointerId) return
    const pos = point(e),
      { region: r, origin: o, mode } = down
    const a = mode === 'size' ? { x: r.x - r.width / 2, y: r.y - r.height / 2 } : o
    tmp.current =
      mode === 'move'
        ? { ...r, x: clamp(r.x + pos.x - o.x, 0, 100), y: clamp(r.y + pos.y - o.y, 0, 100) }
        : {
            x: (pos.x + a.x) / 2,
            y: (pos.y + a.y) / 2,
            width: Math.max(2, Math.abs(pos.x - a.x)),
            height: Math.max(2, Math.abs(pos.y - a.y)),
          }
    setMoving(tmp.current)
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (grab.current?.id !== e.pointerId) return
    if (tmp.current && e.type === 'pointerup') alter(tmp.current)
    grab.current = undefined
    tmp.current = undefined
    setMoving(undefined)
  }
  async function run() {
    const job = new AbortController()
    request.current = job
    setCompare(false)
    update(0)
    setError('')
    try {
      const data = await analyze(
        p,
        c.id,
        files,
        { type: 'trackMask', region: box, shape, frame: f, replace: replace || undefined },
        job.signal,
        update,
      )
      if (job.signal.aborted) return
      const op = data.ops[0]
      if (op.type !== 'maskPath' || !data.tracking) throw Error('마스크 경로가 비어 있습니다.')
      setSteps([op])
      step(0)
      setResult(data.tracking)
    } catch (err) {
      if (!job.signal.aborted) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (request.current === job) {
        request.current = undefined
        update(undefined)
      }
    }
  }
  function discard() {
    setCompare(false)
    setBox(rounded(visible))
    setSteps([])
    step(0)
    setResult(undefined)
    setError('')
  }
  return (
    <div className="mask-editor">
      <div className="mask-body">
        <div className="mask-view">
          <div className="mask-frame">
            <div
              className="mask-surface"
              style={{
                aspectRatio: w + '/' + h,
                width: 'min(100%, calc(min(49dvh, 460px) * ' + w / h + '))',
              }}
              onPointerDown={begin}
              onPointerMove={drag}
              onPointerCancel={end}
              onPointerUp={end}
              onLostPointerCapture={end}
            >
              <canvas
                width={w}
                height={h}
                ref={(node) => {
                  monitor.canvas = node
                }}
              />
              {!compare && ready === f && (
                <>
                  {result && (
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                      <polyline
                        vectorEffect="non-scaling-stroke"
                        fill="none"
                        points={path.points.map((p) => p.x + ',' + p.y).join(' ')}
                      />
                    </svg>
                  )}
                  <div
                    className={'mask-rect ' + shape}
                    style={{
                      left: display.x + '%',
                      top: display.y + '%',
                      width: display.width + '%',
                      height: display.height + '%',
                    }}
                  >
                    {shape === 'polygon' && (
                      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <polygon
                          vectorEffect="non-scaling-stroke"
                          points={temporary.grade?.polygon?.map((v) => v.x + ',' + v.y).join(' ')}
                        />
                      </svg>
                    )}
                    <b />
                    {!result && <span data-handle="size" />}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="mask-scrub">
            <Icon
              label="추적 이전 프레임"
              icon={ChevronLeft}
              disabled={working || f === c.start}
              onClick={() => seek(f - 1)}
            />
            <span>{tc(f)}</span>
            <input
              type="range"
              aria-label="추적 위치"
              style={fill(((f - c.start) / Math.max(1, c.len - 1)) * 100)}
              min={c.start}
              max={last}
              value={f}
              disabled={working}
              onChange={(e) => seek(+e.target.value)}
            />
            <Icon
              label="추적 다음 프레임"
              icon={ChevronRight}
              disabled={working || f === last}
              onClick={() => seek(f + 1)}
            />
          </div>
          <div className="mask-ticks">
            <button onClick={() => seek(c.start)} disabled={working}>
              처음
            </button>
            {result && (
              <>
                <button onClick={() => seek(result.anchor)}>기준</button>
                <button onClick={() => seek(result.weakest)}>
                  최저 일치 {Math.round(result.score * 100)}%
                </button>
              </>
            )}
            <button onClick={() => seek(last)} disabled={working}>
              끝
            </button>
            <button
              className="mask-compare"
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
              disabled={working}
            >
              {compare ? '경로 보기' : '효과 보기'}
            </button>
          </div>
        </div>
        <div className="mask-options">
          <strong>{result ? '경로 확인' : '기준 화면 선택'}</strong>
          <p>
            {result
              ? '선을 따라 움직이며 영역을 확인하세요. 박스를 끌면 현재 위치에 키프레임을 만듭니다.'
              : '아래 영상에서 추적할 대상을 드래그로 감싸세요. 질감이 보이는 위치에서 시작하면 더 정확합니다.'}
          </p>
          {(c.grade?.invertMask || !!c.grade?.feather) && (
            <p>
              {c.grade?.invertMask ? '영역 바깥에 적용됩니다. ' : ''}
              {c.grade?.feather ? '페더 ' + c.grade.feather + 'px' : ''}
            </p>
          )}
          <fieldset disabled={working}>
            <label>
              모양
              <select
                aria-label="추적 모양"
                value={shape}
                onChange={(e) => {
                  setShape(e.target.value as Shape)
                  setAgree(false)
                }}
              >
                {c.grade?.polygon && <option value="polygon">다각형 유지</option>}
                {(['ellipse', 'round', 'none'] as const).map((v) => (
                  <option key={v} value={v}>
                    {shapeName[v]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              효과
              <select aria-label="추적 효과" value={block} onChange={(e) => setBlock(+e.target.value)}>
                {!existing && <option value={0}>기존 보정 유지</option>}
                {Array.from(new Set([18, 36, 72, ...(existing ? [existing] : [])]))
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      모자이크 {n}
                    </option>
                  ))}
              </select>
            </label>
            <div className="mask-values">
              {(['x', 'y', 'width', 'height'] as const).map((k, i) => {
                const name = ['중심 X', '중심 Y', '너비', '높이'][i]
                return i >= 2 && result ? null : (
                  <NumberBox
                    key={k}
                    label={'영역 ' + name}
                    prefix={name}
                    unit="%"
                    value={numbers[k]}
                    min={i >= 2 ? 2 : 0}
                    max={100}
                    change={(v) => alter({ ...visible, [k]: v })}
                  />
                )
              })}
            </div>
            {result && (
              <div className="mask-changes">
                <span>
                  {result.checked}장 · 키 {path.points.length}개
                </span>
                <Icon
                  icon={Undo2}
                  label="경로 수정 취소"
                  disabled={!cursor}
                  onClick={() => step(cursor - 1)}
                />
                <Icon
                  icon={Redo2}
                  label="경로 수정 다시 실행"
                  disabled={cursor + 1 >= steps.length}
                  onClick={() => step(cursor + 1)}
                />
              </div>
            )}
            {shape === 'polygon' && (
              <p>윤곽 안의 무늬를 기준으로 위치를 추적합니다. 크기와 회전은 고정됩니다.</p>
            )}
            {replace && (
              <label className="mask-replace">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                기존 모션 키·회전·크기{c.grade?.polygon && shape !== 'polygon' ? '·다각형 영역' : ''} 교체
              </label>
            )}
          </fieldset>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="mask-footer">
        {working ? (
          <>
            <progress max={1} value={progress} aria-label="마스크 추적 진행률" />
            <button className="secondary" onClick={() => request.current?.abort()}>
              추적 취소
            </button>
          </>
        ) : (
          <>
            {result ? (
              <button className="secondary" onClick={discard}>
                다시 선택
              </button>
            ) : (
              <button className="secondary" disabled={!allowed} onClick={() => apply(path, f)}>
                영역만 적용
              </button>
            )}
            {result ? (
              <button className="primary" disabled={!allowed} onClick={() => apply(path, f)}>
                경로 적용
              </button>
            ) : (
              <button className="primary" disabled={ready !== f || !allowed} onClick={run}>
                <Scan size={15} />
                양방향 추적
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
