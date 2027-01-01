import { useEffect, useRef, useState } from 'react'
import { ArrowUp, AudioLines, Check, Command, Undo2, X } from 'lucide-react'
import { duration, tc, type Project } from './model.ts'
import type { Op, Transport } from './commands.ts'
import { describeView, viewRequest } from './view-commands.ts'
import type { Session } from './store.ts'
import { loudnessGain, measurement, unit } from './loudness.ts'
import { analyze as detect, analysisRequest, measureMaster } from './analyze.ts'
import { recordingPair } from './recording.ts'
import { peakClips, summary as peakSummary } from './normalize.ts'
import { AgentUI } from './agent-ui.tsx'
import { Icon, fill } from './ui.tsx'
type Draft = {
  revision: number
  project: Project
  changes: string[]
  message?: string
  resolved?: (applied: boolean) => void
  detected?: Op[]
  view?: { control: Transport; context: string }
}
export function Assistant({
  s,
  runControl,
  range,
  seek,
  speech,
  close,
  pause,
  undo,
}: {
  range?: { a: number; b: number }
  runControl: (control: Transport) => void
  s: Session
  speech: () => void
  seek: (n: number) => void
  close: () => void
  pause: () => void
  undo: () => void
}) {
  const [text, setText] = useState('')
  const [proposal, setProposal] = useState<Draft>()
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const [checked, setChecked] = useState<boolean[]>([])
  const [threshold, setThreshold] = useState(0.7),
    [padding, setPadding] = useState(0.1)
  const [scene, setScene] = useState(false),
    [sensitivity, setSensitivity] = useState(50),
    [markers, setMarkers] = useState(false),
    [progress, setProgress] = useState(0)
  const [beatSensitivity, setBeatSensitivity] = useState(50)
  const [minimumFrames, setMinimumFrames] = useState(6)
  const [every, setEvery] = useState<1 | 2 | 4 | 8>(1)
  const [audio, setAudio] = useState<boolean | 'beats'>(false),
    [ai, setAi] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const { project: p, selection, revision } = s.state
  const item = p.clips.find((c) => c.id === selection),
    asset = p.assets.find((a) => a.id === item?.asset)
  const selected =
    s.picked.length > 1 ? s.picked.length + '개 클립' : asset?.name || item?.text || '선택한 클립 없음'
  function viewContext(control: Transport) {
    return JSON.stringify([
      s.picked,
      range,
      (control.type === 'track_select' && control.clipId === undefined && control.frame === undefined) ||
      control.type === 'match_frame' ||
      (control.type === 'prepare_export' && control.format === 'png')
        ? s.state.head
        : null,
    ])
  }
  function previewView(control: Transport, message?: string, resolved?: Draft['resolved']) {
    setError('')
    setProposal({
      project: p,
      changes: [describeView(control, p, s.state.head)],
      revision,
      view: { control, context: viewContext(control) },
      message,
      resolved,
    })
  }
  async function analyze() {
    if (!ai && !audio && !scene) {
      const view = viewRequest(text)
      if (view) {
        const { transport } = await import('./commands.ts')
        const parsed = transport.safeParse(view)
        if (parsed.success) previewView(parsed.data)
        else setError('조작할 시각이나 범위를 확인하세요.')
        return
      }
    }
    if (
      !audio &&
      !scene &&
      /^(자동\s*자막|음성\s*인식|자막\s*자동\s*생성|음성으로 편집)(?:\s*(?:해줘|시작|만들기))?$/.test(
        text.trim(),
      )
    ) {
      speech()
      return
    }
    setError('')
    pause()
    setLoading(true)
    setProgress(0)
    const controller = new AbortController()
    abort.current = controller
    try {
      const master =
        !audio &&
        !scene &&
        text
          .trim()
          .match(
            /^마스터\s*(?:음량\s*)?(?:측정|([-−]?\d+(?:\.\d+)?)\s*LUFS(?:\s*트루\s*피크\s*([-−]?\d+(?:\.\d+)?)\s*(?:dBTP)?)?)$/i,
          )
      if (master) {
        const { reading } = await measureMaster(p, s.files, controller.signal, undefined, setProgress)
        if (revision !== s.state.revision) throw Error('프로젝트가 바뀌었습니다. 다시 측정하세요.')
        const line = measurement(reading)
        if (!master[1]) {
          setLog([...log.slice(-1), line])
          return
        }
        const change = loudnessGain(
          p,
          reading,
          Number(master[1].replace('−', '-')),
          master[2] ? Number(master[2].replace('−', '-')) : -1,
        )
        if (!change || change.unsafe) throw Error(line + ' · 측정 길이, 무음과 게인 한도를 확인하세요.')
        if (change.gain === change.current) {
          setLog([...log.slice(-1), line + ' · 변경 없음'])
          return
        }
        const { plan } = await import('./commands.ts')
        const result = plan(p, [{ type: 'mixer', bus: 'master', patch: { gain: change.gain } }])
        setProposal({
          ...result,
          revision,
          message:
            line +
            '\n예상 ' +
            unit(change.expected) +
            ' LUFS / ' +
            unit(change.peak) +
            ' dBTP' +
            (change.limited ? ' · 피크 또는 게인 한도 우선' : ''),
        })
        return
      }
      if (!audio && !scene && /^(?:외부\s*)?녹음\s*(?:자동\s*)?(?:싱크|정렬|동기화)$/.test(text.trim())) {
        const pair = recordingPair(
          p,
          p.clips.filter((c) => s.picked.includes(c.id)),
        )
        if (!pair) throw Error('영상과 외부 녹음을 하나씩 선택하세요.')
        const { ops, alignment } = await detect(
          p,
          pair.video.id,
          s.files,
          { type: 'audioSync', audioId: pair.audio.id },
          controller.signal,
          setProgress,
        )
        if (revision !== s.state.revision) throw Error('프로젝트가 바뀌었습니다. 다시 분석하세요.')
        const { plan } = await import('./commands.ts')
        setProposal({
          ...plan(p, ops),
          revision,
          message: '외부 녹음 정렬 · 음량 변화 상관도 ' + alignment?.score.toFixed(2),
        })
        return
      }
      const request =
        audio === 'beats'
          ? { type: 'beats' as const, minimumFrames, every, sensitivity: beatSensitivity }
          : audio
            ? { type: 'silence' as const, minimum: threshold, padding }
            : scene
              ? {
                  type: 'scenes' as const,
                  sensitivity,
                  mode: markers ? ('markers' as const) : ('split' as const),
                }
              : analysisRequest(text)
      if (request) {
        if (request.type === 'normalize') {
          const targets = peakClips(p, s.picked)
          if (!targets.length) throw Error('잠기지 않은 트랙에서 소리가 켜진 클립을 선택하세요.')
          const { ops, peaks } = await detect(
            p,
            targets.map((c) => c.id),
            s.files,
            request,
            controller.signal,
            setProgress,
          )
          if (revision !== s.state.revision) throw Error('프로젝트가 바뀌었습니다. 다시 분석하세요.')
          if (!peaks) throw Error('피크를 측정할 수 없습니다.')
          if (!ops.length)
            throw Error((peaks.length === 1 ? peakSummary(peaks[0]) + ' · ' : '') + '변경할 값이 없습니다.')
          const byId = new Map(peaks.map((r) => [r.id, r]))
          const { plan } = await import('./commands.ts')
          const result = plan(p, ops)
          const changes = result.changes.map((line, i) => {
            const op = ops[i]
            return 'id' in op ? line + '\n클립 피크 ' + peakSummary(byId.get(op.id)!) : line
          })
          setProposal({
            ...result,
            changes,
            message:
              '피크 정규화 · ' + ops.length + '개 변경 · ' + (s.picked.length - ops.length) + '개 유지',
            revision,
          })
          return
        }
        if (!item || s.picked.length > 1) throw Error('분석할 클립 한 개를 선택하세요.')
        if (request.type === 'whiteBalance' || request.type === 'matchColor')
          request.frame = Math.max(item.start, Math.min(s.state.head, item.start + item.len - 1))
        const {
          ops: cuts,
          tracking,
          duck,
          alignment,
        } = await detect(p, item.id, s.files, request, controller.signal, setProgress)
        if (revision !== s.state.revision) throw Error('프로젝트가 바뀌었습니다. 다시 분석하세요.')
        const { plan } = await import('./commands.ts')
        if (request.type === 'matchColor') {
          setProposal({
            ...plan(p, cuts),
            revision,
            message:
              '색 맞추기 · 기준 ' + tc(request.reference) + ' · 대상 ' + tc(request.frame ?? item.start),
          })
          return
        }
        if (request.type === 'whiteBalance') {
          setProposal({
            ...plan(p, cuts),
            revision,
            message:
              '화이트 밸런스 · ' +
              tc(request.frame ?? item.start) +
              ' · ' +
              request.x +
              '%, ' +
              request.y +
              '%',
          })
          return
        }
        if (request.type === 'trackMask' && tracking) {
          setProposal({
            ...plan(p, cuts),
            revision,
            message:
              '마스크 추적 · ' +
              tracking.checked +
              '프레임 · ' +
              tracking.keys +
              '개 위치 · ' +
              tc(tracking.weakest) +
              '에서 일치도 최저 ' +
              Math.round(tracking.score * 100) +
              '%',
          })
          return
        }
        if (request.type === 'cameraSync') {
          if (!alignment) throw Error('싱크 차이를 확인하지 못했습니다.')
          setProposal({
            ...plan(p, cuts),
            revision,
            message:
              request.camera +
              '번 자동 싱크 · ' +
              (alignment.calibration
                ? alignment.calibration.start + ' → ' + alignment.calibration.end
                : alignment.delta) +
              '프레임 · 상관도 ' +
              alignment.score.toFixed(2),
          })
          return
        }
        if (request.type === 'duck') {
          if (!duck) throw Error('덕킹 구간을 찾지 못했습니다.')
          setProposal({
            ...plan(p, cuts),
            message:
              request.lane +
              ' 기준 덕킹 · ' +
              duck.ranges.length +
              '개 구간 · 기존 음량 키프레임을 교체합니다.',
            revision,
          })
          return
        }
        if (request.type === 'trackMask') throw Error('마스크 경로를 찾을 수 없습니다.')
        const result = plan(p, [...cuts].reverse())
        setChecked(cuts.map(() => true))
        setProposal({
          ...result,
          changes: result.changes.reverse(),
          revision,
          detected: cuts,
          message:
            request.type === 'beats'
              ? cuts.length + '개 강세 · 선택한 위치에 마커 추가'
              : request.type === 'silence'
                ? cuts.length + '개 무음 구간 · 원본 트랙과 리플 동기화 트랙에서 삭제'
                : cuts.length +
                  '개 컷 · ' +
                  (request.mode === 'markers' ? '마커 추가' : '선택한 클립만 분할'),
        })
      } else {
        const { parseCommands } = await import('./quick.ts')
        const preview = parseCommands(p, selection, s.state.head, text, s.picked)
        setProposal({ ...preview, revision })
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }
  async function subset(next: boolean[]) {
    if (!proposal?.detected || proposal.revision !== s.state.revision) return
    setChecked(next)
    const { plan } = await import('./commands.ts')
    const filtered = proposal.detected.filter((_, i) => next[i]).reverse()
    if (proposal.revision === s.state.revision)
      setProposal({ ...proposal, project: plan(p, filtered).project })
  }
  function apply() {
    if (!proposal || s.state.revision !== proposal.revision) {
      setError('프로젝트가 바뀌었습니다. 다시 분석하세요.')
      setProposal(undefined)
      return
    }
    if (proposal.view) {
      const { control, context } = proposal.view
      try {
        if (viewContext(control) !== context) throw Error('선택이나 구간이 변경되었습니다. 다시 요청하세요.')
        runControl(control)
        setLog([
          ...log.slice(-1),
          control.type === 'prepare_import' ? '파일 선택 요청' : proposal.changes[0].split('\n')[0],
        ])
        proposal.resolved?.(true)
        setText('')
        setError('')
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
      setProposal(undefined)
      return
    }
    pause()
    s.commit(proposal.project)
    proposal.resolved?.(true)
    const count = proposal.detected ? checked.filter(Boolean).length : proposal.changes.length
    setLog([...log.slice(-1), count + '개 편집 적용 · ' + tc(duration(proposal.project))])
    setProposal(undefined)
    setText('')
  }
  return (
    <aside className="assistant panel">
      <div className="inspector-head">
        <Command size={15} />
        <b>편집 명령</b>
        <Icon icon={X} className="right" label="명령 닫기" onClick={close} />
      </div>
      <div className="assistant-body">
        <p className="target">대상 · {selected}</p>
        {log.map((x, i) => (
          <div className="success" key={i}>
            <Check size={14} />
            {x}
          </div>
        ))}
        {proposal ? (
          <>
            {proposal.message && <div className="agent-answer">{proposal.message}</div>}
            {proposal.view ? (
              <p>화면 조작 미리보기</p>
            ) : (
              <p>
                예상 길이 {tc(duration(p))} → {tc(duration(proposal.project))}
              </p>
            )}
            {proposal.detected && (
              <div className="scan-count">
                <strong>
                  선택 {checked.filter(Boolean).length} / {checked.length}
                </strong>
                <button onClick={() => void subset(checked.map(() => true))}>모두 선택</button>
                <button onClick={() => void subset(checked.map(() => false))}>모두 해제</button>
              </div>
            )}
            <div className="review">
              {proposal.changes.map((line, i) => (
                <label key={i}>
                  {proposal.detected && (
                    <input
                      type="checkbox"
                      checked={!!checked[i]}
                      disabled={proposal.revision !== revision}
                      onChange={(e) => void subset(checked.map((v, k) => (i === k ? e.target.checked : v)))}
                    />
                  )}
                  <p>{line}</p>
                  {proposal.detected && (
                    <button
                      className="scan-go"
                      aria-label={String(i + 1) + '번 위치 보기'}
                      onClick={(e) => {
                        e.preventDefault()
                        const op = proposal.detected![i]
                        seek(op.type === 'ripple' ? op.a : 'frame' in op ? (op.frame ?? 0) : 0)
                      }}
                    >
                      보기
                    </button>
                  )}
                </label>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="method scan-tabs">
              <button
                disabled={loading}
                aria-pressed={!audio && !ai && !scene}
                className={!audio && !ai && !scene ? 'current' : ''}
                onClick={() => {
                  setScene(false)
                  setAudio(false)
                  setAi(false)
                  setError('')
                }}
              >
                빠른 명령
              </button>
              <button
                disabled={loading}
                aria-pressed={ai}
                className={ai ? 'current' : ''}
                onClick={() => {
                  setAi(true)
                  setScene(false)
                  setAudio(false)
                  setError('')
                }}
              >
                AI 연결
              </button>
              <button
                disabled={loading}
                aria-pressed={audio === true}
                className={audio === true ? 'current' : ''}
                onClick={() => {
                  setScene(false)
                  setAudio(true)
                  setAi(false)
                  setError('')
                }}
              >
                <AudioLines size={14} />
                무음 정리
              </button>
              <button
                disabled={loading}
                aria-pressed={scene}
                className={scene ? 'current' : ''}
                onClick={() => {
                  setScene(true)
                  setAudio(false)
                  setAi(false)
                  setError('')
                }}
              >
                장면 찾기
              </button>
              <button
                disabled={loading}
                aria-pressed={audio === 'beats'}
                className={audio === 'beats' ? 'current' : ''}
                onClick={() => {
                  setAi(false)
                  setScene(false)
                  setAudio('beats')
                  setError('')
                }}
              >
                강세 찾기
              </button>
            </div>
            {ai ? null : scene ? (
              <>
                <p>
                  선택한 영상에서 갑작스러운 장면 변화를 찾습니다. 민감도를 올리면 작은 변화도 감지합니다.
                </p>
                <label>
                  민감도
                  <input
                    aria-label="장면 민감도"
                    type="range"
                    min={0}
                    max={100}
                    value={sensitivity}
                    style={fill(sensitivity)}
                    onChange={(e) => setSensitivity(+e.target.value)}
                  />
                  {sensitivity}
                </label>
                <label>
                  작업
                  <select
                    aria-label="장면 처리"
                    value={markers ? 'markers' : 'split'}
                    onChange={(e) => setMarkers(e.target.value === 'markers')}
                  >
                    <option value="split">클립 분할</option>
                    <option value="markers">마커 추가</option>
                  </select>
                </label>
                <small>이 기기에서 분석합니다. 디졸브나 빠른 카메라 움직임은 직접 확인하세요.</small>
              </>
            ) : audio === 'beats' ? (
              <>
                <p>
                  선택한 클립에서 드럼이나 박수처럼 소리가 갑자기 커지는 지점을 찾습니다. 후보를 확인한 뒤
                  마커를 추가하세요.
                </p>
                <label>
                  민감도
                  <input
                    aria-label="강세 민감도"
                    type="range"
                    min="0"
                    max="100"
                    disabled={loading}
                    value={beatSensitivity}
                    style={fill(beatSensitivity)}
                    onChange={(e) => setBeatSensitivity(+e.target.value)}
                  />
                  <span>{beatSensitivity}</span>
                </label>
                <label>
                  최소 간격
                  <select
                    aria-label="강세 최소 간격"
                    value={minimumFrames}
                    disabled={loading}
                    onChange={(e) => setMinimumFrames(+e.target.value)}
                  >
                    {[3, 6, 9, 12, 15, 30, 60].map((n) => (
                      <option key={n} value={n}>
                        {n}프레임 · {n / 30}초
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  마커 추가
                  <select
                    aria-label="강세 선택 간격"
                    value={every}
                    disabled={loading}
                    onChange={(e) => setEvery(+e.target.value as 1 | 2 | 4 | 8)}
                  >
                    {[1, 2, 4, 8].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? '모든 강세' : '첫 강세부터 ' + n + '개마다'}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  규칙적인 박자와 차이가 날 수 있습니다. 기존 마커는 유지하고 한 번에 200개까지 제안합니다.
                </small>
              </>
            ) : audio ? (
              <>
                <p>
                  −42dBFS 아래 구간을 찾아 표시합니다. 선택한 구간은 원본 트랙과 리플 동기화가 켜진 잠금 해제
                  트랙에서 함께 삭제됩니다.
                </p>
                <label>
                  최소 무음 길이 (초)
                  <input
                    aria-label="최소 무음 길이"
                    type="number"
                    min=".1"
                    step=".1"
                    value={threshold}
                    onChange={(e) => setThreshold(+e.target.value)}
                  />
                </label>
                <label>
                  양쪽 여백 (초)
                  <input
                    aria-label="무음 여백"
                    type="number"
                    min="0"
                    step=".1"
                    value={padding}
                    onChange={(e) => setPadding(+e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <p>이 기기에서 처리하는 명령입니다. 아래 형식으로 한 줄에 하나씩 입력하세요.</p>
                <div className="examples">
                  {[
                    '3초부터 5초까지 리플 삭제',
                    '7초부터 9초까지 자막 산의 아침',
                    '크기 115%',
                    '0초에 크기 100%\n3초에 크기 118%',
                    '2초에 마커',
                    '음악 박자 4개마다 마커',
                    '9:16',
                    '속도 50%에서 150%',
                    '디졸브 18프레임',
                    '장면 찾아서 분할',
                    '자동 자막',
                    '미디어에만 가져오기',
                    '미리보기 540p',
                    'MP4 내보내기 준비',
                    '오디오 분리',
                    '피크 정규화 -1dBFS',
                    '0.7초 이상 무음 앞뒤 0.1초 남기고 줄여',
                  ].map((x) => (
                    <button key={x} onClick={() => setText(text ? text + '\n' + x : x)}>
                      {x}
                    </button>
                  ))}
                </div>
                <textarea
                  aria-label="편집 지시"
                  placeholder="편집할 내용을 입력하세요"
                  autoFocus
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault()
                      void analyze()
                    }
                  }}
                />
              </>
            )}
          </>
        )}
        {ai && (
          <div hidden={!!proposal}>
            <AgentUI key={p.id} s={s} range={range} pause={pause} onPlan={setProposal} onView={previewView} />
          </div>
        )}
        {loading && (
          <div className="scan-progress">
            <progress max={1} value={progress} />
            <span>{Math.floor(progress * 100)}%</span>
            <button onClick={() => abort.current?.abort()}>분석 중지</button>
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="warning"
            ref={(el) => {
              el?.scrollIntoView({ block: 'nearest' })
            }}
          >
            {error}
          </p>
        )}
      </div>
      <div className="assistant-action">
        {proposal ? (
          <>
            <button
              className="secondary"
              onClick={() => {
                proposal.resolved?.(false)
                setProposal(undefined)
              }}
            >
              취소
            </button>
            <button
              className="primary"
              disabled={revision !== proposal.revision || (!!proposal.detected && !checked.some(Boolean))}
              onClick={apply}
            >
              {proposal.view
                ? proposal.view.control.type === 'prepare_import'
                  ? '파일 선택'
                  : '화면 조작 실행'
                : '한 번에 적용'}
            </button>
          </>
        ) : (
          <>
            <Icon
              icon={Undo2}
              label="명령 실행 취소"
              disabled={!s.past.length || loading}
              onClick={() => {
                undo()
                setLog([])
              }}
            />
            {!ai && (
              <button
                className="primary"
                onClick={() => void analyze()}
                disabled={loading || (!text.trim() && !audio && !scene)}
              >
                {loading ? '분석 중' : '변경 미리보기'}
                <ArrowUp size={15} />
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
