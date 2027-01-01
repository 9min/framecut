import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { PairingProps } from './pairing.tsx'
import { tc } from './model.ts'
import type { Approval } from './bridge.ts'
import { Modal } from './ui.tsx'
import { deferred } from './deferred.tsx'
const Tools = deferred(
  () => import('./tools.tsx').then((m) => m.default),
  (state, retry) =>
    state === 'failed' ? (
      <button className="secondary wide" onClick={retry}>
        외부 도구 다시 시도
      </button>
    ) : (
      <p role="status">외부 도구를 여는 중</p>
    ),
)
type Props = PairingProps & {
  open: boolean
  setOpen: (open: boolean) => void
  online: (active: boolean) => void
}
type Attempt = { project: string; timer: number; stop?: () => void }
export function Connection({ s, seek, pause, add, controls, open, setOpen, online }: Props) {
  const latest = useRef({ controls, seek, pause })
  latest.current = { controls, seek, pause }
  const [external, setExternal] = useState(false)
  const [approval, setApproval] = useState<Approval>()
  const [connection, setConnection] = useState('연결 안 됨')
  const holder = useRef<Attempt | null>(null)
  const connecting = connection === '연결 중',
    connected = connection === '연결됨'
  const active = (job: Attempt) => holder.current === job && job.project === s.state.project.id
  function drop() {
    const pending = holder.current
    holder.current = null
    if (!pending) return
    clearTimeout(pending.timer)
    pending.stop?.()
  }
  useLayoutEffect(() => drop, [])
  function disconnect(note: string) {
    drop()
    setApproval(undefined)
    online(false)
    setConnection(note)
  }
  function close() {
    if (connecting) disconnect('연결 취소됨')
    setOpen(false)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (holder.current) return
    const code = String(new FormData(e.currentTarget).get('code'))
    const job: Attempt = {
      project: s.state.project.id,
      timer: window.setTimeout(() => {
        if (active(job)) disconnect('연결 시간 초과 · 코드를 다시 발급하세요.')
      }, 15000),
    }
    holder.current = job
    setConnection('연결 중')
    try {
      const { connect } = await import('./bridge.ts')
      // Loading can finish after cancellation, a retry, or a project switch.
      if (!active(job)) return
      job.stop = connect(code, {
        session: s,
        controls: { run: (c) => latest.current.controls.run(c), read: () => latest.current.controls.read() },
        seek: (n) => latest.current.seek(n),
        pause: () => latest.current.pause(),
        show: (a) => {
          if (active(job)) setApproval(a)
        },
        status: (value) => {
          if (!active(job)) return
          clearTimeout(job.timer)
          setConnection(value)
          const ready = value === '연결됨'
          online(ready)
          if (ready) setOpen(false)
          else {
            holder.current = null
            setApproval(undefined)
          }
        },
      })
    } catch (error) {
      if (active(job)) disconnect(error instanceof Error ? error.message : '연결할 수 없습니다.')
    }
  }
  return (
    <>
      {open && (
        <Modal title="MCP 연결" close={close}>
          <div className="method">
            <button className={!external ? 'current' : ''} onClick={() => setExternal(false)}>
              편집기 제어
            </button>
            <button
              className={external ? 'current' : ''}
              onClick={() => setExternal(true)}
              disabled={connecting}
            >
              외부 도구
            </button>
          </div>
          {external ? (
            <Tools
              add={(f) => {
                close()
                add(f)
              }}
            />
          ) : (
            <>
              <p>
                Codex 또는 Claude Code에서 Framecut 서버의 <code>editor_pair</code>를 실행해 받은 일회용
                코드를 입력하세요.
              </p>
              <p className="connect-state" role="status">
                {connection}
              </p>
              {connected ? (
                <button className="secondary wide" onClick={() => disconnect('연결 해제됨')}>
                  연결 해제
                </button>
              ) : (
                <form onSubmit={submit}>
                  <input
                    name="code"
                    aria-label="일회용 코드"
                    className="code"
                    autoComplete="off"
                    placeholder="일회용 코드"
                    required
                    disabled={connecting}
                  />
                  <p className="privacy">
                    연결한 도구가 현재 탭의 클립 이름, 자막, 속성을 읽고 재생·구간·미리보기를 조작하거나
                    내보내기 창을 열 수 있습니다. 로컬에서 찾은 장면·무음 구간의 시간 정보도 공유합니다.
                    편집을 적용하기 전에 확인 창이 열립니다.
                  </p>
                  {connecting ? (
                    <button
                      type="button"
                      className="secondary wide"
                      key="cancel"
                      onClick={(e) => {
                        e.preventDefault()
                        disconnect('연결 취소됨')
                      }}
                    >
                      연결 취소
                    </button>
                  ) : (
                    <button key="connect" className="primary wide" type="submit">
                      이 프로젝트 연결
                    </button>
                  )}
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
