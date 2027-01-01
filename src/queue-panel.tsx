import { MovieViewer } from './movie-viewer.tsx'
import type { Project } from './model.ts'
import { journal } from './queue-recovery.ts'
import { useState, useEffect, useSyncExternalStore } from 'react'
import {
  ListVideo,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  Download,
  Trash2,
  Pause,
  Play,
  Plus,
  AudioLines,
  Square,
} from 'lucide-react'
import { renders, maxJobs, reserved } from './render-queue.ts'
import { Icon, Modal } from './ui.tsx'
import { download } from './archive.ts'
import type { Receipt } from './delivery-review.tsx'
import './queue-panel.css'

const status = { waiting: '대기', rendering: '출력 중', ready: '완료', failed: '실패', canceled: '취소됨' }
const bytes = (size: number) =>
  size >= 1e6 ? (size / 1e6).toFixed(1) + ' MB' : Math.ceil(size / 1000) + ' KB'
function Recovery() {
  const { items, busy, error, warning } = useSyncExternalStore(journal.subscribe, journal.get)
  const [removing, setRemoving] = useState<string>()
  useEffect(() => {
    void journal.refresh()
  }, [])
  return (
    <>
      {warning && (
        <span role="alert" className="queue-alert">
          {warning}
        </span>
      )}
      {error && (
        <span role="alert" className="queue-alert">
          {error}
        </span>
      )}
      {items.length > 0 && (
        <section className="queue-recover">
          <div>
            <b>이전 탭의 작업 · {items.length}개</b>
            <button type="button" onClick={() => void journal.refresh()} disabled={!!busy}>
              목록 갱신
            </button>
          </div>
          <p>추가했을 때의 편집본을 대기 상태로 복구합니다. 대기열을 재개하면 처음부터 다시 출력합니다.</p>
          <ol>
            {items.map((item) => (
              <li key={item.key}>
                <div className="queue-file">
                  <strong title={item.info.name}>{item.info.name}</strong>
                  <small>{item.info.summary}</small>
                  <small>
                    {new Date(item.time).toLocaleString('ko-KR')} · 버전 {item.info.revision}
                  </small>
                </div>
                {removing === item.key ? (
                  <>
                    <button className="secondary" onClick={() => setRemoving(undefined)}>
                      유지
                    </button>
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() => {
                        setRemoving(undefined)
                        void journal.take(item, true)
                      }}
                    >
                      복구 정보 삭제
                    </button>
                  </>
                ) : (
                  <>
                    <button className="secondary" disabled={!!busy} onClick={() => void journal.take(item)}>
                      {busy === item.key ? '확인 중…' : '작업 복구'}
                    </button>
                    <button
                      disabled={!!busy}
                      aria-label={item.info.name + ' 복구 목록에서 삭제'}
                      onClick={() => setRemoving(item.key)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  )
}
export function QueuePanel({
  initial,
  project,
  jump,
  add,
  review,
  canAdd,
  close,
}: {
  project: Project
  initial?: { id: number; frame: number }
  jump: (frame: number) => void
  add: () => void
  review: (r: Receipt) => void
  canAdd: boolean
  close: () => void
}) {
  const { jobs, paused } = useSyncExternalStore(renders.subscribe, renders.get)
  const { saving, warning, items } = useSyncExternalStore(journal.subscribe, journal.get)
  const [chosen, choose] = useState(initial)
  const [prefer, setPrefer] = useState(renders.prioritizePlayback)
  const [deleting, setDeleting] = useState<number>()
  const shown = jobs.find((j) => j.id === chosen?.id)
  if (shown?.movie && shown.file)
    return (
      <MovieViewer
        file={shown.file}
        movie={shown.movie}
        name={shown.name}
        summary={shown.summary}
        frame={chosen!.frame}
        key={shown.id}
        jump={shown.origin?.deref() === project ? jump : undefined}
        save={() => {
          download(shown.file!, shown.name)
          renders.downloaded(shown.id)
        }}
        back={() => choose(undefined)}
        close={close}
      />
    )
  const active = jobs.find((j) => j.status === 'rendering')
  const waiting = jobs.filter((j) => j.status === 'waiting')
  const complete = jobs.filter((j) => j.status === 'ready')
  const ready = complete.filter((j) => !j.downloaded)
  const history = jobs.filter((j) => j !== active && j.status !== 'waiting').reverse()
  const ordered = active ? [active, ...waiting, ...history] : [...waiting, ...history]
  return (
    <Modal title="렌더 대기열" close={close}>
      <div className="queue-panel">
        <div className="queue-controls">
          <div role="status">
            <strong>
              {active
                ? '출력 중'
                : paused
                  ? '대기 정지'
                  : !jobs.length
                    ? items.length
                      ? '복구 가능'
                      : '작업 없음'
                    : jobs.some((j) => j.status === 'failed')
                      ? '오류 확인'
                      : '출력 종료'}
            </strong>
            <span>
              대기 {waiting.length} · 저장 가능 {ready.length}
            </span>
          </div>
          <button className="secondary" onClick={() => renders.pause(!paused)}>
            {paused ? <Play size={14} /> : <Pause size={14} />}
            {paused ? '대기열 재개' : active ? '현재 작업 후 정지' : '대기열 정지'}
          </button>
          <button className="primary" onClick={add} disabled={!canAdd || jobs.length >= maxJobs}>
            <Plus size={16} />
            작업 추가
          </button>
        </div>
        <Recovery />
        {!jobs.length ? (
          <div className="queue-empty">
            <ListVideo size={30} />
            <strong>여러 버전을 차례로 출력하세요</strong>
            <p>
              내보내기에서 형식과 범위를 고른 뒤 <b>대기열에 추가</b>를 누르세요. 창을 닫고 편집을 계속해도
              추가한 시점의 영상이 출력됩니다.
            </p>
          </div>
        ) : (
          <ol className="queue-list" aria-label="출력 작업">
            {ordered.map((j) => {
              const prefix = j.id + '번 '
              const running = j.status === 'rendering'
              const index = waiting.indexOf(j)
              const save = () => {
                if (j.file) {
                  download(j.file, j.name)
                  renders.downloaded(j.id)
                }
              }
              return (
                <li key={j.id} data-status={j.status} aria-label={prefix + j.name}>
                  <div className="queue-file">
                    <div>
                      <span>#{j.id}</span>
                      <strong title={j.name}>{j.name}</strong>
                    </div>
                    <small>{j.summary}</small>
                    <div>
                      <b>
                        {j.downloaded ? '다운로드 요청됨' : status[j.status]}
                        {running && ' ' + Math.round(j.progress * 100) + '%'}
                      </b>
                      {running && j.lane && <span>{j.lane === 'clean' ? '무자막' : j.lane}</span>}
                      <span>{j.file ? bytes(j.file.size) : '예상 ' + bytes(j.estimate)}</span>
                    </div>
                    {running && <progress aria-label={prefix + '출력 진행률'} value={j.progress} max={1} />}
                    {j.error && <p role="alert">{j.error}</p>}
                  </div>
                  <div className="queue-actions">
                    {deleting === j.id ? (
                      <>
                        <span>결과를 지울까요?</span>
                        <button className="secondary" onClick={() => setDeleting(undefined)}>
                          유지
                        </button>
                        <button
                          className="secondary warning"
                          onClick={() => {
                            renders.remove(j.id)
                            setDeleting(undefined)
                          }}
                        >
                          지우기
                        </button>
                      </>
                    ) : (
                      <>
                        {index >= 0 && (
                          <>
                            <Icon
                              label={prefix + '앞으로'}
                              icon={ChevronUp}
                              disabled={index === 0}
                              onClick={() => renders.move(j.id, -1)}
                            />
                            <Icon
                              label={prefix + '뒤로'}
                              icon={ChevronDown}
                              disabled={index === waiting.length - 1}
                              onClick={() => renders.move(j.id, 1)}
                            />
                          </>
                        )}
                        {j.file && (
                          <>
                            {j.movie && (
                              <button
                                className="secondary"
                                aria-label={prefix + '결과 확인'}
                                onClick={() => choose({ id: j.id, frame: 1 })}
                              >
                                <Play size={14} />
                                확인
                              </button>
                            )}
                            {j.receipt && (
                              <Icon
                                label={prefix + '음량 검수'}
                                icon={AudioLines}
                                onClick={() => review(j.receipt!)}
                              />
                            )}
                            <button className="secondary" aria-label={prefix + '저장'} onClick={save}>
                              <Download size={15} />
                              저장
                            </button>
                          </>
                        )}
                        {running || index >= 0 ? (
                          <button
                            className="secondary"
                            aria-label={prefix + '취소'}
                            onClick={() => renders.cancel(j.id)}
                          >
                            <Square size={11} />
                            취소
                          </button>
                        ) : (
                          <>
                            {!j.file && (
                              <button
                                className="secondary"
                                aria-label={prefix + '다시 시도'}
                                onClick={() => renders.retry(j.id)}
                              >
                                <RotateCcw size={14} />
                                다시 시도
                              </button>
                            )}
                            <Icon
                              label={prefix + '삭제'}
                              icon={Trash2}
                              onClick={() => {
                                if (j.file) setDeleting(j.id)
                                else renders.remove(j.id)
                              }}
                            />
                          </>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
        <label className="queue-priority">
          <input
            type="checkbox"
            checked={prefer}
            onChange={(e) => {
              setPrefer(e.target.checked)
              renders.setPriority(e.target.checked)
            }}
          />
          미리보기 우선 <small>재생 중에는 출력을 잠시 멈춥니다.</small>
        </label>
        <div className="queue-footer">
          <span>
            {saving
              ? '복구 정보 저장 중…'
              : warning
                ? '탭을 닫기 전에 출력 파일을 저장하세요.'
                : waiting.length || active || ready.length
                  ? '복구 정보 저장됨 · 완성된 파일은 직접 저장하세요.'
                  : '파일 대신 편집본과 출력 설정으로 복구합니다.'}
          </span>
          <span title="완료 파일과 예약한 예상 용량의 합계">
            예상 {Math.ceil(reserved(jobs) / 1048576)} / 512 MiB · {jobs.length}/{maxJobs}
          </span>
        </div>
      </div>
    </Modal>
  )
}
