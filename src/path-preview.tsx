import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, CornerLeftUp, Layers, PanelsTopLeft } from 'lucide-react'
import { InspectionScreen } from './inspect-output.tsx'
import { parentPositions, rootProject, childProject } from './sequences.ts'
import { clamp, duration, tc, type Project } from './model.ts'
import { Modal, Icon, fill } from './ui.tsx'
import type { Sources } from './media.ts'
import './path-preview.css'

type Props = {
  uses: (frame: number) => void
  p: Project
  head: number
  sources: Sources
  close: () => void
  go: (depth: number, head: number, selection: string) => void
}
export function SequencePath({ p, head, sources, close, go, uses }: Props) {
  const path = p.focus!.path
  const name = p.sequences!.find((s) => s.id === path.at(-1)!.seq)!.name
  const [compare, toggle] = useState(false)
  const [level, choose] = useState(0)
  const length = useMemo(() => duration(p), [p])
  const last = Math.max(0, length - 1)
  const [cursor, seek] = useState(() => clamp(head, 0, last))
  const position = compare ? cursor : head
  const parents = useMemo(() => parentPositions(p, position), [p, position])
  const outer = parents[level]
  const edge = parents.slice(level).some((x) => x.edge)
  const preview = useMemo(() => {
    if (!compare) return
    const root = rootProject(p)
    if (!level) return root
    return childProject(
      root,
      root.sequences!.find((s) => s.id === path[level - 1].seq)!,
    )
  }, [compare, p, path, level])
  const previewLength = useMemo(() => (preview ? duration(preview) : 0), [preview])
  return (
    <Modal title="시퀀스 경로" close={close}>
      <div className="seq-compare">
        <button className="seq-compare-open" aria-expanded={compare} onClick={() => toggle(!compare)}>
          <PanelsTopLeft size={16} />
          {compare ? '화면 접기' : '상위 화면 비교'}
        </button>
        {preview && (
          <>
            <div className="seq-screens">
              <section>
                <strong title={name}>{name}</strong>
                {length ? (
                  <InspectionScreen
                    label="현재 시퀀스 화면"
                    p={p}
                    sources={sources}
                    size={360}
                    a={0}
                    b={length}
                    fps={30}
                    index={cursor}
                  />
                ) : (
                  <p>빈 시퀀스</p>
                )}
                <time>{tc(cursor)}</time>
              </section>
              <section>
                <select
                  aria-label="비교할 상위 시퀀스"
                  value={level}
                  onChange={(e) => choose(+e.target.value)}
                >
                  {parents.map((x) => (
                    <option value={x.depth} key={x.depth}>
                      {x.depth ? x.depth + '단계' : '메인'} · {x.name}
                    </option>
                  ))}
                </select>
                <InspectionScreen
                  label="상위 시퀀스 화면"
                  p={preview}
                  sources={sources}
                  size={360}
                  a={0}
                  b={previewLength}
                  fps={30}
                  index={outer.head}
                />
                <time>
                  {tc(outer.head)}
                  {edge && <span>트림 경계</span>}
                </time>
              </section>
            </div>
            <div className="seq-skim">
              <Icon
                label="비교 이전 장"
                icon={ChevronLeft}
                onClick={() => seek(cursor - 1)}
                disabled={!cursor}
              />
              <input
                aria-label="시퀀스 비교 위치"
                type="range"
                min={0}
                max={last}
                disabled={!last}
                value={cursor}
                onChange={(e) => seek(+e.target.value)}
                style={fill((100 * cursor) / Math.max(1, last))}
              />
              <Icon
                label="비교 다음 장"
                icon={ChevronRight}
                onClick={() => seek(cursor + 1)}
                disabled={cursor === last}
              />
              <button className="secondary" onClick={() => seek(clamp(head, 0, last))}>
                원래 위치
              </button>
            </div>
            <small>
              {edge
                ? '잘라낸 부분입니다. 상위 화면은 가까운 경계에서 멈춥니다.'
                : '원본으로 두 화면을 합성합니다. 닫으면 이동하지 않습니다.'}
            </small>
          </>
        )}
      </div>
      <div className="path-tree">
        <p>돌아갈 시퀀스를 선택하세요. 오른쪽은 각 편집본에서 재생을 시작할 위치입니다.</p>
        {parents.map(({ depth, name, head, edge, selection }) => (
          <button
            key={depth}
            data-depth={depth}
            aria-label={depth === 0 ? '메인 시퀀스로' : depth + '단계 시퀀스로'}
            onClick={() => go(depth, head, selection)}
          >
            <span>{depth === 0 ? '메인' : depth + '단계'}</span>
            <strong title={name}>{name}</strong>
            <time>
              {edge && <small>{edge === 'start' ? '첫 장' : '끝 장'}</small>}
              {tc(head)}
            </time>
            <CornerLeftUp size={14} />
          </button>
        ))}
        <div className="path-current" aria-current="location">
          <span>{path.length}단계</span>
          <strong title={name}>{name}</strong>
          <time>{tc(position)}</time>
          <Layers size={14} />
        </div>
        {!compare && parents.some((x) => x.edge) && (
          <small>잘라낸 구간에 있을 때는 가장 가까운 끝점으로 맞춥니다.</small>
        )}
      </div>

      <button className="secondary wide" style={{ marginTop: 12 }} onClick={() => uses(position)}>
        현재 시퀀스 사용 위치
      </button>
    </Modal>
  )
}
