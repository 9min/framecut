import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, ShieldCheck } from 'lucide-react'
import type { Transport } from './commands.ts'
import { readAgentResponse, type AgentProgress } from './agent-stream.ts'
import './agent-stream.css'
import type { Session } from './store.ts'
import type { ChatTurn } from './agent-input.ts'
import type { Project } from './model.ts'
type Provider = 'codex' | 'claude'
const names = { codex: 'Codex', claude: 'Claude' }
type Connection = { port: number; secret: string; enabled: Provider[] }
type Pending = {
  json: string
  includeNotes: boolean
  selectedIds: string[]
  revision: number
  head: number
  selection: string
  range?: { a: number; b: number }
}

export function AgentUI({
  s,
  range,
  onPlan,
  onView,
  pause,
}: {
  range?: { a: number; b: number }
  s: Session
  onView: (control: Transport, message: string, resolved: (applied: boolean) => void) => void
  onPlan: (p: {
    project: Project
    changes: string[]
    revision: number
    message?: string
    resolved?: (applied: boolean) => void
  }) => void
  pause: () => void
}) {
  const activeRange = useRef(range)
  useLayoutEffect(() => {
    activeRange.current = range
  }, [range])
  const [code, setCode] = useState('')
  const [connection, setConnection] = useState<Connection>()
  const [provider, setProvider] = useState<Provider>('codex')
  const [prompt, setPrompt] = useState('')
  const [threads, setThreads] = useState<Record<Provider, ChatTurn[]>>({ codex: [], claude: [] })
  const [includeNotes, setIncludeNotes] = useState(false)
  const [includeHistory, setIncludeHistory] = useState(true)
  const [request, setRequest] = useState<Pending>()
  const turns = threads[provider]
  const feed = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = feed.current
    const body = el?.closest('.assistant-body')
    if (!el || !body) return
    el.scrollTop = el.scrollHeight
    body.scrollTop = body.scrollHeight
  }, [turns, request])
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const [live, showLive] = useState<AgentProgress>()
  const output = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = output.current
    if (el) el.scrollTop = el.scrollHeight
  }, [live])
  useEffect(() => () => abort.current?.abort(), [])
  async function call(action: 'status' | Provider) {
    if (abort.current) return
    const controller = new AbortController()
    let pending = 0,
      last: AgentProgress
    const receive = (value: AgentProgress) => {
      last = value
      pending ||= requestAnimationFrame(() => {
        pending = 0
        if (!controller.signal.aborted && abort.current === controller) showLive(last)
      })
    }
    abort.current = controller
    const timeout = setTimeout(() => controller.abort('timeout'), 95000)
    setError('')
    setBusy(true)
    try {
      const [port, secret] = code.trim().split('.')
      if (
        !connection &&
        (!/^\d{4,5}\.[a-f0-9]{40}$/.test(code.trim()) || Number(port) > 65535 || Number(port) < 1024)
      )
        throw Error('로컬 연결 코드를 확인하세요.')
      const link = connection ?? { port: Number(port), secret }
      if (action !== 'status') {
        if (!request || !connection) return
        if (
          s.state.revision !== request.revision ||
          s.state.head !== request.head ||
          s.state.selection !== request.selection ||
          JSON.stringify(s.picked) !== JSON.stringify(request.selectedIds) ||
          range?.a !== request.range?.a ||
          range?.b !== request.range?.b
        ) {
          setRequest(undefined)
          throw Error('편집 위치나 프로젝트가 변경되었습니다. 전송 정보를 다시 확인하세요.')
        }
      }
      const response = await fetch('http://127.0.0.1:' + link.port + '/' + action, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: {
          Authorization: 'Bearer ' + link.secret,
          'Content-Type': 'application/json',
          Accept: action === 'status' ? 'application/json' : 'application/x-ndjson',
        },
        body: action === 'status' ? '{}' : request?.json,
        signal: controller.signal,
      })
      const data = await readAgentResponse(response, receive, controller.signal)
      controller.signal.throwIfAborted()
      if (action === 'status') {
        const enabled: Provider[] = (['codex', 'claude'] as const).filter((x) => data.enabled?.includes(x))
        if (!enabled.length) throw Error('로컬 서버에서 API 키를 설정하고 다시 시작하세요.')
        setConnection({ ...link, enabled })
        setProvider(enabled[0])
        setCode('')
      } else if (request) {
        const { plan, agentReply } = await import('./commands.ts')
        controller.signal.throwIfAborted()
        if (
          s.state.revision !== request.revision ||
          s.state.head !== request.head ||
          s.state.selection !== request.selection ||
          activeRange.current?.a !== request.range?.a ||
          activeRange.current?.b !== request.range?.b ||
          JSON.stringify(s.picked) !== JSON.stringify(request.selectedIds)
        ) {
          setRequest(undefined)
          throw Error('답변을 기다리는 동안 프로젝트가 바뀌었습니다. 다시 요청하세요.')
        }
        const checked = agentReply.safeParse(data)
        if (!checked.success) throw Error('제안을 해석할 수 없습니다.')
        const { operations, control, message } = checked.data
        const draft = operations.length ? plan(s.state.project, operations) : undefined
        const remember = (disposition: ChatTurn['disposition']) => {
          const turn: ChatTurn = {
            prompt: JSON.parse(request.json).prompt,
            answer: message,
            disposition,
            revision: request.revision,
          }
          setThreads((all) => ({ ...all, [provider]: [...all[provider], turn].slice(-6) }))
          setPrompt('')
        }
        setRequest(undefined)
        if (control) onView(control, message, (applied) => remember(applied ? 'applied' : 'declined'))
        else if (draft)
          onPlan({
            ...draft,
            revision: request.revision,
            message,
            resolved: (applied) => remember(applied ? 'applied' : 'declined'),
          })
        else remember('answer')
      }
    } catch (e) {
      setError(
        controller.signal.aborted
          ? controller.signal.reason === 'timeout'
            ? '응답 시간이 초과되었습니다.'
            : '요청을 중지했습니다.'
          : e instanceof TypeError
            ? '로컬 서버 실행 상태와 연결 코드를 확인하세요.'
            : e instanceof Error
              ? e.message
              : '연결에 실패했습니다.',
      )
    } finally {
      clearTimeout(timeout)
      cancelAnimationFrame(pending)
      showLive(undefined)
      setBusy(false)
      abort.current = null
    }
  }
  async function preview() {
    pause()
    setError('')
    const { revision, project, head, selection } = s.state
    const [{ summarize }, { agentInput }] = await Promise.all([
      import('./commands.ts'),
      import('./agent-input.ts'),
    ])
    const data = agentInput.safeParse({
      prompt,
      history: includeHistory && turns.length ? turns : undefined,
      project: { ...summarize(project, includeNotes), head, selection, selectedIds: s.picked, range },
    })
    if (!data.success) {
      setError('편집 정보와 지시를 확인하세요.')
      return
    }
    const json = JSON.stringify(data.data)
    if (json.length > 120000) {
      setError('보낼 편집 정보가 너무 큽니다. 작은 프로젝트로 시도하세요.')
      return
    }
    setRequest({
      includeNotes,
      revision,
      head,
      selection,
      json,
      range,
      selectedIds: [...data.data.project.selectedIds!],
    })
    setIncludeNotes(false)
  }
  return (
    <div className="agent-ui">
      {!connection ? (
        <>
          <b>로컬 AI 연결</b>
          <p>
            터미널에서 API 키를 설정한 뒤 <code>npm run agent</code>를 실행하세요. 아래에는 터미널에 표시된
            연결 코드만 붙여넣으세요.
          </p>
          <input
            type="password"
            aria-label="AI 연결 코드"
            placeholder="로컬 연결 코드"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
          />
          <button className="primary" onClick={() => void call('status')} disabled={busy || !code.trim()}>
            서버 연결
          </button>
        </>
      ) : (
        <>
          <div className="agent-options">
            {connection.enabled.map((k) => (
              <button
                key={k}
                disabled={busy || !!request}
                className={k === provider ? 'chosen' : ''}
                onClick={() => {
                  if (provider !== k) setPrompt('')
                  setProvider(k)
                  setError('')
                }}
              >
                {names[k]}
              </button>
            ))}
            <button
              className="right"
              disabled={busy}
              onClick={() => {
                setConnection(undefined)
                setIncludeNotes(false)
                setRequest(undefined)
                setError('')
                setThreads({ codex: [], claude: [] })
                setPrompt('')
              }}
            >
              연결 해제
            </button>
          </div>
          {request && busy ? null : request ? (
            <>
              <b>
                <ShieldCheck size={15} /> {names[provider]}에 보낼 정보
              </b>
              <p>
                제목, 파일명, 원본 규격과 크기, 컷과 자막, 재생 위치, 선택한 구간과 클립 정보
                {request.includeNotes ? '와 검토 메모 및 답글' : ''}, 지시
                {includeHistory && turns.length ? '와 이전 대화 ' + turns.length + '건' : ''}가 전송됩니다.
                영상과 음원 원본은 전송되지 않습니다. API 요금이 발생할 수 있습니다.
              </p>
              <details>
                <summary>전송 내용 전체 보기</summary>
                <pre>{JSON.stringify(JSON.parse(request.json), null, 2)}</pre>
              </details>
              {!busy && (
                <>
                  <button className="primary" onClick={() => void call(provider)}>
                    전송하고 제안 받기
                    <ArrowUp size={15} />
                  </button>
                  <button
                    className="secondary"
                    onClick={() => {
                      setRequest(undefined)
                      setError('')
                    }}
                  >
                    지시 수정
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {turns.length ? (
                <>
                  <div
                    className="turn-feed"
                    role="log"
                    aria-label={names[provider] + ' 최근 대화'}
                    ref={feed}
                  >
                    {turns.map((turn, i) => (
                      <article key={i}>
                        <div>{turn.prompt}</div>
                        <p>
                          <strong>{names[provider]}</strong>
                          {turn.disposition === 'answer'
                            ? '답변'
                            : turn.disposition === 'applied'
                              ? '적용함'
                              : '적용 취소'}
                        </p>
                        <span>{turn.answer}</span>
                      </article>
                    ))}
                  </div>
                  <div className="turn-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={includeHistory}
                        onChange={(e) => setIncludeHistory(e.target.checked)}
                      />
                      이전 대화 {turns.length}건 포함
                    </label>
                    <button onClick={() => setThreads((t) => ({ ...t, [provider]: [] }))}>기록 지우기</button>
                  </div>
                </>
              ) : (
                <p>
                  편집을 요청하고 이어서 대화하세요. 이 패널에서 모델별로 최근 여섯 번의 대화만 기억합니다.
                </p>
              )}
              {!!s.state.project.notes?.length && (
                <div className="turn-options">
                  <label>
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => setIncludeNotes(e.target.checked)}
                    />
                    검토 메모 {s.state.project.notes.length}개 포함
                    {s.state.project.notes.some((n) => n.replies?.length) ? ' (답글 포함)' : ''}
                  </label>
                </div>
              )}
              <textarea
                maxLength={3000}
                aria-label="AI 편집 요청"
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    (e.ctrlKey || e.metaKey) &&
                    !busy &&
                    prompt.trim()
                  ) {
                    e.preventDefault()
                    void preview()
                  }
                }}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="첫 장면을 조금 더 밝게 하고 3초에 마커를 추가해 줘"
              />
              <button className="primary" disabled={busy || !prompt.trim()} onClick={() => void preview()}>
                전송 정보 확인
              </button>
            </>
          )}
        </>
      )}
      {busy && request && (
        <div className="agent-stream">
          <div className="agent-progress">
            <b role="status">
              {live?.status === 'checking'
                ? '편집 제안 확인 중'
                : live?.status === 'writing'
                  ? names[provider] + ' 응답 작성 중'
                  : live
                    ? names[provider] + ' 응답 대기 중'
                    : '요청을 보내는 중'}
            </b>
            <button className="secondary" onClick={() => abort.current?.abort()}>
              요청 중지
            </button>
          </div>
          <span className="sent-prompt">{prompt}</span>
          {live?.text && (
            <p ref={output} className="draft-response" aria-label="작성 중인 답변">
              {live.text}
            </p>
          )}
          <small>답변이 완성되면 적용할 내용을 확인하세요.</small>
        </div>
      )}
      {busy && !request && (
        <button className="secondary" onClick={() => abort.current?.abort()}>
          요청 중지
        </button>
      )}
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
    </div>
  )
}
