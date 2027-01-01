import { useState, useSyncExternalStore } from 'react'
import { Check, Gauge, HardDrive, Film, AlertCircle, Trash2 } from 'lucide-react'
import { Modal } from './ui.tsx'
import { FPS, short } from './model.ts'
import type { ProxyBatch } from './proxy-batch.ts'
import type { useProxies } from './proxy.tsx'
import { frameLabel } from './media-info.ts'
import { proxyBitrate, proxyRate } from './proxy-format.ts'
import './proxy-manager.css'

const mb = (n: number) => (n / 1024 / 1024).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + ' MB'
type Manager = ReturnType<typeof useProxies>['manager']
function Meter({ batch }: { batch: ProxyBatch }) {
  const { assets, index, overall, fraction } = useSyncExternalStore(batch.subscribe, batch.read)
  return (
    <div className="batch-meter">
      <span>
        <b>
          {index + 1} / {assets.length}
        </b>{' '}
        <span>
          {assets[index]?.name} · {Math.floor(fraction * 100)}%
        </span>{' '}
        <b>전체 {Math.floor(overall * 100)}%</b>
      </span>
      <progress aria-label="전체 생성 진행률" max={1} value={overall} />
    </div>
  )
}

export function ProxyManager({ manager, close }: { manager: Manager; close: () => void }) {
  const { assets, ready, batch, start, cancel, remove } = manager
  const [rate, setRate] = useState(manager.rate)
  const [excluded, change] = useState(() => new Set<string>())
  const active = useSyncExternalStore(batch.subscribe, batch.stage)
  const { assets: jobs, completed, errors, running } = batch.read()
  const done = new Set(running ? completed : [])
  const pending = assets.filter((a) => !ready[a.id] && !done.has(a.id))
  const selected = pending.filter((a) => !excluded.has(a.id))
  const high = pending.filter((a) => Math.max(a.width, a.height) >= 3840)
  const todo = new Set(running ? jobs.map((a) => a.id) : selected.map((a) => a.id))
  const stored = assets.reduce((sum, a) => sum + (ready[a.id]?.size || 0), 0)
  const approx = ((selected.reduce((sum, a) => sum + a.frames, 0) / FPS) * proxyBitrate(rate)) / 8
  const all = selected.length === pending.length
  const writable = !!navigator.storage?.getDirectory
  const failures = assets.filter((a) => errors[a.id] && !ready[a.id])
  return (
    <Modal title="프록시 관리" close={close}>
      <div className="proxy-manager">
        <p>
          긴 변이 960px를 넘는 영상의 편집용 사본을 순서대로 만듭니다. 내보내기와 음향은 원본을 사용합니다.
        </p>
        <div className="proxy-summary">
          <HardDrive size={15} />
          <b>{running ? 'H.264 · 960px · ' + rate + ' fps' : '사용 중 ' + mb(stored)}</b>
          <span>
            준비됨 {assets.length - pending.length} / {assets.length}
          </span>
        </div>
        {assets.length ? (
          <>
            {!!pending.length && !running && (
              <div className="proxy-rate" role="group" aria-label="프록시 프레임 속도">
                <span>새 프록시</span>
                {([30, 60] as const).map((n) => (
                  <button
                    key={n}
                    aria-label={'프록시 ' + n + 'fps'}
                    aria-pressed={rate === n}
                    onClick={() => setRate(n)}
                  >
                    {n} fps
                  </button>
                ))}
                <small>{rate === 60 ? '빠른 동작 확인' : '저장 공간 절약'}</small>
              </div>
            )}
            <div className="proxy-choose">
              <button
                disabled={running || !pending.length}
                onClick={() => change(all ? new Set(pending.map((a) => a.id)) : new Set())}
              >
                {all && pending.length ? '선택 해제' : '전체 선택'}
              </button>
              {high.length > 0 && high.length < pending.length && (
                <button
                  disabled={running}
                  onClick={() =>
                    change(
                      new Set(pending.filter((a) => Math.max(a.width, a.height) < 3840).map((a) => a.id)),
                    )
                  }
                >
                  4K만 선택
                </button>
              )}
              <span>{running ? '작업 중' : selected.length + '개 선택'}</span>
            </div>
            <div className="proxy-rows">
              {assets.map((a) => {
                const finished = !!ready[a.id] || done.has(a.id),
                  marked = todo.has(a.id)
                const failed = !finished && errors[a.id]
                return (
                  <div key={a.id} className="proxy-row">
                    <label data-ready={finished} data-busy={a.id === active} title={failed || a.name}>
                      <input
                        type="checkbox"
                        aria-label={a.name + ' 프록시'}
                        disabled={finished || running || !writable}
                        checked={!finished && marked}
                        onChange={(e) => {
                          const next = new Set(excluded)
                          if (e.target.checked) next.delete(a.id)
                          else next.add(a.id)
                          change(next)
                        }}
                      />
                      {a.poster ? <img alt="" src={a.poster} /> : <Film size={20} />}
                      <span>
                        <b>{a.name}</b>
                        <small>
                          {a.width} × {a.height} · {short(a.frames)}
                          {a.info?.estimatedFps ? ' · 원본 ' + frameLabel(a.info) : ''}
                        </small>
                      </span>
                      <em>
                        {finished ? (
                          <>
                            <Check size={14} />
                            사본 {ready[a.id] ? proxyRate(ready[a.id]) : rate} fps
                          </>
                        ) : failed ? (
                          <>
                            <AlertCircle size={14} />
                            실패
                          </>
                        ) : a.id === active ? (
                          '변환 중'
                        ) : running && marked ? (
                          '대기 중'
                        ) : (
                          '원본'
                        )}
                      </em>
                    </label>
                    {ready[a.id] && (
                      <button
                        type="button"
                        disabled={running}
                        className="icon"
                        title="프록시 삭제 · 원본 유지"
                        aria-label={a.name + ' 프록시 삭제'}
                        onClick={() => void remove(a)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        ) : (
          <div className="no-proxies">
            <Film size={22} />
            변환할 고해상도 영상을 가져오세요.
          </div>
        )}
        {running ? (
          <Meter batch={batch} />
        ) : (
          !!pending.length && (
            <small>예상 추가 용량 약 {mb(approx)} · 실제 용량은 영상에 따라 달라집니다.</small>
          )
        )}
        {!writable ? (
          <p className="warning" role="alert">
            이 브라우저에서는 로컬 파일 저장을 사용할 수 없습니다.
          </p>
        ) : (
          failures.length > 0 && (
            <p className="warning" role="alert">
              {failures.length}개 실패 · {failures[0].name} · {errors[failures[0].id]}
            </p>
          )
        )}
        <footer>
          {running ? (
            <>
              <button className="secondary" onClick={cancel}>
                작업 중지
              </button>
              <button className="primary" onClick={close}>
                편집 계속하기
              </button>
            </>
          ) : (
            <>
              <button className="secondary" onClick={close}>
                편집기로 돌아가기
              </button>
              {!!pending.length && (
                <button
                  className="primary"
                  disabled={!selected.length || !writable}
                  onClick={() => void start(selected, rate)}
                >
                  <Gauge size={16} />
                  {selected.length}개 프록시 만들기
                </button>
              )}
            </>
          )}
        </footer>
      </div>
    </Modal>
  )
}
