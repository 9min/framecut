import { useEffect, useState } from 'react'
import {
  FileOutput,
  Grid2X2,
  Smartphone,
  Copy,
  FilePlus2,
  FolderOpen,
  Square,
  Download,
  Film,
  Upload,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Modal } from './ui.tsx'
import { savedProjects, type Session, type ProjectInfo } from './store.ts'
import { duration, tc } from './model.ts'
import type { Transport } from './commands.ts'
import './project-menu.css'

type Props = {
  s: Session
  request?: Extract<Transport, { type: 'prepare_project' }>
  close: () => void
  reset: (sample?: 'studio' | 'travel') => void
  versions: () => void
  choose: () => void
  clear: () => void
  exchange: () => void
  backup: () => void
  restore: () => void
  load: (x: ProjectInfo) => void
  duplicate: (title: string) => void
}
const pageSize = 6
const canonical = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, '')
export function ProjectMenu({
  s,
  request,
  close,
  reset,
  versions,
  choose,
  clear,
  exchange,
  backup,
  restore,
  load,
  duplicate,
}: Props) {
  const current = s.state.project
  const cover = current.assets.find((a) => a.poster)?.poster
  const [query, search] = useState(request?.action === 'find' ? (request.title ?? '') : '')
  const [copy, copyMode] = useState(request?.action === 'duplicate')
  const [name, rename] = useState(
    request?.action === 'duplicate' && request.title ? request.title : current.title + ' 사본',
  )
  const [projects, show] = useState<ProjectInfo[]>()
  const [error, warn] = useState('')
  const [page, go] = useState(0)
  useEffect(() => {
    let stale = false
    void s
      .saved()
      .then(savedProjects)
      .then((items) => {
        if (!stale) show(items.filter((x) => x.id !== current.id))
      })
      .catch((e) => {
        if (!stale) warn(String(e))
      })
    return () => {
      stale = true
    }
  }, [s, current.id])
  const needle = canonical(query)
  const rows = projects?.filter((x) => !needle || canonical(x.title).includes(needle)) ?? []
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  if (copy)
    return (
      <Modal title="프로젝트 사본 만들기" close={close}>
        <form
          className="project-copy"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) duplicate(name.trim())
          }}
        >
          <p>원본 미디어는 함께 사용합니다. 컷과 자막, 중첩 시퀀스는 사본에서 따로 편집할 수 있습니다.</p>
          <label>
            새 프로젝트 이름
            <input
              autoFocus
              maxLength={128}
              value={name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <button type="submit" className="primary wide" disabled={!name.trim() || name.trim().length > 128}>
            사본 만들고 열기
          </button>
        </form>
      </Modal>
    )
  return (
    <Modal title="프로젝트" close={close}>
      <div className="project-menu">
        <div className="project-actions">
          <button onClick={() => reset()}>
            <FilePlus2 />새 프로젝트
          </button>
          <button onClick={() => copyMode(true)}>
            <Copy />
            프로젝트 사본 만들기
          </button>
          <button onClick={choose}>
            <FolderOpen />
            파일 가져오기
          </button>
          <button onClick={versions}>
            <Smartphone />
            세로 버전 비교
          </button>
          <button onClick={backup}>
            <Download />
            원본 포함 백업
          </button>
          <button onClick={restore}>
            <Upload />
            백업 복원
          </button>
          <button onClick={exchange}>
            <FileOutput />
            다른 편집기와 교환
          </button>
          <button onClick={clear}>
            <Square />
            시퀀스 비우기
          </button>
          <button onClick={() => reset('travel')}>
            <Film />
            여행 필름 샘플 열기
          </button>
          <button onClick={() => reset('studio')}>
            <Grid2X2 />
            멀티캠 실습 열기
          </button>
          <p>이 브라우저에 자동 저장됩니다. 다른 기기로 옮기려면 원본을 포함해 백업하세요.</p>
        </div>
        <section className="recent-projects">
          {projects?.length === 0 && (
            <div className="project-current">
              {cover && <img src={cover} alt="" />}
              <small>현재 프로젝트</small>
              <b>{current.title}</b>
              <time>
                {current.ratio}　{tc(duration(current))}　·　미디어 {current.assets.length}개
              </time>
            </div>
          )}
          <h3>
            최근 프로젝트 <small>{projects?.length ?? ''}</small>
          </h3>
          <label className="search">
            <Search size={15} />
            <input
              autoFocus={request?.action === 'find'}
              aria-label="최근 프로젝트 검색"
              type="search"
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  close()
                }
              }}
              placeholder="프로젝트 이름 검색"
              value={query}
              onChange={(e) => {
                go(0)
                search(e.target.value)
              }}
            />
          </label>
          {error ? (
            <p role="alert">{error}</p>
          ) : !projects ? (
            <p>저장된 목록을 여는 중</p>
          ) : !rows.length ? (
            <p>{needle ? '일치하는 프로젝트가 없습니다.' : '다른 편집본을 저장하면 여기에 표시됩니다.'}</p>
          ) : null}
          {rows.slice(page * pageSize, (page + 1) * pageSize).map((x) => (
            <button key={x.id} title={x.title} onClick={() => load(x)} className="project-entry">
              <FolderOpen />
              <span>{x.title}</span>
              <small>{x.ratio}</small>
              <time>{tc(x.frames)}</time>
            </button>
          ))}
          {pages > 1 && (
            <div className="project-pages">
              <button disabled={!page} aria-label="이전 프로젝트 목록" onClick={() => go(page - 1)}>
                <ChevronLeft />
              </button>
              <span>
                {page + 1} / {pages}
              </span>
              <button
                disabled={page + 1 >= pages}
                aria-label="다음 프로젝트 목록"
                onClick={() => go(page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}
