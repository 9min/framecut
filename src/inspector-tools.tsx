import { useMemo } from 'react'
import { sequenceRemainder } from './fit-sequence.ts'
import type { ComponentProps, ComponentType } from 'react'
import './tone.css'
import { activeEQ } from './equalizer.ts'
import { hasTone } from './tone.ts'
import { UnfoldHorizontal, SlidersHorizontal, ChevronDown, Frame, Gauge, Palette, Blend } from 'lucide-react'
import { rateLabel } from './retime.ts'
import { tc } from './model.ts'
import { transitionNames } from './transitions.ts'
import { InspectorSection } from './inspector-section.tsx'
import { deferred } from './deferred.tsx'

// All five sections share one request. Only a section the creator opens
// mounts its controls, retaining pending values when folded again.
function fields<P extends object>(load: () => Promise<ComponentType<P>>) {
  return deferred(load, (status, retry) => {
    if (status === 'failed')
      return (
        <div className="property" role="alert">
          <span>속성을 열 수 없습니다</span>
          <button type="button" className="secondary" onClick={retry}>
            다시 시도
          </button>
        </div>
      )
    return status === 'slow' ? <p role="status">속성을 불러오고 있습니다.</p> : null
  })
}

export const TitleControls = fields(() => import('./titles-ui.tsx').then((m) => m.Titles))
export const AudioPairUI = fields(() => import('./pair-ui.tsx').then((m) => m.AudioPairPanel))
const FitFields = fields(() => import('./fit-sequence-ui.tsx').then((m) => m.FitSequenceFields))
export function SequenceFitUI(props: ComponentProps<typeof FitFields>) {
  const { p, item } = props
  const diff = useMemo(() => sequenceRemainder(p, item) - item.len, [p, item])
  if (!diff) return null
  return (
    <InspectorSection
      className="edit-tool fit-sequence"
      heading={
        <>
          <UnfoldHorizontal size={15} />
          내용 끝에 맞추기
          <span>
            {diff > 0 ? '+' : ''}
            {diff}f
          </span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <FitFields {...props} />}
    </InspectorSection>
  )
}
const FlattenFields = fields(() => import('./flatten-ui.tsx').then((m) => m.FlattenFields))
export function FlattenUI(props: ComponentProps<typeof FlattenFields>) {
  return (
    <InspectorSection
      className="edit-tool flatten-cameras"
      heading={
        <>
          <UnfoldHorizontal size={15} />
          일반 컷으로 변환<span>멀티캠</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <FlattenFields {...props} />}
    </InspectorSection>
  )
}

const ToneFields = fields(() => import('./inspector-fields.ts').then((m) => m.ToneFields))
export function ToneUI(props: ComponentProps<typeof ToneFields>) {
  return (
    <InspectorSection
      className="edit-tool tone"
      heading={
        <>
          <SlidersHorizontal size={16} />
          색온도 · 노출<span>{hasTone(props.c) ? '적용 중' : '기본'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <ToneFields {...props} />}
    </InspectorSection>
  )
}

const GradeFields = fields(() => import('./inspector-fields.ts').then((m) => m.GradeFields))
export function GradeUI(props: ComponentProps<typeof GradeFields>) {
  const { c } = props
  const g = c.grade || {}
  const active = [
    g.look,
    g.chroma,
    g.pixelSize,
    g.feather,
    g.invertMask,
    g.polygon,
    g.gradient,
    g.matte && g.matte !== 'none',
    g.crop && Object.values(g.crop).some(Boolean),
  ].filter(Boolean)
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
      {() => <GradeFields {...props} />}
    </InspectorSection>
  )
}

const SpeedFields = fields(() => import('./inspector-fields.ts').then((m) => m.SpeedFields))
export function SpeedUI(props: ComponentProps<typeof SpeedFields>) {
  const { c } = props
  if (c.clock?.from === 0)
    return (
      <section className="retime">
        <div className="property">
          <Frame size={15} />
          정지 프레임 · {tc(c.len)}
        </div>
      </section>
    )
  return (
    <InspectorSection
      className="edit-tool retime"
      heading={
        <>
          <Gauge size={16} />
          속도 및 길이<span>{c.clock ? rateLabel(c.clock) : '100%'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <SpeedFields {...props} />}
    </InspectorSection>
  )
}

const TransitionFields = fields(() => import('./inspector-fields.ts').then((m) => m.TransitionFields))
export function TransitionUI(props: ComponentProps<typeof TransitionFields>) {
  const { c } = props
  return (
    <InspectorSection
      className="edit-tool transition-ui"
      heading={
        <>
          <Blend size={16} />
          영상 전환<span>{c.exit ? transitionNames[c.exit.kind] + ' ' + c.exit.frames + 'f' : '없음'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <TransitionFields {...props} />}
    </InspectorSection>
  )
}

const EqualizerFields = fields(() => import('./equalizer-ui.tsx').then((m) => m.EqualizerFields))
export function EqualizerUI(props: ComponentProps<typeof EqualizerFields>) {
  const { eq } = props
  return (
    <InspectorSection
      className="edit-tool eq-tool"
      heading={
        <>
          <SlidersHorizontal size={15} />
          이퀄라이저<span>{eq?.bypass ? '원음 비교' : activeEQ(eq) ? '적용 중' : '기본'}</span>
          <ChevronDown size={14} />
        </>
      }
    >
      {() => <EqualizerFields {...props} />}
    </InspectorSection>
  )
}

const VolumeFields = fields(() => import('./inspector-fields.ts').then((m) => m.VolumeFields))
export function VolumeUI(props: ComponentProps<typeof VolumeFields>) {
  const { c } = props
  const count =
    c.volume?.reduce((total, k) => total + Number(k.frame >= c.offset && k.frame < c.offset + c.len), 0) ?? 0
  return (
    <InspectorSection
      className="volume-ui"
      heading={
        <>
          음량 키프레임 <span>{count ? count + '개' : '없음'}</span>
        </>
      }
    >
      {() => <VolumeFields {...props} />}
    </InspectorSection>
  )
}
