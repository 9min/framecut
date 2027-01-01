import { ArrowUp, ArrowDown, Film, Music2, Trash2, Lock, LockOpen, Plus } from 'lucide-react'
import type { Action, Project } from './model.ts'
import { defaultSync, layout, nextLane, isAudio, type Lane, type Channel } from './tracks.ts'
import { Icon, Modal } from './ui.tsx'

export function TrackPanel({ p, act, close }: { p: Project; act: (a: Action) => void; close: () => void }) {
  const { order, names, sync } = layout(p)
  const rows: Lane[] = ['T1', ...order]
  const changed = rows.filter((l) => sync?.[l]?.insert || sync?.[l]?.ripple === false)
  const counts = new Map<Channel, number>()
  for (const c of p.clips) if (c.lane !== 'T1') counts.set(c.lane, (counts.get(c.lane) ?? 0) + 1)
  return (
    <Modal title="트랙 관리" close={close}>
      <div className="track-panel">
        <p>위에 있는 영상이 앞에 보입니다. 트랙을 옮겨도 번호와 믹서 설정은 유지됩니다.</p>
        <details className="sync-panel">
          <summary>
            트랙 동기화{' '}
            <small>
              {changed.length ? '변경한 트랙 · ' + changed.join(' · ') : '리플 전체 · 삽입 대상만'}
            </small>
          </summary>
          <div className="sync-row sync-head">
            <span>함께 이동할 트랙</span>
            <span>리플 삭제</span>
            <span>삽입</span>
          </div>
          {rows.map((lane) => {
            const locked = !!p.locks[lane]
            const flags = sync?.[lane] ?? defaultSync
            return (
              <div className="sync-row" key={lane} data-locked={locked}>
                <span>
                  <b>{lane}</b>
                  {locked && <Lock size={12} />}
                  {lane === 'T1'
                    ? '자막'
                    : names[lane] || (isAudio(lane) ? '오디오 ' : '영상 ') + lane.slice(1)}
                </span>
                {(['ripple', 'insert'] as const).map((mode) => (
                  <label key={mode}>
                    <input
                      type="checkbox"
                      checked={flags[mode]}
                      disabled={locked}
                      aria-label={lane + (mode === 'ripple' ? ' 리플' : ' 삽입') + ' 동기화'}
                      onChange={(e) => act({ type: 'sync', lane, mode, on: e.currentTarget.checked })}
                    />
                  </label>
                ))}
              </div>
            )
          })}
          <small>직접 편집하는 트랙은 항상 포함됩니다. 잠긴 트랙은 움직이지 않습니다.</small>
        </details>
        {(['video', 'audio'] as const).map((kind) => {
          const audio = kind === 'audio',
            Glyph = audio ? Music2 : Film,
            title = audio ? '오디오' : '영상'
          const next = nextLane(p, kind)
          const group = order.filter((l) => isAudio(l) === audio)
          return (
            <section key={kind}>
              <div className="track-kind">
                <Glyph size={16} />
                <strong>{title}</strong>
                <small>{group.length} / 8</small>
                <button
                  className="secondary"
                  disabled={!next}
                  onClick={() => next && act({ type: 'track', lane: next, action: 'add' })}
                >
                  <Plus size={14} />
                  {title} 트랙 추가
                </button>
              </div>
              {group.map((lane, index) => {
                const locked = !!p.locks[lane],
                  count = counts.get(lane) || 0
                const blocked = (other?: Channel) => locked || !other || !!p.locks[other]
                return (
                  <div className={'track-entry' + (audio ? ' audio' : '')} key={lane}>
                    <b>{lane}</b>
                    <input
                      key={names[lane] || ''}
                      aria-label={lane + ' 이름'}
                      maxLength={32}
                      placeholder={title + ' ' + lane.slice(1)}
                      defaultValue={names[lane]}
                      disabled={locked}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          e.currentTarget.value = names[lane] || ''
                          e.currentTarget.blur()
                        }
                      }}
                      onBlur={(e) => {
                        const name = e.currentTarget.value.trim()
                        e.currentTarget.value = name
                        if (name !== (names[lane] || '')) act({ type: 'track', action: 'rename', lane, name })
                      }}
                    />
                    <small>{count}개</small>
                    <Icon
                      label={lane + ' 잠금'}
                      size={15}
                      icon={locked ? Lock : LockOpen}
                      active={locked}
                      onClick={() => act({ type: 'lock', lane })}
                    />
                    <Icon
                      label={lane + ' 위로'}
                      size={15}
                      icon={ArrowUp}
                      disabled={blocked(group[index - 1])}
                      onClick={() => act({ type: 'track', action: 'up', lane })}
                    />
                    <Icon
                      label={lane + ' 아래로'}
                      size={15}
                      icon={ArrowDown}
                      disabled={blocked(group[index + 1])}
                      onClick={() => act({ type: 'track', action: 'down', lane })}
                    />
                    <Icon
                      label={lane + ' 삭제'}
                      size={15}
                      icon={Trash2}
                      disabled={locked || !!count || lane === 'A1' || lane === 'V1'}
                      onClick={() => act({ type: 'track', action: 'remove', lane })}
                    />
                  </div>
                )
              })}
            </section>
          )
        })}
        <small>클립이 없는 추가 트랙만 삭제할 수 있습니다. 기본 V1, A1과 최상단 자막 T1은 유지됩니다.</small>
      </div>
    </Modal>
  )
}
