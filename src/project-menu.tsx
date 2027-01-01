import { useEffect, useState, useMemo } from 'react'
import {
  FileOutput,
  ListVideo,
  Grid2X2,
  Smartphone,
  Copy,
  FilePlus2,
  FolderOpen,
  Square,
  FileAudio,
  ChevronDown,
  Download,
  Film,
  Upload,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Modal } from './ui.tsx'
import { savedProjects, type Session, type ProjectInfo } from './store.ts'
import { archivePlan } from './archive-scope.ts'
import { type Project, duration, tc } from './model.ts'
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
  catalog: () => void
  exchange: () => void
  backup: (timeline?: Project) => void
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
  catalog,
  backup,
  restore,
  load,
  duplicate,
}: Props) {
  const current = s.state.project
  const cover = current.assets.find((a) => a.poster)?.poster
  const [query, search] = useState(request?.action === 'find' ? (request.title ?? '') : '')
  const [scope, chooseScope] = useState(request?.action === 'archive')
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
  if (scope) return <ArchiveDialog s={s} close={close} backup={backup} />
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
          <div className="project-backup-action">
            <button onClick={() => backup()}>
              <Download />
              원본 포함 백업
            </button>
            <button
              aria-label="백업 옵션"
              title="타임라인에 사용한 원본만 백업"
              onClick={() => chooseScope(true)}
            >
              <ChevronDown />
            </button>
          </div>
          <button onClick={restore}>
            <Upload />
            백업 복원
          </button>
          <button onClick={exchange}>
            <FileOutput />
            다른 편집기와 교환
          </button>
          {!!current.sequences?.length && (
            <button onClick={catalog}>
              <ListVideo />
              시퀀스 관리
            </button>
          )}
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

function fileSize(value: number) {
  const unit = value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : value >= 1024 ? 1 : 0
  return (
    (value / 1024 ** unit).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) +
    ' ' +
    ['B', 'KiB', 'MiB', 'GiB'][unit]
  )
}
function ArchiveDialog({ s, close, backup }: Pick<Props, 's' | 'close' | 'backup'>) {
  const { project } = s.state
  const info = useMemo(() => archivePlan(project, s.files), [project, s.files])
  const [offset, setOffset] = useState(0)
  const [excluded, toggle] = useState(false)
  const [query, search] = useState('')
  const list = excluded ? info.omitted : info.timeline.assets
  const needle = canonical(query)
  const matches = needle ? list.filter((a) => canonical(a.name).includes(needle)) : list
  const seq = info.timeline.sequences?.length ?? 0
  const omittedSeq = (project.sequences?.length ?? 0) - seq
  return (
    <Modal title="타임라인 백업" close={close}>
      <div className="archive-scope">
        <p>
          편집에 쓰는 파일은 전체 길이로 보관합니다. 비활성 트랙과 중첩 시퀀스의 원본, 멀티캠의 모든 각도가
          포함됩니다.
        </p>
        <div className="archive-counts">
          <div>
            <span>보관할 원본</span>
            <b>{fileSize(info.bytes)}</b>
          </div>
          <div>
            <span>제외할 원본</span>
            <b>{fileSize(info.saved)}</b>
          </div>
        </div>
        <p>
          중첩 시퀀스 {seq}개 포함 · {omittedSeq}개 제외
          {' · 원본 파일 용량 기준'}
        </p>
        <div className="archive-tabs">
          <button
            aria-pressed={!excluded}
            onClick={() => {
              toggle(false)
              setOffset(0)
            }}
          >
            포함 {info.timeline.assets.length}
          </button>
          <button
            aria-pressed={excluded}
            onClick={() => {
              toggle(true)
              setOffset(0)
            }}
          >
            제외 {info.omitted.length}
          </button>
          <input
            aria-label="백업 원본 검색"
            placeholder="파일 이름 검색"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              setOffset(0)
            }}
          />
        </div>
        <div className="archive-list" key={offset + (excluded ? 'o' : 'i') + query}>
          {matches.slice(offset, offset + 60).map((a) => (
            <div key={a.id}>
              {a.poster ? <img alt="" src={a.poster} /> : <FileAudio />}
              <span title={a.name}>{a.name}</span>
              <small>{fileSize(info.size(a))}</small>
            </div>
          ))}
          {!matches.length && (
            <p>
              {query
                ? '검색한 원본이 없습니다.'
                : excluded
                  ? '제외할 원본이 없습니다.'
                  : '포함할 원본이 없습니다.'}
            </p>
          )}
        </div>
        {matches.length > 60 && (
          <div className="project-pages">
            <button
              disabled={offset === 0}
              aria-label="이전 파일 목록"
              onClick={() => setOffset(offset - 60)}
            >
              <ChevronLeft size={15} />
            </button>
            {offset / 60 + 1} / {Math.ceil(matches.length / 60)}
            <button
              disabled={offset + 60 >= matches.length}
              aria-label="다음 파일 목록"
              onClick={() => setOffset(offset + 60)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
        <p>검색은 목록에만 적용됩니다. 제외한 항목도 이 브라우저의 원래 편집본에는 남습니다.</p>
        <div className="archive-buttons">
          <button onClick={() => backup()}>전체 백업</button>
          <button className="primary" onClick={() => backup(info.timeline)}>
            타임라인만 백업
          </button>
        </div>
      </div>
    </Modal>
  )
}
