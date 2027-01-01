import { useState } from 'react'
import { Cable } from 'lucide-react'
import { deferred } from './deferred.tsx'
import { Modal } from './ui.tsx'
import type { Session } from './store.ts'
import type { MonitorControls } from './bridge.ts'

export type PairingProps = {
  controls: MonitorControls
  add: (f: File) => void
  s: Session
  seek: (n: number) => void
  pause: () => void
}
const Connection = deferred(
  () => import('./connection.tsx').then((m) => m.Connection),
  (state, retry, props) =>
    props.open && (
      <Modal title="MCP 연결" close={() => props.setOpen(false)}>
        {state === 'failed' ? (
          <>
            <p>연결 화면을 불러올 수 없습니다. 편집은 계속할 수 있습니다.</p>
            <button className="secondary wide" onClick={retry}>
              연결 화면 다시 시도
            </button>
          </>
        ) : (
          <p role="status">연결 화면을 여는 중</p>
        )}
      </Modal>
    ),
)
export function Pairing(props: PairingProps) {
  const [open, setOpen] = useState(false)
  const [connected, online] = useState(false)
  return (
    <>
      <button
        className={'mcp-button ' + (connected ? 'connected' : '')}
        aria-label="MCP 연결"
        title={connected ? 'MCP 연결됨 · 연결 관리' : 'MCP 연결'}
        onClick={() => {
          props.pause()
          setOpen(true)
        }}
      >
        <Cable size={16} />
        <span>MCP</span>
      </button>
      {(open || connected) && <Connection {...props} open={open} setOpen={setOpen} online={online} />}
    </>
  )
}
