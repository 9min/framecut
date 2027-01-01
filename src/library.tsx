import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChartSpline,
  AudioLines,
  Clapperboard,
  ChevronDown,
  FolderInput,
  Image,
  Film,
  FolderOpen,
  Layers2,
  Gauge,
  Grid2X2,
  List,
  Music2,
  Plus,
  Search,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { type Clip, type Asset, type Project, short } from './model.ts'
import type { TrackEdit, CaptionTrackEdit } from './tracks.ts'
import { SequenceBin } from './sequences-ui.tsx'
import { Icon } from './ui.tsx'
import type { ScopeMode, ScopeReading } from './scope-types.ts'
import { deferred } from './deferred.tsx'
const VideoScopes = deferred(
  () => import('./video-scopes.tsx').then((m) => m.VideoScopes),
  (state, retry) =>
    state === 'failed' ? (
      <div className="empty-library">
        <button className="secondary" onClick={retry}>
          스코프 다시 열기
        </button>
      </div>
    ) : state === 'slow' ? (
      <div className="empty-library">스코프를 불러오고 있습니다.</div>
    ) : null,
)
const CaptionBin = deferred(
  () => import('./caption-bin.tsx').then((m) => m.CaptionBin),
  (state, retry) =>
    state === 'failed' ? (
      <div className="empty-library" role="alert">
        <p>텍스트 도구를 열 수 없습니다.</p>
        <button className="secondary" onClick={retry}>
          텍스트 다시 열기
        </button>
      </div>
    ) : state === 'slow' ? (
      <div className="empty-library" role="status">
        자막을 불러오고 있습니다.
      </div>
    ) : null,
)
export type LibraryProps = {
  scope: ScopeMode | 'off'
  showScopes: (m: ScopeMode | 'off') => void
  reading: { current: ScopeReading | null }
  source: HTMLCanvasElement | null
  captionAction: (a: TrackEdit | CaptionTrackEdit) => void
  viewSequence: (id: string) => void
  insertSequence: (id: string) => void
  adjustment: () => void
  arrange: () => void
  manageProxies: () => void
  reviewCaptions: () => void
  speech: () => void
  importText: (f: File) => Promise<void>
  exportText: (fmt: 'srt' | 'vtt') => void
  jump: (c: Clip) => void
  project: Project
  importFile: (mediaOnly?: boolean) => void
  insert: (a: Asset) => void
  addText: (s?: string) => void
  inspect: (a: Asset) => void
}
// The asset browser is independent of selection and playhead position.
// Keep callbacks current without re-rendering all posters during playback.
export function Library(props: LibraryProps) {
  const ref = useRef(props)
  useLayoutEffect(() => {
    ref.current = props
  }, [props])
  const actions = useMemo<Omit<LibraryProps, 'project' | 'source' | 'reading' | 'scope'>>(
    () => ({
      showScopes: (next) => ref.current.showScopes(next),
      viewSequence: (id) => ref.current.viewSequence(id),
      insertSequence: (id) => ref.current.insertSequence(id),
      captionAction: (a) => ref.current.captionAction(a),
      adjustment: () => ref.current.adjustment(),
      arrange: () => ref.current.arrange(),
      manageProxies: () => ref.current.manageProxies(),
      reviewCaptions: () => ref.current.reviewCaptions(),
      speech: () => ref.current.speech(),
      importText: (file) => ref.current.importText(file),
      exportText: (format) => ref.current.exportText(format),
      jump: (clip) => ref.current.jump(clip),
      importFile: (mediaOnly) => ref.current.importFile(mediaOnly),
      insert: (asset) => ref.current.insert(asset),
      addText: (text) => ref.current.addText(text),
      inspect: (asset) => ref.current.inspect(asset),
    }),
    [],
  )
  return (
    <Browser
      project={props.project}
      source={props.source}
      reading={props.reading}
      scope={props.scope}
      {...actions}
    />
  )
}
const Browser = memo(function Browser({
  project,
  scope,
  source,
  reading: scopeSummary,
  showScopes,
  captionAction,
  importFile,
  insertSequence,
  viewSequence,
  adjustment,
  arrange,
  manageProxies,
  insert,
  addText,
  inspect,
  reviewCaptions,
  speech,
  importText,
  exportText,
  jump,
}: LibraryProps) {
  const [query, setQuery] = useState(''),
    [tab, setTab] = useState('미디어'),
    [list, setList] = useState(false)
  const [reading, setReading] = useState(false)
  const [menu, setMenu] = useState(false)
  const dropdown = useRef<HTMLButtonElement>(null)
  function choose(mediaOnly: boolean) {
    setMenu(false)
    setQuery('')
    importFile(mediaOnly)
  }
  const search = query.trim().toLowerCase()
  const sequences = useMemo(() => {
    if (tab !== '미디어' || !project.sequences) return []
    const hidden = new Set(project.focus?.path.map((x) => x.seq))
    return project.sequences.filter((x) => !hidden.has(x.id) && x.name.toLowerCase().includes(search))
  }, [tab, project.sequences, project.focus, search])
  const assets = useMemo(
    () =>
      tab === '텍스트'
        ? []
        : project.assets.filter(
            (a) =>
              (tab === '오디오' ? a.kind === 'audio' : a.kind !== 'audio') &&
              a.name.toLowerCase().includes(search),
          ),
    [project.assets, tab, search],
  )
  return (
    <aside className="library panel">
      <nav>
        {[
          { name: '미디어', icon: Clapperboard },
          { name: '오디오', icon: Music2 },
          { name: '텍스트', icon: Type },
        ].map(({ name, icon: I }) => (
          <button
            key={name}
            className={scope === 'off' && tab === name ? 'chosen' : ''}
            onClick={() => {
              showScopes('off')
              setTab(name)
              setQuery('')
            }}
          >
            <I size={16} />
            {name}
          </button>
        ))}
        <button
          className={'scope-tab' + (scope !== 'off' ? ' chosen' : '')}
          title="영상 스코프 (Shift+C)"
          aria-label="영상 스코프"
          aria-pressed={scope !== 'off'}
          onClick={() => showScopes(scope === 'off' ? 'waveform' : 'off')}
        >
          <ChartSpline size={17} />
        </button>
      </nav>
      {scope !== 'off' ? (
        <VideoScopes
          key={project.id}
          mode={scope}
          source={source}
          summary={scopeSummary}
          change={showScopes}
        />
      ) : tab === '텍스트' ? (
        <CaptionBin
          project={project}
          captionAction={captionAction}
          addText={addText}
          reviewCaptions={reviewCaptions}
          speech={speech}
          importText={importText}
          exportText={exportText}
          jump={jump}
          query={query}
          setQuery={setQuery}
          reading={reading}
          setReading={setReading}
        />
      ) : (
        <>
          <div className="library-actions">
            <div
              className="import-actions"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && menu) {
                  e.stopPropagation()
                  setMenu(false)
                  dropdown.current?.focus()
                }
              }}
            >
              <button
                onClick={() => choose(false)}
                className="secondary"
                title="가져와 타임라인 끝에 추가 (⌘ / Ctrl + O)"
              >
                <Upload size={15} />
                가져오기
              </button>
              <button
                className="secondary"
                ref={dropdown}
                aria-label="가져오기 옵션"
                aria-expanded={menu}
                title="가져오기 옵션"
                onClick={() => setMenu(!menu)}
              >
                <ChevronDown size={14} />
              </button>
              {menu && (
                <div className="import-options">
                  <button onClick={() => choose(true)}>
                    <FolderInput size={16} />
                    미디어에만 가져오기<kbd aria-hidden="true">⌘ / Ctrl I</kbd>
                  </button>
                  <button onClick={() => choose(false)}>
                    <Film size={16} />
                    타임라인에도 추가<kbd aria-hidden="true">⌘ / Ctrl O</kbd>
                  </button>
                  <button
                    onClick={() => {
                      setMenu(false)
                      arrange()
                    }}
                  >
                    <Clapperboard size={16} />
                    마커에 자동 배치
                  </button>
                </div>
              )}
            </div>
            {tab === '미디어' && (
              <Icon label="조정 레이어 추가 (Shift+L)" icon={Layers2} onClick={adjustment} />
            )}
            <div className="search">
              <Search size={15} />
              <input
                placeholder="검색"
                aria-label="미디어 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button onClick={() => setQuery('')} aria-label="검색 지우기">
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
          {tab === '미디어' && (
            <SequenceBin
              key={project.id + '|' + search}
              options={sequences}
              insert={insertSequence}
              inspect={viewSequence}
            />
          )}
          <div className="subhead">
            <FolderOpen size={15} />
            <b>{tab === '오디오' ? '오디오 파일' : '프로젝트 미디어'}</b>
            <small>{assets.length}</small>
            {tab === '미디어' && (
              <button
                className="right open-proxies"
                onClick={manageProxies}
                aria-label="프록시 관리"
                title="프록시 관리"
              >
                <Gauge size={14} />
                프록시
              </button>
            )}
            <Icon
              className={tab === '미디어' ? '' : 'right'}
              icon={list ? Grid2X2 : List}
              size={16}
              label={list ? '그리드 보기' : '목록 보기'}
              onClick={() => setList(!list)}
            />
          </div>
          <div className={'assets ' + (list ? 'list' : '')}>
            {assets.map((a) => (
              <div
                className="asset"
                draggable
                key={a.id}
                onDragStart={(e) => {
                  e.dataTransfer.setData('framecut-asset', a.id)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
              >
                <button
                  className="thumb"
                  onClick={() => inspect(a)}
                  aria-label={a.name + ' 미리보기'}
                  title="클릭하여 미리보기 · 드래그하여 추가"
                >
                  {a.poster ? <img draggable="false" src={a.poster} alt="" /> : <AudioLines size={30} />}
                  {a.sourceColor && (
                    <span className="source-color-mark" title={'원본 보정 · ' + a.sourceColor.name}>
                      원본 색
                    </span>
                  )}
                  <span className="duration">{short(a.frames)}</span>
                </button>
                <button title={a.name} className="asset-name" onClick={() => inspect(a)}>
                  {a.kind === 'image' ? (
                    <Image size={13} />
                  ) : a.kind === 'video' ? (
                    <Film size={13} />
                  ) : (
                    <Music2 size={13} />
                  )}
                  <span>{a.name}</span>
                </button>
                <Icon icon={Plus} label={a.name + ' 타임라인에 추가'} size={15} onClick={() => insert(a)} />
              </div>
            ))}
            {!assets.length && !(query && sequences.length) && (
              <div className="empty-library">
                {query ? '검색 결과가 없습니다.' : '파일을 여기에 놓거나 가져오세요.'}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  )
})
