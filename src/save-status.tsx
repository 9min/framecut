import { useEffect, useSyncExternalStore } from 'react'
import { CloudCheck, CloudAlert, CloudUpload, Download } from 'lucide-react'
import type { Session } from './store.ts'

export function SaveStatus({ s, message }: { s: Session; message: (m: string) => void }) {
  const status = useSyncExternalStore(s.subscribeSave, s.readStatus)
  const failed = status.startsWith('저장 실패')
  useEffect(() => {
    if (status === '저장됨') return
    const protect = (e: BeforeUnloadEvent) => {
      if (s.status === '저장됨') return
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [s, status])
  return (
    <span title={status} className={'saved ' + (failed ? 'warning' : '')} onClick={() => message(s.status)}>
      {failed ? <CloudAlert /> : status === '저장 중' ? <CloudUpload /> : <CloudCheck />}
      <span>{failed ? '저장 실패' : status}</span>
    </span>
  )
}

export function SaveWarning({ s, backup }: { s: Session; backup: () => void }) {
  const status = useSyncExternalStore(s.subscribeSave, s.readStatus)
  if (!status.startsWith('저장 실패')) return null
  return (
    <div role="alert" className="save-error">
      <span>
        {status.includes('다른 탭')
          ? '다른 탭에서 저장한 변경이 있습니다. 이 탭을 백업한 뒤 새로고침하세요.'
          : '자동 저장에 실패했습니다. 저장 공간을 확인하고 이 탭의 작업을 백업하세요.'}
      </span>
      <button className="secondary" onClick={backup}>
        <Download size={15} />이 탭 백업
      </button>
    </div>
  )
}
