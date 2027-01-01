import { useState, useSyncExternalStore } from 'react'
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
export function QueuePanel({
  add,
  review,
  canAdd,
  close,
}: {
  add: () => void
  review: (r: Receipt) => void
  canAdd: boolean
  close: () => void
}) {
  const { jobs, paused } = useSyncExternalStore(renders.subscribe, renders.get)
  const [prefer, setPrefer] = useState(renders.prioritizePlayback)
  const [deleting, setDeleting] = useState<number>()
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
                    ? '작업 없음'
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
          <span>이 탭을 닫거나 새로고침하면 대기열과 결과가 사라집니다.</span>
          <span title="완료 파일과 예약한 예상 용량의 합계">
            예상 {Math.ceil(reserved(jobs) / 1048576)} / 512 MiB · {jobs.length}/{maxJobs}
          </span>
        </div>
      </div>
    </Modal>
  )
}
