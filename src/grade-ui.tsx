import { InspectorSection } from './inspector-section.tsx'
import { useRef, useState } from 'react'
import { ChevronDown, Palette, Upload, RotateCcw } from 'lucide-react'
import { parseCube, type Grade, type GradeEdit } from './grade.ts'
import type { Project, Clip } from './model.ts'
import { NumberBox, Icon } from './ui.tsx'
export function GradeUI({ p, c, dispatch }: { p: Project; c: Clip; dispatch: (a: GradeEdit) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [error, report] = useState('')
  const g = c.grade || {},
    crop = g.crop || { left: 0, top: 0, right: 0, bottom: 0 },
    k = g.chroma
  const active = [
    g.look,
    g.chroma,
    g.pixelSize,
    g.feather,
    g.invertMask,
    g.matte && g.matte !== 'none',
    g.crop && Object.values(g.crop).some(Boolean),
  ].filter(Boolean)
  const patch = (patch: Extract<GradeEdit, { type: 'grade' }>['patch']) =>
    dispatch({ type: 'grade', id: c.id, patch })
  async function add(f: File) {
    report('')
    try {
      if (f.size > 16 * 1024 * 1024) throw Error('16MB 이하의 LUT를 선택하세요.')
      const look = parseCube(f.name, await f.text())
      dispatch({ type: 'importLook', id: c.id, look })
    } catch (e) {
      report(e instanceof Error ? e.message : 'LUT를 읽을 수 없습니다.')
    }
  }
  return (
    <InspectorSection
      className="edit-tool grades"
      heading={
        <>
          <Palette size={16} />
          {c.adjustment ? '색상 LUT · 마스크' : '색상 LUT · 키 · 마스크'}
          <span>{active.length ? active.length + '개' : '없음'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => (
        <>
          <div>
            <input
              type="file"
              hidden
              accept=".cube"
              aria-label="LUT 파일"
              ref={file}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void add(f)
              }}
            />
            <div className="property">
              <select
                aria-label="색상 LUT"
                value={g.look || ''}
                onChange={(e) => patch({ look: e.target.value || null })}
              >
                <option value="">LUT 없음</option>
                {p.looks?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <button className="secondary" onClick={() => file.current?.click()}>
                <Upload size={12} />
                .cube
              </button>
            </div>
            {error && (
              <p className="warning" role="alert">
                {error}
              </p>
            )}
            {g.look && (
              <div className="property">
                <span>강도</span>
                <NumberBox
                  label="LUT 강도"
                  min={0}
                  max={100}
                  value={g.amount ?? 100}
                  change={(amount) => patch({ amount })}
                  unit="%"
                />
              </div>
            )}
            <small>SDR · 3D LUT 2~65 · RGB 0~1</small>
            {!c.adjustment && (
              <>
                <div className="property">
                  <label>
                    <input
                      type="checkbox"
                      aria-label="크로마 키"
                      checked={!!k}
                      onChange={() =>
                        patch({ chroma: k ? null : { color: '#00ff00', tolerance: 25, softness: 10 } })
                      }
                    />
                    크로마 키
                  </label>
                  {k && (
                    <input
                      key={k.color}
                      aria-label="제거 색상"
                      type="color"
                      defaultValue={k.color}
                      onChange={(e) => patch({ chroma: { ...k, color: e.target.value } })}
                    />
                  )}
                </div>
                {k && (
                  <div className="property">
                    <NumberBox
                      prefix="범위"
                      label="키 범위"
                      min={0}
                      max={100}
                      value={k.tolerance}
                      change={(tolerance) => patch({ chroma: { ...k, tolerance } })}
                    />
                    <NumberBox
                      prefix="경계"
                      label="키 경계"
                      min={0}
                      max={100}
                      value={k.softness}
                      change={(softness) => patch({ chroma: { ...k, softness } })}
                    />
                  </div>
                )}
              </>
            )}
            <div className="property">
              <span>모자이크</span>
              <select
                aria-label="모자이크"
                value={!g.pixelSize ? 0 : [18, 36, 72].includes(g.pixelSize) ? g.pixelSize : 'custom'}
                onChange={(e) =>
                  patch({ pixelSize: e.target.value === 'custom' ? 48 : +e.target.value || null })
                }
              >
                <option value={0}>없음</option>
                <option value={18}>작게 · 18</option>
                <option value={36}>보통 · 36</option>
                <option value={72}>크게 · 72</option>
                <option value="custom">직접 지정</option>
              </select>
            </div>
            {g.pixelSize && (
              <div className="mosaic-controls">
                <NumberBox
                  label="모자이크 블록 크기"
                  prefix="블록 크기"
                  unit="px"
                  min={4}
                  max={216}
                  value={g.pixelSize}
                  change={(v) => patch({ pixelSize: Math.round(v) })}
                />
                <small>짧은 변 1080px 기준 · 출력 전 가릴 영역의 모든 프레임을 확인하세요.</small>
                {c.adjustment ? (
                  <button
                    className="secondary"
                    onClick={() =>
                      patch({
                        matte: 'ellipse',
                        invertMask: null,
                        crop: { left: 36, right: 36, top: 25, bottom: 25 },
                      })
                    }
                  >
                    가운데 타원으로 제한
                  </button>
                ) : (
                  <small>
                    일부만 가리려면 위에 조정 레이어를 추가한 뒤 그 레이어에 모자이크를 적용하세요.
                  </small>
                )}
              </div>
            )}
            <div className="property">
              <span>마스크</span>
              <select
                aria-label="마스크 모양"
                value={g.matte ?? 'none'}
                onChange={(e) => patch({ matte: e.target.value as Grade['matte'] })}
              >
                <option value="none">{Object.values(crop).some(Boolean) ? '사각형' : '없음'}</option>
                <option value="ellipse">타원</option>
                <option value="round">둥근 사각형</option>
              </select>
            </div>
            <div className="mask-edge">
              <label>
                <input
                  type="checkbox"
                  aria-label="마스크 반전"
                  checked={!!g.invertMask}
                  onChange={(e) =>
                    patch({
                      invertMask: e.target.checked || null,
                    })
                  }
                />
                마스크 반전
              </label>
              <NumberBox
                prefix="페더"
                label="마스크 페더"
                min={0}
                max={108}
                unit="px"
                value={g.feather ?? 0}
                change={(v) => patch({ feather: Math.round(v) || null })}
              />
              {(g.invertMask || !!g.feather) && (
                <small>
                  {g.invertMask
                    ? c.adjustment
                      ? '영역 바깥을 보정합니다.'
                      : '영역 안쪽이 투명해집니다.'
                    : '영역 안쪽을 유지합니다.'}{' '}
                  {g.feather ? '페더는 1080px 기준입니다.' : ''}
                </small>
              )}
            </div>
            <div className="property">
              <span>자르기</span>
              <Icon icon={RotateCcw} label="자르기 초기화" onClick={() => patch({ crop: null })} />
            </div>
            <div className="grade-crop">
              {(['left', 'right', 'top', 'bottom'] as const).map((v, i) => {
                const label = ['왼쪽', '오른쪽', '위', '아래'][i]
                return (
                  <NumberBox
                    key={v}
                    prefix={label}
                    label={label + ' 자르기'}
                    min={0}
                    max={99}
                    unit="%"
                    value={crop[v]}
                    change={(n) => patch({ crop: { ...crop, [v]: n } })}
                  />
                )
              })}
            </div>
            <button
              className="secondary wide"
              onClick={() =>
                patch({
                  look: null,
                  amount: null,
                  chroma: null,
                  crop: null,
                  matte: null,
                  pixelSize: null,
                  feather: null,
                  invertMask: null,
                })
              }
            >
              {g.pixelSize
                ? '모자이크 및 색상 효과 초기화'
                : c.adjustment
                  ? 'LUT · 마스크 · 자르기 초기화'
                  : 'LUT · 키 · 마스크 · 자르기 초기화'}
            </button>
          </div>
        </>
      )}
    </InspectorSection>
  )
}
