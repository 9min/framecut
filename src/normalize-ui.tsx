import { soundSource } from './camera-mic.ts'
import { useEffect, useState } from 'react'
import { AudioLines, Check } from 'lucide-react'
import { Modal, NumberBox } from './ui.tsx'
import { peakClips, peakPlan, summary, type Peak } from './normalize.ts'
import { analyze } from './analyze.ts'
import { validate, tc } from './model.ts'
import type { Session } from './store.ts'

export function PeakPanel({ s, close }: { s: Session; close: () => void }) {
  const [input] = useState(() => {
    const { project, revision } = s.state
    const clips = peakClips(project, s.picked)
    return { project, revision, clips, skipped: s.picked.length - clips.length }
  })
  const { project, revision, clips, skipped } = input
  const [peaks, set] = useState<Peak[]>(),
    [err, fail] = useState(''),
    [percent, progress] = useState(0)
  const [target, change] = useState(-1),
    [together, group] = useState(false)
  const stale = s.state.revision !== revision
  useEffect(() => {
    if (stale || !clips.length) return
    const job = new AbortController()
    async function scan() {
      const { peaks } = await analyze(
        project,
        clips.map((c) => c.id),
        s.files,
        { type: 'normalize' },
        job.signal,
        (f) => progress(Math.round(100 * f)),
      )
      job.signal.throwIfAborted()
      if (!peaks) throw Error('오디오를 분석할 수 없습니다.')
      set(peaks)
    }
    scan().catch((e) => {
      if (!job.signal.aborted) fail(e.message)
    })
    return () => job.abort()
  }, [clips, project, s, stale])
  const rows = peakPlan(peaks || [], target, together)
  const changed = rows.filter((r) => r.next !== r.gain)
  function apply() {
    if (s.state.revision !== revision || !changed.length) return
    const gains = new Map(changed.map((r) => [r.id, r.next]))
    try {
      s.commit(
        validate({
          ...project,
          clips: project.clips.map((c) => (gains.has(c.id) ? { ...c, gain: gains.get(c.id)! } : c)),
        }),
      )
      close()
    } catch (e) {
      fail(e instanceof Error ? e.message : '게인을 적용하지 못했습니다.')
    }
  }
  const error = stale
    ? '분석 중 프로젝트가 변경되었습니다. 다시 열어 주세요.'
    : !clips.length
      ? '잠기지 않은 트랙에서 소리가 켜진 클립을 선택하세요.'
      : err
  return (
    <Modal title="피크 정규화" close={close}>
      <div className="peak-panel">
        <p>
          페이드와 속도를 반영한 좌우 채널의 최대 샘플을 측정합니다. 트랙 믹서와 마스터는 측정에서 제외합니다.
        </p>
        <div className="property">
          <span>목표 피크</span>
          <NumberBox min={-24} max={0} label="목표 피크" value={target} change={change} unit="dBFS" />
          {[-1, -3, -6].map((n) => (
            <button key={n} className="secondary" aria-pressed={n === target} onClick={() => change(n)}>
              {n}
            </button>
          ))}
        </div>
        {clips.length > 1 && (
          <div className="method">
            <button
              aria-pressed={!together}
              className={!together ? 'current' : ''}
              onClick={() => group(false)}
            >
              클립별로 맞추기
            </button>
            <button aria-pressed={together} className={together ? 'current' : ''} onClick={() => group(true)}>
              상대 음량 유지
            </button>
          </div>
        )}
        {error ? (
          <p className="warning">{error}</p>
        ) : !peaks ? (
          <div className="peak-progress" role="status">
            클립 {clips.length}개 분석 중 · {percent}%<progress value={percent} max={100} />
          </div>
        ) : (
          <div className="peak-preview">
            {rows.map((r, i) => {
              const c = clips[i]
              return (
                <div key={c.id}>
                  <span>
                    <AudioLines size={14} />
                    <b>{soundSource(project, c)?.name}</b>
                    <small>
                      {c.lane} · {tc(c.start)}
                    </small>
                  </span>
                  <span className={r.clipped ? 'warning' : ''}>
                    {summary(r)}
                    <small>
                      {r.gain} → {r.next} dB
                    </small>
                  </span>
                </div>
              )
            })}
          </div>
        )}
        <small>
          {skipped > 0 ? skipped + '개 제외 · ' : ''}게인 범위 −60 ~ +12 dB · 여러 소리가 겹치는 구간은 마스터
          피크도 확인하세요.
        </small>
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button className="primary" disabled={!!error || !changed.length} onClick={apply}>
            <Check size={15} />
            {peaks && !changed.length ? '변경 없음' : '게인 적용'}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
