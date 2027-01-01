import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Cable } from 'lucide-react'
import { Modal } from './ui.tsx'
import type { Session } from './store.ts'
import type { Approval, MonitorControls } from './bridge.ts'
import { tc } from './model.ts'
const Tools = lazy(() => import('./tools.tsx'))
export function Pairing({
  s,
  seek,
  pause,
  add,
  controls,
}: {
  controls: MonitorControls
  add: (f: File) => void
  s: Session
  seek: (n: number) => void
  pause: () => void
}) {
  const latest = useRef(controls)
  latest.current = controls
  const [external, setExternal] = useState(false)
  const [open, setOpen] = useState(false)
  const [approval, setApproval] = useState<Approval>()
  const [connection, setConnection] = useState('연결 안 됨')
  const disconnect = useRef<null | (() => void)>(null)
  useEffect(
    () => () => {
      disconnect.current?.()
      disconnect.current = null
    },
    [s.state.project.id],
  )
  return (
    <>
      <button
        className={'mcp-button ' + (connection === '연결됨' ? 'connected' : '')}
        aria-label="MCP 연결"
        title="MCP 연결"
        onClick={() => {
          pause()
          setOpen(true)
        }}
      >
        <Cable size={16} />
        <span>MCP</span>
      </button>
      {open && (
        <Modal title="MCP 연결" close={() => setOpen(false)}>
          <div className="method">
            <button className={!external ? 'current' : ''} onClick={() => setExternal(false)}>
              편집기 제어
            </button>
            <button className={external ? 'current' : ''} onClick={() => setExternal(true)}>
              외부 도구
            </button>
          </div>
          {external ? (
            <Suspense fallback={<p>연결 모듈 로딩 중</p>}>
              <Tools
                add={(f) => {
                  setOpen(false)
                  add(f)
                }}
              />
            </Suspense>
          ) : (
            <>
              <p>
                Codex 또는 Claude Code에서 Framecut 서버의 <code>editor_pair</code>를 실행해 받은 일회용
                코드를 입력하세요.
              </p>
              <p className="connect-state">{connection}</p>
              {connection === '연결됨' ? (
                <button className="secondary wide" onClick={() => disconnect.current?.()}>
                  연결 해제
                </button>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const code = String(new FormData(e.currentTarget).get('code'))
                    try {
                      setConnection('연결 중')
                      const { connect } = await import('./bridge.ts')
                      disconnect.current = connect(code, {
                        session: s,
                        controls: { run: (c) => latest.current.run(c), read: () => latest.current.read() },
                        seek,
                        pause,
                        show: setApproval,
                        status: (v) => {
                          setConnection(v)
                          if (v === '연결됨') setOpen(false)
                        },
                      })
                    } catch (e) {
                      setConnection(String(e))
                    }
                  }}
                >
                  <input
                    name="code"
                    aria-label="일회용 코드"
                    className="code"
                    autoComplete="off"
                    placeholder="일회용 코드"
                    required
                  />
                  <p className="privacy">
                    연결한 도구가 현재 탭의 클립 이름, 자막, 속성을 읽고 재생·구간·미리보기를 조작하거나
                    내보내기 창을 열 수 있습니다. 로컬에서 찾은 장면·무음 구간의 시간 정보도 공유합니다.
                    편집을 적용하기 전에 확인 창이 열립니다.
                  </p>
                  <button className="primary wide" disabled={connection === '연결 중'}>
                    이 프로젝트 연결
                  </button>
                </form>
              )}
            </>
          )}
        </Modal>
      )}
      {approval && (
        <Modal title="MCP 편집 승인" close={() => approval.accept(false)}>
          <p>
            길이 {tc(approval.before)} → {tc(approval.after)}
          </p>
          <div className="review">
            {approval.changes.map((c, i) => (
              <p key={i}>{c}</p>
            ))}
          </div>
          <div className="place">
            <button className="secondary" onClick={() => approval.accept(false)}>
              거절
            </button>
            <button className="primary" onClick={() => approval.accept(true)}>
              편집 적용
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
