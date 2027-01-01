import { useMemo } from 'react'
import { Plus, ScanEye, Copy, AudioLines, Search } from 'lucide-react'
import { captionTarget, textRows, nextText, type TextLane } from './tracks.ts'
import { CueList } from './cue-list.tsx'
import { Icon } from './ui.tsx'
import type { LibraryProps } from './library.tsx'
type Props = Pick<
  LibraryProps,
  'project' | 'captionAction' | 'addText' | 'reviewCaptions' | 'speech' | 'importText' | 'exportText' | 'jump'
> & {
  query: string
  setQuery: (value: string) => void
  reading: boolean
  setReading: (value: boolean) => void
}
export function CaptionBin({
  project,
  captionAction,
  addText,
  reviewCaptions,
  speech,
  importText,
  exportText,
  jump,
  query,
  setQuery,
  reading,
  setReading,
}: Props) {
  const target = captionTarget(project),
    labels = project.tracks ? textRows(project.tracks) : ['T1' as const]
  const free = nextText(project)
  const subtitles = useMemo(
    () => project.clips.filter((c) => c.lane === target).sort((a, b) => a.start - b.start),
    [project.clips, target],
  )
  const search = query.trim().toLowerCase()
  const filtered = useMemo(
    () => (search ? subtitles.filter((c) => c.text.toLowerCase().includes(search)) : subtitles),
    [subtitles, search],
  )
  return (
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
  )
}
