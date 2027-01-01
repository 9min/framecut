import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileAudio, FolderOpen, Unlink } from 'lucide-react'
import { type MissingMedia, restoreMedia } from './store.ts'
import { Modal } from './ui.tsx'
import { tc } from './model.ts'
import { type Matched, pairOriginals } from './relink.ts'
import { probe } from './probe.ts'
import './relink.css'

export function RelinkDialog({
  request,
  close,
  resume,
}: {
  request: MissingMedia
  close: () => void
  resume: () => void
}) {
  const { missing } = request
  const chooser = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const target = useRef<string | undefined>(undefined)
  const [links, setLinks] = useState(new Map<string, Matched>())
  const [note, report] = useState('')
  const [status, progress] = useState('')
  const [writing, save] = useState(false)
  const busy = !!status || writing
  const legacy = missing.some((a) => !a.sourceTag)
  useEffect(() => () => controller.current?.abort(), [])
  function choose(id?: string) {
    if (busy || !chooser.current) return
    target.current = id
    chooser.current.multiple = !id
    chooser.current.click()
  }
  async function select(files: File[]) {
    if (!files.length || busy) return
    report('')
    const job = new AbortController()
    controller.current = job
    try {
      const assets = await probe(
        files,
        (n) => progress('원본 확인 중 · ' + (n + 1) + ' / ' + files.length),
        job.signal,
      )
      if (job.signal.aborted) return
      const candidates = assets.map((preview, i) => ({ preview, file: files[i] }))
      const { result, matched, ambiguous } = pairOriginals(missing, candidates, links, target.current)
      setLinks(result)
      if (ambiguous) report('일치하는 파일이 여럿입니다. 각 항목에서 원본을 하나씩 선택하세요.')
      else if (!matched)
        report('일치하는 원본을 찾지 못했습니다. 파일의 내용과 길이, 화면 크기와 오디오를 확인하세요.')
    } catch (e) {
      if (!job.signal.aborted) report(String(e))
    } finally {
      if (!job.signal.aborted) progress('')
      controller.current = null
    }
  }
  async function apply() {
    if (busy || links.size !== missing.length) return
    save(true)
    report('')
    try {
      await restoreMedia(request, new Map(Array.from(links, ([key, value]) => [key, value.file])))
      resume()
    } catch (e) {
      report(String(e))
      save(false)
    }
  }
  return (
    <Modal
      title="누락된 원본 연결"
      close={() => {
        if (!writing) close()
      }}
    >
      <div className="media-relink">
        <input
          ref={chooser}
          type="file"
          aria-label="연결할 원본 파일"
          hidden
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            e.currentTarget.value = ''
            void select(files)
          }}
        />
        <div className="relink-heading">
          <strong title={request.title}>{request.title}</strong>
          <span>
            {links.size} / {missing.length}개 확인
          </span>
        </div>
        <p>
          이 브라우저에 없는 파일을 선택하세요. 편집 위치와 효과를 유지하고 같은 원본을 쓰는 사본에도
          연결합니다.
        </p>
        <div className="relink-list">
          {missing.map((a) => {
            const found = links.get(a.id)
            return (
              <div key={a.id} className="relink-row">
                {a.poster ? <img alt="" src={a.poster} /> : <FileAudio />}
                <div>
                  <b title={a.name}>{a.name}</b>
                  <small>
                    {a.width ? a.width + ' × ' + a.height : '오디오'} · {tc(a.frames)}
                  </small>
                  {found && (
                    <span title={found.file.name}>
                      <CheckCircle2 size={13} />
                      {found.file.name}
                    </span>
                  )}
                </div>
                {found ? (
                  <button
                    disabled={busy}
                    aria-label={a.name + ' 선택 해제'}
                    onClick={() => {
                      const next = new Map(links)
                      next.delete(a.id)
                      setLinks(next)
                    }}
                  >
                    <Unlink size={14} /> 해제
                  </button>
                ) : (
                  <button disabled={busy} aria-label={a.name + ' 원본 찾기'} onClick={() => choose(a.id)}>
                    찾기
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {legacy ? (
          <p className="relink-legacy">
            이전 저장본은 이름과 미디어 정보로만 대조합니다. 동일한 이름의 다른 영상인지 확인하세요.
          </p>
        ) : (
          <p>파일 크기와 처음·중간·끝의 데이터 일부를 대조합니다. 이름을 바꾼 파일도 찾을 수 있습니다.</p>
        )}
        {note && <div role="alert">{note}</div>}
        <div className="relink-actions">
          <button disabled={busy || links.size === missing.length} onClick={() => choose()}>
            <FolderOpen size={15} />
            {status || '여러 파일 찾기'}
          </button>
          <button disabled={busy || links.size !== missing.length} className="primary" onClick={apply}>
            {writing ? '저장 중' : '연결하고 열기'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
