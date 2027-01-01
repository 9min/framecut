import { crossfadeInfo, crossfadeCurves, type CrossfadeCurve } from './crossfade.ts'
import { fadeNames, shapeLevel } from './fades.ts'
import { type Clip } from './model.ts'
import { useMemo, useState } from 'react'
import {
  Palette,
  Copy,
  AudioLines,
  CopyPlus,
  ClipboardPaste,
  Link2,
  Unlink2,
  Layers,
  Power,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { tc, type Project, type Action } from './model.ts'
import { recordingPair } from './recording.ts'
import { AudioPairPanel } from './pair-ui.tsx'
import { SpeedUI } from './inspector-tools.tsx'
import { speedPartner } from './audio-edits.ts'
import { isVideo } from './tracks.ts'
import { members } from './selection.ts'
import { Icon } from './ui.tsx'

function CrossfadePanel({ p, clips, act }: { p: Project; clips: Clip[]; act: (op: Action) => unknown }) {
  const pair = crossfadeInfo(p, clips)
  const [replace, setReplace] = useState(false)
  if (!pair) return null
  const { left, right, frames, current, conflict, silent } = pair
  function apply(curve: CrossfadeCurve | 'none') {
    act({ type: 'audioCrossfade', ids: clips.map((c) => c.id), curve, ...(conflict ? { replace } : {}) })
    setReplace(false)
  }
  return (
    <section className="crossfade-panel">
      <div>
        <b>오디오 교차 페이드</b>
        <time>
          {left.lane} → {right.lane} · {frames}f
        </time>
      </div>
      {conflict && (
        <label>
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          기존 아웃과 인 페이드 덮어쓰기
        </label>
      )}
      <div role="group" aria-label="교차 페이드 곡선">
        {crossfadeCurves.map((curve) => (
          <button
            key={curve}
            aria-pressed={current === curve}
            disabled={current === curve || (conflict && !replace)}
            type="button"
            onClick={() => apply(curve)}
          >
            <svg width="40" height="22" viewBox="0 0 40 22" aria-hidden="true">
              {[0, 1].map((k) => (
                <polyline
                  key={k}
                  stroke={k ? '#78acff' : 'var(--mint)'}
                  fill="none"
                  strokeLinecap="round"
                  points={Array.from({ length: 33 }, (_, i) =>
                    [2 + (i * 36) / 32, 20 - 18 * shapeLevel((k ? i : 32 - i) / 32, curve)].join(','),
                  ).join(' ')}
                />
              ))}
            </svg>
            {fadeNames[curve]}
          </button>
        ))}
      </div>
      {current && (
        <button className="cross-remove" onClick={() => apply('none')}>
          교차 페이드 제거
        </button>
      )}
      {silent && <small>소리가 꺼진 클립이나 트랙이 있습니다.</small>}
    </section>
  )
}

export const colors = {
  mint: '민트',
  blue: '파랑',
  orange: '주황',
  purple: '보라',
  pink: '분홍',
  none: '기본',
}
export function SelectionPanel({
  normalize,
  syncRecording,
  nest,
  p,
  ids,
  act,
  seek,
  copy,
  presets,
  pasteAttributes,
  duplicate,
}: {
  p: Project
  syncRecording: () => void
  normalize: () => void
  nest: () => void
  ids: string[]
  act: (a: Action) => unknown
  seek: (f: number) => void
  presets: () => void
  pasteAttributes: () => void
  copy: () => void
  duplicate: () => void
}) {
  const clips = useMemo(() => members(p, ids).sort((x, y) => x.start - y.start), [p, ids])
  const locked = clips.some((c) => p.locks[c.lane])
  const grouped = clips[0].group && clips.every((c) => c.group === clips[0].group)
  const primary = grouped && clips.length === 2 ? clips.find((c) => c.id === ids[0]) : undefined
  const paired = useMemo(() => primary && speedPartner(p, primary), [p, primary])
  const enable = clips.some((c) => c.disabled)
  return (
    <aside className="inspector panel">
      <div className="inspector-head">
        <Layers size={16} />
        <b>{grouped ? '클립 그룹' : '다중 선택'}</b>
        <span>{clips.length}개 클립</span>
        <div className="attr-tools">
          <Icon icon={ClipboardPaste} size={15} label="속성 붙여넣기" onClick={pasteAttributes} />
        </div>
      </div>
      <div className="scroll">
        {clips.some((c) => isVideo(c.lane)) && (
          <section>
            <button className="secondary wide" onClick={presets}>
              <Palette size={15} />
              색상 프리셋
            </button>
          </section>
        )}
        <fieldset disabled={locked}>
          {locked && <p className="warning">잠긴 트랙이 포함되어 있습니다.</p>}
          {clips.length === 2 && <CrossfadePanel key={JSON.stringify(ids)} p={p} clips={clips} act={act} />}
          {recordingPair(p, clips) && (
            <section>
              <button className="secondary wide" onClick={syncRecording}>
                <AudioLines size={15} />
                외부 녹음 정렬
              </button>
            </section>
          )}
          {clips.length === 2 && <AudioPairPanel first={clips[0]} other={clips[1]} p={p} act={act} />}
        </fieldset>
        {primary && paired && (
          <fieldset disabled={!!p.locks[primary.lane]}>
            <SpeedUI p={p} c={primary} sound key={primary.id} dispatch={act} />
          </fieldset>
        )}
        <fieldset disabled={locked}>
          <section className="batch-actions">
            <button className="secondary" onClick={nest}>
              <Layers size={14} />
              시퀀스 중첩
            </button>
            <button className="secondary" onClick={() => act({ type: grouped ? 'ungroup' : 'group', ids })}>
              {grouped ? <Unlink2 size={14} /> : <Link2 size={14} />} {grouped ? '묶음 해제' : '하나로 묶기'}
            </button>
            <button className="secondary" onClick={() => act({ type: 'enabled', ids, on: enable })}>
              <Power size={14} />
              {enable ? '모두 켜기' : '모두 끄기'}
            </button>
            <button className="secondary" onClick={copy}>
              <Copy size={14} />
              복사
            </button>
            <button className="secondary" onClick={duplicate}>
              <CopyPlus size={14} />
              복제
            </button>
          </section>
          <section>
            <button className="secondary peak-button" onClick={normalize}>
              <AudioLines size={14} />
              피크 정규화
            </button>
          </section>
          <section>
            <div className="property">
              <span>위치 조정</span>
              <Icon
                icon={ChevronLeft}
                label="선택 1프레임 앞으로"
                onClick={() => act({ type: 'move', ids, delta: -1 })}
              />
              <time>1f</time>
              <Icon
                icon={ChevronRight}
                label="선택 1프레임 뒤로"
                onClick={() => act({ type: 'move', ids, delta: 1 })}
              />
            </div>
            <div className="label-strip">
              <span>라벨</span>
              {(Object.keys(colors) as (keyof typeof colors)[]).map((color) => (
                <button
                  key={color}
                  title={colors[color]}
                  data-label={color}
                  aria-label={colors[color] + ' 라벨'}
                  onClick={() => act({ type: 'tag', ids, color })}
                />
              ))}
            </div>
          </section>
        </fieldset>
        <section className="batch-items">
          {clips.slice(0, 100).map((c) => (
            <button key={c.id} onClick={() => seek(c.start)}>
              <strong>{c.lane}</strong>
              <span>{p.assets.find((a) => a.id === (c.visual?.id || c.asset))?.name || c.text}</span>
              <time>{tc(c.start)}</time>
            </button>
          ))}
          {clips.length > 100 && <small>외 {clips.length - 100}개</small>}
        </section>
        <button
          className="secondary remove-all"
          disabled={locked}
          onClick={() => act({ type: 'discard', ids })}
        >
          <Trash2 size={14} />
          선택 삭제
        </button>
      </div>
    </aside>
  )
}
