import { useMemo, useState } from 'react'
import { ArrowDown, Replace } from 'lucide-react'
import { type Asset, type Project, type Clip, tc } from './model.ts'
import { rateLabel } from './retime.ts'
import { replacement, type ReplaceSource } from './replace-source.ts'
import './replace-panel.css'
export type Swap = { p: Project; target: Clip; head: number; apply: (op: ReplaceSource) => void }
export function ReplacePanel({
  swap,
  asset,
  start,
  pos,
  playing,
  cancel,
}: {
  swap: Swap
  asset: Asset
  start: number
  pos: number
  playing: boolean
  cancel: () => void
}) {
  const { p, target: c, head, apply } = swap
  const [aligned, align] = useState(false)
  const still = asset.kind === 'image'
  const offset = aligned ? pos : start
  const result = useMemo(() => {
    const op: ReplaceSource = {
      type: 'replaceSource',
      id: c.id,
      asset: asset.id,
      offset,
      frame: aligned ? head : undefined,
    }
    try {
      return { op, spec: replacement(p, op) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [aligned, p, c, asset, offset, head])
  const current = result.spec?.previous.name ?? p.assets.find((a) => a.id === c.asset)?.name
  const tracks = result.spec?.clips.map((t) => t.lane).join(' + ') ?? c.lane
  return (
    <div className="replace-panel">
      <h3>
        <Replace size={16} /> 선택 컷 교체
      </h3>
      <div className="swap-file">
        <span>{tracks}</span>
        <b title={current}>{current}</b>
        <time>{tc(c.start)}</time>
      </div>
      <ArrowDown size={15} />
      <div className="swap-file next">
        <span>새 원본</span>
        <b title={asset.name}>{asset.name}</b>
      </div>
      {!still && (
        <>
          <div className="swap-mode">
            <button aria-pressed={!aligned} onClick={() => align(false)}>
              원본 IN 기준
            </button>
            <button aria-pressed={aligned} onClick={() => align(true)}>
              현재 프레임 맞춤
            </button>
          </div>
          <small>
            {aligned
              ? '원본 ' + tc(pos) + '을 타임라인 ' + tc(head) + '에 맞춥니다.'
              : '원본 IN부터 필요한 분량을 씁니다. OUT은 유지하되 교체에 사용하지 않습니다.'}
          </small>
        </>
      )}
      <div aria-live="polite" className="source-fit">
        <div className="fit-span">
          <span>타임라인</span>
          <time>
            {tc(c.start)} – {tc(c.start + c.len)}
          </time>
          <b>{c.len}f</b>
        </div>
        {result.error ? (
          <p role="alert">{result.error}</p>
        ) : (
          result.spec && (
            <>
              {!still && (
                <div className="fit-span result">
                  <span>사용 원본</span>
                  <time>
                    {tc(result.spec.start)} – {tc(result.spec.end)}
                  </time>
                  <b>{c.clock ? rateLabel(c.clock) : '100%'}</b>
                </div>
              )}
              <p>
                {result.spec.clips.length === 2
                  ? '연결된 영상과 소리를 함께 바꿉니다.'
                  : asset.hasSound
                    ? '기존 음량과 음소거 설정을 새 원본에 적용합니다.'
                    : still
                      ? '사진을 바꿉니다.'
                      : '새 영상에는 소리가 없습니다.'}
              </p>
            </>
          )
        )}
      </div>
      <small>컷 길이와 속도, 키프레임, 보정과 전환을 유지합니다. 같은 원본의 다른 컷은 그대로 둡니다.</small>
      <div className="swap-controls">
        <button className="secondary" onClick={cancel}>
          돌아가기
        </button>
        <button
          className="primary"
          disabled={!result.op || playing}
          onClick={() => result.op && apply(result.op)}
        >
          원본 교체 적용
        </button>
      </div>
      {playing && <small>원본을 일시 정지한 뒤 적용하세요.</small>}
    </div>
  )
}
