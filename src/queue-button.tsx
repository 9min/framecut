import { useEffect, useSyncExternalStore } from 'react'
import { journal } from './queue-recovery.ts'
import { ListVideo } from 'lucide-react'
import { renders, needsSaving } from './render-queue.ts'

export function QueueButton({ open }: { open: () => void }) {
  const { jobs, paused } = useSyncExternalStore(renders.subscribe, renders.get)
  useEffect(journal.start, [])
  const { items, saving } = useSyncExternalStore(journal.subscribe, journal.get)
  const current = jobs.find((j) => j.status === 'rendering')
  const pending = jobs.filter((j) => j.status === 'waiting').length + Number(!!current)
  const ready = jobs.filter((j) => j.status === 'ready' && !j.downloaded).length
  const failed = jobs.some((j) => j.status === 'failed')
  const protect = saving || needsSaving(jobs)
  useEffect(() => {
    if (!protect) return
    const warn = (e: BeforeUnloadEvent) => {
      if (!needsSaving(renders.get().jobs) && !journal.get().saving) return
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [protect])
  const label = [
    '렌더 대기열 (Shift+E)',
    current?.previewHold
      ? '미리보기 우선 · 출력 대기'
      : current
        ? '출력 중 ' + Math.round(current.progress * 100) + '%'
        : '',
    paused ? '대기 정지' : '',
    ready ? '저장 가능 ' + ready + '개' : '',
    items.length ? '이전 작업 복구 ' + items.length + '개' : '',
    failed ? '실패한 작업 있음' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <button type="button" title={label} aria-label="렌더 대기열" className="icon queue-button" onClick={open}>
      <ListVideo size={18} />
      {pending || ready || failed || items.length ? (
        <span className={failed ? 'fail' : (paused || current?.previewHold) && pending ? 'halt' : ''}>
          {failed ? '!' : pending || ready || items.length}
        </span>
      ) : null}
      {current && (
        <b
          data-held={!!current.previewHold}
          data-progress={current.progress}
          style={{ transform: 'scaleX(' + current.progress + ')' }}
        />
      )}
    </button>
  )
}
