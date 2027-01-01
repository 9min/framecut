import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChartSpline,
  AudioLines,
  Clapperboard,
  Copy,
  ScanEye,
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
import {
  captionTarget,
  textRows,
  nextText,
  type TrackEdit,
  type CaptionTrackEdit,
  type TextLane,
} from './tracks.ts'
import { CueList } from './cue-list.tsx'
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
type LibraryProps = {
  scope: ScopeMode | 'off'
  showScopes: (m: ScopeMode | 'off') => void
  reading: { current: ScopeReading | null }
  source: HTMLCanvasElement | null
  captionAction: (a: TrackEdit | CaptionTrackEdit) => void
  insertSequence: (id: string) => void
  adjustment: () => void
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
      insertSequence: (id) => ref.current.insertSequence(id),
      captionAction: (a) => ref.current.captionAction(a),
      adjustment: () => ref.current.adjustment(),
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
  adjustment,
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
  const target = captionTarget(project),
    labels = project.tracks ? textRows(project.tracks) : ['T1' as const]
  const text = tab === '텍스트'
  const free = text ? nextText(project) : undefined
  const subtitles = useMemo(
    () => (text ? project.clips.filter((c) => c.lane === target).sort((a, b) => a.start - b.start) : []),
    [text, project.clips, target],
  )
  const search = query.trim().toLowerCase()
  const filtered = useMemo(
    () => (search ? subtitles.filter((c) => c.text.toLowerCase().includes(search)) : subtitles),
    [subtitles, search],
  )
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
        <div className="type-options">
          <div className="caption-tracks">
            <select
              aria-label="편집·저장할 자막 트랙"
              value={target}
              onChange={(e) => {
                setQuery('')
                captionAction({
                  type: 'captionTrack',
                  lane: e.currentTarget.value as TextLane,
                  action: 'target',
                })
              }}
            >
              {labels.map((l) => (
                <option key={l} value={l}>
                  {l} · {project.tracks?.names[l] || '자막'}
                  {project.muted[l] ? ' (숨김)' : ''}
                  {project.locks[l] ? ' (잠김)' : ''}
                </option>
              ))}
            </select>
            <Icon
              label="빈 자막 트랙 추가"
              icon={Plus}
              size={16}
              disabled={!free}
              onClick={() => {
                if (free) {
                  setQuery('')
                  captionAction({ type: 'track', action: 'add', lane: free })
                }
              }}
            />
            <Icon
              label="자막 트랙 복제 후 사본만 표시"
              icon={Copy}
              size={15}
              disabled={!free || !subtitles.length}
              onClick={() => {
                setQuery('')
                captionAction({ type: 'captionTrack', action: 'duplicate', lane: target })
              }}
            />
            <Icon
              label={target + ' 자막만 표시'}
              icon={ScanEye}
              size={16}
              active={labels.length > 1 && labels.every((l) => !!project.muted[l] === (l !== target))}
              disabled={labels.length === 1 && !project.muted[target]}
              onClick={() => captionAction({ type: 'captionTrack', action: 'solo', lane: target })}
            />
          </div>
          {labels.length > 1 && (
            <small className="caption-scope">
              편집·저장 {target}　화면 {labels.filter((l) => !project.muted[l]).join(' · ') || '모두 숨김'}
            </small>
          )}
          <button className="secondary add-cue" disabled={!!project.locks[target]} onClick={() => addText()}>
            <Plus />
            자막 추가
          </button>
          <button className="speech-open" onClick={speech}>
            <AudioLines size={16} />
            음성으로 편집 · 자동 자막
          </button>
          <label className="caption-import">
            {reading ? '자막 확인 중' : 'SRT · VTT 가져오기'}
            <input
              disabled={reading}
              type="file"
              aria-label="자막 파일"
              accept=".srt,.vtt"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  setQuery('')
                  setReading(true)
                  void importText(f).finally(() => setReading(false))
                }
                e.target.value = ''
              }}
            />
          </label>
          {!reading && subtitles.length > 0 && (
            <>
              <div className="caption-out">
                <button className="secondary" onClick={() => exportText('srt')}>
                  SRT 저장
                </button>
                <button className="secondary" onClick={() => exportText('vtt')}>
                  VTT 저장
                </button>
              </div>
              <button className="secondary add-cue" onClick={reviewCaptions}>
                <ScanEye size={15} />
                자막 가독성 검사
              </button>
              <div className="search cue-search">
                <Search size={14} />
                <input
                  aria-label="자막 검색"
                  placeholder="자막 검색"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Enter' && filtered.length) {
                      e.preventDefault()
                      jump(filtered[0])
                    }
                    if (e.key === 'Escape') setQuery('')
                  }}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <small>
                  {filtered.length} / {subtitles.length}
                </small>
              </div>
              <CueList items={filtered} key={target + ':' + search} jump={jump} />
            </>
          )}
          <button onClick={() => addText('나의 여행')}>
            <b>나의 여행</b>제목
          </button>
          <button onClick={() => addText('다시 만난 우리')}>
            <span>다시 만난 우리</span>대사
          </button>
          <button onClick={() => addText('Chapter 01')}>
            <i>Chapter 01</i>챕터
          </button>
        </div>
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
          {tab === '미디어' && <SequenceBin p={project} insert={insertSequence} query={query} />}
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
            {!assets.length && (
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
