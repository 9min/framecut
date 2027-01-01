import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ColorPresetDialog } from './panels.tsx'
import { ReplacePanel, type Swap } from './replace-panel.tsx'
import { fitSource, fitMethods, fitNames, type FitMethod, type Placement } from './fit-source.ts'
import './source-fit.css'
import { SourceSpecs } from './source-specs.tsx'
import type { Match, SourceUse } from './match.ts'
import { ListVideo, LocateFixed, ChevronLeft, ChevronRight, Play, Pause, RotateCcw, Plus } from 'lucide-react'
import { FPS, clamp, tc, type Asset, type Project, type SourceSound } from './model.ts'
import { Icon, Modal, NumberBox } from './ui.tsx'
import { isAudio, type Channel } from './tracks.ts'
import type { Sources } from './media.ts'
export type Span = { a: number; b: number }
export function AssetModal({
  project,
  commitColor,
  initialColorFrame,
  locate,
  swap,
  jumpTo,
  match,
  targets,
  linked,
  asset,
  files,
  close,
  locks,
  place,
  region,
  compare,
  proxy,
  overlay,
  marks,
}: {
  project: Project
  initialColorFrame?: number
  commitColor: (next: Project) => void
  swap?: Swap
  match?: Match
  locate: (sourceFrame: number) => SourceUse[]
  jumpTo: (use: SourceUse) => void
  targets: Channel[]
  linked: string[]
  overlay: (s: Span, audio?: SourceSound) => void
  proxy: ReactNode
  compare?: (s: Span) => void
  asset: Asset
  files: Sources
  close: () => void
  locks: Project['locks']
  region?: Span
  place: (
    m: 'insert' | 'overwrite' | 'add',
    s: Span,
    lane: Channel,
    audio?: SourceSound,
    fitted?: Placement,
  ) => void
  marks: Map<string, Span>
}) {
  const [grading, colorAt] = useState<number | undefined>(initialColorFrame)
  const [url, setUrl] = useState(asset.url),
    [pos, setPos] = useState(match?.sourceFrame ?? 0),
    [playing, setPlaying] = useState(false)
  const [result, setResult] = useState<{ frame: number; uses: SourceUse[]; shown: number }>()
  const [swapping, swapMode] = useState(false)
  const replacing = swapping && !!swap
  const [destination, choose] = useState<Channel>(asset.kind === 'audio' ? 'A1' : 'V1')
  const available = targets.filter((l) =>
    isAudio(l) ? asset.hasSound || asset.kind === 'audio' : asset.kind !== 'audio',
  )
  const [route, setRoute] = useState<SourceSound>()
  const canRoute = asset.kind === 'video' && asset.hasSound && !isAudio(destination)
  const sound = canRoute ? route : undefined
  const locked = [destination, ...(isAudio(sound) ? [sound] : [])].filter((l) => locks[l])
  const following = linked.filter((l) => l !== destination && l !== sound)
  const count = asset.frames
  const [{ a, b }, set] = useState(() => marks.get(asset.id) || { a: 0, b: count })
  const media = useRef<HTMLMediaElement | null>(null)
  const limit = useRef<number | undefined>(undefined)
  const failed = useRef(false)
  const [error, report] = useState('')
  const still = asset.kind === 'image'
  const [fit, chooseFit] = useState<FitMethod | ''>('')
  const [pitch, keep] = useState(false)
  const adjustPitch =
    fit === 'speed' &&
    !!region &&
    b - a !== region.b - region.a &&
    (asset.hasSound || asset.kind === 'audio') &&
    sound !== 'off'
  let fitted: Placement | undefined,
    problem = ''
  if (region && fit) {
    try {
      fitted = fitSource(asset, { a, b }, region.a, {
        end: region.b,
        method: fit,
        preservePitch: adjustPitch && pitch,
      })
    } catch (e) {
      problem = (e as Error).message
    }
  }
  function send(mode: 'insert' | 'overwrite' | 'add') {
    if (!replacing && !locked.length && (mode === 'add' || !problem))
      place(mode, { a, b }, destination, sound, mode === 'add' ? undefined : fitted)
  }
  function find(shortcut = false) {
    const m = media.current
    const f = still ? 0 : m && !m.paused ? clamp(Math.floor(m.currentTime * FPS + 0.001), 0, count - 1) : pos
    m?.pause()
    const uses = locate(f)
    if (shortcut && uses.length === 1) {
      jumpTo(uses[0])
      return
    }
    setResult({ frame: f, uses, shown: 24 })
  }
  function seek(f: number) {
    const n = clamp(Math.round(f), 0, count - 1)
    const m = media.current
    m?.pause()
    if (m) m.currentTime = n / FPS + (n ? 0.00001 : 0)
    setPos(n)
  }
  function mark(first: number, last: number, head: number) {
    const s = { a: first, b: last }
    set(s)
    marks.set(asset.id, s)
    seek(head)
  }
  function markIn(f = pos) {
    const n = clamp(Math.round(f), 0, count - 1)
    mark(n, Math.max(b, n + 1), n)
  }
  function markOut(f = pos) {
    const n = clamp(Math.round(f), 1, count)
    mark(Math.min(a, n - 1), n, n - 1)
  }
  function preview() {
    const m = media.current
    if (!m) return
    if (!m.paused) {
      m.pause()
      return
    }
    if (pos < a || pos >= b - 1 || pos === 0) m.currentTime = a / FPS
    limit.current = b
    void m.play().catch(() => {
      if (m.isConnected && failed.current) report('이 브라우저에서 원본 재생을 지원하지 않습니다.')
    })
  }
  useEffect(() => {
    if (!asset.url) {
      const url = URL.createObjectURL(files[asset.id])
      setUrl(url)
      return () => URL.revokeObjectURL(url)
    }
  }, [asset.id, asset.url, files[asset.id]])
  useEffect(() => {
    const m = media.current
    if (!m) return
    let id = 0
    function frame() {
      if (!m || m.paused) return
      const f = Math.floor(m.currentTime * FPS + 0.001)
      if (limit.current !== undefined && f >= limit.current) {
        seek(limit.current - 1)
        return
      }
      setPos(Math.min(count - 1, f))
      id = requestAnimationFrame(frame)
    }
    function play() {
      setPlaying(true)
      cancelAnimationFrame(id)
      frame()
    }
    function pause() {
      setPlaying(false)
      cancelAnimationFrame(id)
      limit.current = undefined
    }
    m.addEventListener('play', play)
    m.addEventListener('pause', pause)
    return () => {
      m.removeEventListener('play', play)
      m.removeEventListener('pause', pause)
      cancelAnimationFrame(id)
    }
  }, [count, url])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (grading !== undefined) return
      if (
        !(e.target instanceof Element) ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        e.target.matches('input[type=number],textarea') ||
        (e.code === 'Space' && e.target.matches('input[type=checkbox]')) ||
        (e.target.matches('select') && e.code !== 'Comma' && e.code !== 'Period')
      )
        return
      const actions: Record<string, () => void> = {
        ...(e.shiftKey ? { KeyR: () => find(true) } : {}),
        Comma: () => send('insert'),
        Period: () => send('overwrite'),
        ...(!still
          ? {
              KeyI: () => markIn(),
              KeyO: () => markOut(),
              Space: preview,
              ArrowLeft: () => seek(pos - (e.shiftKey ? 10 : 1)),
              ArrowRight: () => seek(pos + (e.shiftKey ? 10 : 1)),
            }
          : {}),
      }
      if (actions[e.code]) {
        e.preventDefault()
        e.stopPropagation()
        actions[e.code]()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  const bind = {
    src: url,
    controls: true,
    onLoadedMetadata: () => {
      const initial = match?.sourceFrame ?? a
      if (initial) seek(initial)
    },
    onSeeked: () => {
      const m = media.current
      if (m?.paused) setPos(clamp(Math.floor(m.currentTime * FPS + 0.001), 0, count - 1))
    },
    onError: () => {
      failed.current = true
      report('이 브라우저에서 원본 재생을 지원하지 않습니다. 프레임 번호로 구간을 지정하세요.')
    },
  }
  return (
    <>
      <Modal title={asset.name} close={close}>
        <div className={region || replacing ? 'source-view source-range' : 'source-view'}>
          <div className="source-media">
            <div className="source-info">
              <b title={asset.sourceColor ? '타임라인 원본 보정 · ' + asset.sourceColor.name : undefined}>
                소스 모니터{asset.sourceColor ? ' · 보정 전' : ''}
              </b>
              <Icon
                label="타임라인에서 찾기 (Shift+R)"
                icon={ListVideo}
                active={!!result}
                onClick={() => find()}
              />
              {asset.kind !== 'audio' && (
                <button
                  className="source-match source-correction"
                  onClick={() => {
                    const m = media.current
                    const frame = still
                      ? 0
                      : m && !m.paused
                        ? clamp(Math.floor(m.currentTime * FPS + 0.001), 0, count - 1)
                        : pos
                    m?.pause()
                    colorAt(frame)
                  }}
                >
                  원본 색 보정
                </button>
              )}
              {swap && (
                <button
                  className="source-replace-toggle"
                  aria-pressed={replacing}
                  onClick={() => {
                    media.current?.pause()
                    swapMode(!replacing)
                  }}
                >
                  {replacing ? '원본 배치로 돌아가기' : '선택 컷 교체'}
                </button>
              )}
              {match && !still && (
                <button
                  className="source-match"
                  title="찾은 원본 프레임으로 돌아가기"
                  aria-label="찾은 원본 프레임으로 돌아가기"
                  onClick={() => seek(match.sourceFrame)}
                >
                  <LocateFixed size={13} />
                  {match.lane} {tc(match.timelineFrame)} → {match.path?.join(' / ')} 원본{' '}
                  {tc(match.sourceFrame)}
                </button>
              )}
              <span>
                {asset.width ? asset.width + ' × ' + asset.height + '　·　' : ''}
                {tc(count)}
              </span>
            </div>
            {!still && <SourceSpecs key={asset.id} asset={asset} file={files[asset.id]} />}
            {result && (
              <div className="source-uses" aria-label="타임라인 검색 결과">
                <div>
                  <b role="status">
                    원본 {tc(result.frame)} ·{' '}
                    {result.uses.length ? result.uses.length + '곳에서 사용' : '사용 위치 없음'}
                  </b>
                  <button onClick={() => setResult(undefined)}>결과 닫기</button>
                </div>
                {result.uses.slice(0, result.shown).map((use, i) => (
                  <button key={use.clipId + '-' + i} onClick={() => jumpTo(use)}>
                    <b>{use.lane}</b>
                    <span>
                      {tc(use.a)}
                      {use.b - use.a > 1 ? ' – ' + tc(use.b - 1) : ''}
                    </span>
                    {use.path && (
                      <small className="source-path" title={use.path.join(' / ')}>
                        {use.path.join(' / ')}
                      </small>
                    )}
                    {use.disabled ? '사용 꺼짐' : ''}
                    <ChevronRight size={14} />
                  </button>
                ))}
                {result.shown < result.uses.length && (
                  <button onClick={() => setResult({ ...result, shown: result.shown + 24 })}>더 보기</button>
                )}
              </div>
            )}
            {still ? (
              <img className="source-image" alt={asset.name} src={url} />
            ) : asset.kind === 'video' ? (
              <video
                {...bind}
                ref={(el) => {
                  media.current = el
                }}
                playsInline
              />
            ) : (
              <audio
                {...bind}
                ref={(el) => {
                  media.current = el
                }}
              />
            )}
            {error && <p role="alert">{error}</p>}
            {!still && (
              <>
                <div className="source-strip">
                  <i style={{ left: (100 * a) / count + '%', width: (100 * (b - a)) / count + '%' }} />
                  <input
                    type="range"
                    aria-label="원본 탐색"
                    min="0"
                    max={count - 1}
                    value={pos}
                    onChange={(e) => seek(+e.target.value)}
                  />
                </div>
                <div className="source-controls">
                  <strong>{tc(pos)}</strong>
                  <Icon label="원본 이전 프레임" icon={ChevronLeft} onClick={() => seek(pos - 1)} />
                  <Icon
                    label={playing ? '원본 정지' : '선택 구간 재생'}
                    icon={playing ? Pause : Play}
                    onClick={preview}
                  />
                  <Icon label="원본 다음 프레임" icon={ChevronRight} onClick={() => seek(pos + 1)} />
                  <button onClick={() => markIn()}>
                    시작 <kbd>I</kbd>
                  </button>
                  <button onClick={() => markOut()}>
                    끝 <kbd>O</kbd>
                  </button>
                  <Icon icon={RotateCcw} label="원본 구간 해제" onClick={() => mark(0, count, 0)} />
                </div>
                <div className="source-points">
                  <NumberBox
                    label="원본 시작 프레임"
                    prefix="IN"
                    min={0}
                    max={count - 1}
                    value={a}
                    change={markIn}
                  />
                  <NumberBox
                    label="원본 끝 프레임"
                    prefix="OUT"
                    min={1}
                    max={count}
                    value={b}
                    change={markOut}
                  />
                  <span>
                    선택 <b>{tc(b - a)}</b>
                  </span>
                </div>
                <small>시작 포함 · 끝 제외　/　소스 구간은 현재 탭에서 유지됩니다.</small>
              </>
            )}
          </div>
          <div className="source-placement">
            {replacing && swap ? (
              <ReplacePanel
                key={swap.target.id}
                swap={swap}
                asset={asset}
                start={a}
                pos={pos}
                playing={playing}
                cancel={() => swapMode(false)}
              />
            ) : (
              <>
                {proxy}
                {available.length > 1 && (
                  <div className="source-routes">
                    <label className="source-target">
                      대상 트랙
                      <select
                        aria-label="대상 트랙"
                        value={destination}
                        onChange={(e) => choose(e.target.value as Channel)}
                      >
                        {available.map((l) => (
                          <option key={l} value={l}>
                            {l}
                            {isAudio(l) && asset.kind === 'video' ? ' · 소리만' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    {canRoute && (
                      <label className="source-target">
                        원본 소리
                        <select
                          aria-label="원본 소리"
                          value={route ?? ''}
                          onChange={(e) => setRoute((e.target.value || undefined) as SourceSound | undefined)}
                        >
                          <option value="">영상에 포함</option>
                          <option value="off">영상만</option>
                          {targets.filter(isAudio).map((l) => (
                            <option key={l} value={l}>
                              {l} · 분리
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
                {locked.length > 0 ? (
                  <p className="warning" role="alert">
                    {locked.join(' · ')} 트랙의 잠금을 해제하세요.
                  </p>
                ) : (
                  isAudio(sound) && (
                    <small className="source-sync">
                      영상과 소리를 같은 시각에 배치해 그룹으로 연결합니다.
                    </small>
                  )
                )}
                {following.length > 0 && (
                  <small className="source-sync">삽입 시 함께 이동 · {following.join(' · ')}</small>
                )}
                <div className="place">
                  {asset.kind !== 'audio' && (
                    <button
                      className="secondary"
                      disabled={locks.V2 || (isAudio(sound) && locks[sound])}
                      onClick={() => overlay({ a, b }, sound)}
                    >
                      V2에 겹쳐 놓기
                    </button>
                  )}
                  {compare && (
                    <button className="secondary" onClick={() => compare({ a, b })}>
                      선택 구간과 A/B 비교
                    </button>
                  )}
                </div>
                {region && (
                  <div className="source-fit">
                    <label>
                      구간 맞추기
                      <select
                        value={fit}
                        onChange={(e) => chooseFit(e.target.value as FitMethod | '')}
                        aria-label="구간 맞추기"
                      >
                        <option value="">재생 위치 기준</option>
                        {still ? (
                          <option value="sourceIn">사진 길이 맞추기</option>
                        ) : (
                          fitMethods.map((method) => (
                            <option key={method} value={method}>
                              {fitNames[method]}
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                    <div className="fit-span">
                      <span>타임라인</span>
                      <time>
                        {tc(region.a)} – {tc(region.b)}
                      </time>
                      <b>{region.b - region.a}f</b>
                    </div>
                    <div aria-live="polite">
                      {problem ? (
                        <p role="alert">{problem}</p>
                      ) : (
                        fitted && (
                          <>
                            {!still && (
                              <div className="fit-span">
                                <span>사용 원본</span>
                                <time>
                                  {tc(fitted.clock?.lo ?? fitted.offset)} –{' '}
                                  {tc(fitted.clock?.hi ?? fitted.offset + fitted.len)}
                                </time>
                                <b>{fitted.clock ? Number(fitted.clock.from.toFixed(3)) + '%' : '100%'}</b>
                              </div>
                            )}
                            <div className="fit-span result">
                              <span>배치 결과</span>
                              <time>
                                {tc(fitted.start)} – {tc(fitted.start + fitted.len)}
                              </time>
                              <b>{fitted.len}f</b>
                            </div>
                            {adjustPitch && (
                              <label className="fit-pitch">
                                <input
                                  type="checkbox"
                                  checked={pitch}
                                  onChange={(e) => keep(e.target.checked)}
                                />
                                음높이 유지
                              </label>
                            )}
                            <p>
                              {fit === 'speed'
                                ? '원본과 타임라인의 양 끝을 유지합니다.'
                                : fit === 'timelineIn' || fit === 'timelineOut'
                                  ? '원본 구간 길이를 유지합니다.'
                                  : '타임라인 구간 길이를 유지합니다.'}{' '}
                              삽입하면 뒤의 컷이 밀립니다.
                            </p>
                          </>
                        )
                      )}
                    </div>
                  </div>
                )}
                <div className={fit && region ? 'place fitting' : 'place'}>
                  <button
                    className="secondary"
                    disabled={locked.length > 0 || !!problem}
                    title="쉼표 (,)"
                    onClick={() => send('insert')}
                  >
                    {region && fit ? '구간에 삽입' : '재생 위치에 삽입'}
                  </button>
                  <button
                    className="secondary"
                    disabled={locked.length > 0 || !!problem}
                    title="마침표 (.)"
                    onClick={() => send('overwrite')}
                  >
                    {region && fit ? '구간 덮어쓰기' : '덮어쓰기'}
                  </button>
                </div>
                <button
                  className={fit && region ? 'secondary wide append-raw' : 'primary wide'}
                  disabled={locked.length > 0}
                  onClick={() => send('add')}
                >
                  <Plus />
                  {region && fit ? '원본 선택 길이로 트랙 끝에 추가' : '트랙 끝에 추가'}
                </button>
              </>
            )}
          </div>
        </div>
      </Modal>
      {grading !== undefined && (
        <ColorPresetDialog
          p={project}
          ids={[]}
          originalId={asset.id}
          head={grading}
          files={files}
          commit={commitColor}
          close={() => colorAt(undefined)}
        />
      )}
    </>
  )
}
