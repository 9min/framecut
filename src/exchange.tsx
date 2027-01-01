import { useRef, useState } from 'react'
import { FileOutput, FileInput } from 'lucide-react'
import { download } from './archive.ts'
import { interchange, importCuts } from './interchange.ts'
import { Modal } from './ui.tsx'
import type { Project } from './model.ts'
export function Exchange({
  p,
  apply,
  close,
}: {
  p: Project
  apply: (p: Project) => void
  close: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [error, report] = useState('')
  function save(format: 'edl' | 'otio') {
    try {
      report('')
      download(
        new Blob([interchange(p, format)], {
          type: format === 'edl' ? 'text/plain;charset=utf-8' : 'application/json',
        }),
        p.title + '.' + format,
      )
    } catch (e) {
      report(e instanceof Error ? e.message : String(e))
    }
  }
  async function load(file: File) {
    try {
      report('')
      if (file.size > 16 * 1024 * 1024) throw Error('16MB 미만의 컷 목록을 선택하세요.')
      if (!/\.(otio|edl)$/i.test(file.name)) throw Error('OTIO 또는 EDL 파일을 선택하세요.')
      apply(importCuts(await file.text(), /\.edl$/i.test(file.name) ? 'edl' : 'otio', p))
    } catch (e) {
      report(e instanceof Error ? e.message : '컷 목록을 읽을 수 없습니다.')
    }
  }
  return (
    <Modal title="다른 편집기와 교환" close={close}>
      <div className="exchange">
        <p>
          30fps 기준으로 컷 위치와 원본 구간을 저장합니다. 받는 편집기에서 같은 이름의 원본 파일을 연결하세요.
        </p>
        {(p.clips.some((c) => c.adjustment) ||
          p.sequences?.some((s) => s.clips.some((c) => c.adjustment))) && (
          <p className="warning">조정 레이어는 컷 목록에서 제외됩니다.</p>
        )}
        <button className="secondary wide" onClick={() => save('otio')}>
          <FileOutput size={16} />
          OTIO 컷 목록 저장
        </button>
        <small>영상·오디오 각 8트랙 · 연결 오디오 · 마커 · 중첩 시퀀스</small>
        {p.clips.some((c) => c.sequence) && (
          <p>
            OTIO는 중첩된 컷과 원본 구간을 유지합니다. 다른 편집기에서 중첩과 내부 소리를 확인하세요. EDL로
            전달하려면 먼저 V1의 시퀀스를 펼치세요.
          </p>
        )}
        <button className="secondary wide" onClick={() => save('edl')}>
          <FileOutput size={16} />
          EDL 컷 목록 저장
        </button>
        <small>CMX 3600 · V1 동영상 컷 전용</small>
        <p>
          전환·자막·색상·믹스·모션은 전달되지 않습니다. 모든 편집을 보존하려면 원본 포함 백업을 사용하세요.
        </p>
        <hr />
        <input
          hidden
          ref={ref}
          type="file"
          aria-label="컷 목록 파일"
          accept=".otio,.edl"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void load(f)
          }}
        />
        <button className="secondary wide" onClick={() => ref.current?.click()}>
          <FileInput size={16} />컷 목록으로 새 프로젝트 열기
        </button>
        <small>
          현재 미디어의 파일명과 대조합니다. 원본을 먼저 가져오세요. 파일 속 외부 주소에는 접속하지 않습니다.
        </small>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
