import { useMemo, useState } from 'react'
import { AudioLines, Check } from 'lucide-react'
import { tc, type Project, type Clip } from './model.ts'
import { flattenPlan, type FlattenCamera } from './flatten-camera.ts'
import './flatten.css'

export function FlattenFields({
  p,
  item,
  apply,
}: {
  p: Project
  item: Clip
  apply: (op: FlattenCamera) => void
}) {
  const [single, setSingle] = useState(false)
  const value = useMemo(() => {
    const op: FlattenCamera = { type: 'flattenCamera', id: item.id, scope: single ? 'shot' : 'run' }
    try {
      const { run, first, end, sound, calibrated } = flattenPlan(p, op)
      const shown = new Map<string, number>()
      for (const c of run) {
        const id = c.visual?.id ?? c.asset
        shown.set(id, (shown.get(id) ?? 0) + 1)
      }
      const sources = item.rig!.flatMap((a, i) => {
        const count = shown.get(a.id)
        return count ? [{ camera: i + 1, count, name: p.assets.find((x) => x.id === a.id)!.name }] : []
      })
      return {
        data: { op, first, end, sources, count: run.length, lane: sound?.lane, synced: calibrated.size },
      }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [p, item, single])
  const { data } = value
  return (
    <div className="flatten-preview">
      <div role="group" aria-label="변환 범위" className="flatten-range">
        <button aria-pressed={!single} onClick={() => setSingle(false)}>
          연속 구간
        </button>
        <button aria-pressed={single} onClick={() => setSingle(true)}>
          선택 컷만
        </button>
      </div>
      {data ? (
        <div aria-live="polite">
          <div className="flatten-stat">
            <time>
              {tc(data.first.start)} – {tc(data.end)}
            </time>
            <b>{data.count}컷</b>
          </div>
          {data.sources.map((s) => (
            <div key={s.camera} className="flatten-file">
              <strong>{s.camera}</strong>
              <span title={s.name}>{s.name}</span>
              <b>{s.count}컷</b>
            </div>
          ))}
          <div className="flatten-mic">
            <AudioLines size={14} />
            {data.lane
              ? item.pinnedMic
                ? '고정 마이크 → ' + data.lane + ' 한 클립'
                : item.followAudio
                  ? '컷별 마이크 → ' + data.lane
                  : '기준 음향 → ' + data.lane + ' 한 클립'
              : '기존 오디오 트랙 유지'}
          </div>
          {!!data.synced && <small>보조 카메라 {data.synced}대의 두 지점 싱크를 배속에 유지합니다.</small>}
          <small>
            보이는 촬영본으로 교체합니다. 카메라 전환 정보는 사라집니다. 실행 취소로 복원할 수 있습니다.
          </small>
          <button className="secondary wide" onClick={() => apply(data.op)}>
            <Check size={15} />
            {data.count}개 일반 컷으로 변환
          </button>
        </div>
      ) : (
        <small role="alert">{value.error}</small>
      )}
    </div>
  )
}
