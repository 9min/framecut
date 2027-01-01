import { useEffect, useState, type ComponentType } from 'react'
import { Modal } from './ui.tsx'

type Props = { close: () => void }
// A late chunk must never replace the workspace, even after a network
// interruption or when the user switches to another panel during loading.
function onDemand<P extends Props>(load: () => Promise<ComponentType<P>>, side = false) {
  let ready: ComponentType<P> | undefined
  return function OnDemand(props: P) {
    const [version, retry] = useState(0)
    const [state, setState] = useState<'pending' | 'slow' | 'failed' | 'ready'>(ready ? 'ready' : 'pending')
    useEffect(() => {
      if (ready) {
        setState('ready')
        return
      }
      let active = true
      const wait = window.setTimeout(() => setState('slow'), 300)
      load()
        .then(
          (component) => {
            ready = component
            if (active) setState('ready')
          },
          () => {
            if (active) setState('failed')
          },
        )
        .finally(() => clearTimeout(wait))
      return () => {
        active = false
        clearTimeout(wait)
      }
    }, [version])
    const Panel = ready
    if (Panel) return <Panel {...props} />
    if (state === 'failed')
      return (
        <Modal title="도구를 열 수 없습니다" close={props.close}>
          <p>편집 내용은 유지됩니다. 서버 연결을 확인하고 다시 시도하세요.</p>
          <button
            className="primary wide"
            onClick={() => {
              setState('pending')
              retry((v) => v + 1)
            }}
          >
            다시 시도
          </button>
        </Modal>
      )
    if (state === 'slow')
      return (
        <Modal title="도구를 여는 중" close={props.close}>
          <p>편집기에 필요한 파일을 불러오고 있습니다.</p>
        </Modal>
      )
    return side ? <aside className="assistant panel" aria-busy="true" /> : null
  }
}
export const NestDialog = onDemand(() => import('./sequence-dialogs.tsx').then((m) => m.NestDialog))
export const IndependentDialog = onDemand(() =>
  import('./sequence-dialogs.tsx').then((m) => m.IndependentDialog),
)
export const ExpandDialog = onDemand(() => import('./sequence-dialogs.tsx').then((m) => m.ExpandDialog))
export const MixerPanel = onDemand(() => import('./mixer-ui.tsx').then((m) => m.MixerPanel))
export const AssetModal = onDemand(() => import('./source.tsx').then((m) => m.AssetModal))
export const RelinkDialog = onDemand(() => import('./relink-ui.tsx').then((m) => m.RelinkDialog))
export const ProjectMenu = onDemand(() => import('./project-menu.tsx').then((m) => m.ProjectMenu))
export const CaptionReview = onDemand(() => import('./caption-review-ui.tsx').then((m) => m.CaptionReview))
export const QueuePanel = onDemand(() => import('./queue-panel.tsx').then((m) => m.QueuePanel))
export const ExportDialog = onDemand(() => import('./export-ui.tsx').then((m) => m.ExportDialog))
export const ProxyManager = onDemand(() => import('./proxy-manager.tsx').then((m) => m.ProxyManager))
export const DuckPanel = onDemand(() => import('./duck-ui.tsx').then((m) => m.DuckPanel))
export const PeakPanel = onDemand(() => import('./normalize-ui.tsx').then((m) => m.PeakPanel))
export const TrackPanel = onDemand(() => import('./tracks-ui.tsx').then((m) => m.TrackPanel))
export const ZonePanel = onDemand(() => import('./zone-ui.tsx').then((m) => m.ZonePanel))
export const AttributeDialog = onDemand(() => import('./attributes-ui.tsx').then((m) => m.AttributeDialog))
export const Exchange = onDemand(() => import('./exchange.tsx').then((m) => m.Exchange))
export const Speech = onDemand(() => import('./speech.tsx').then((m) => m.Speech))
export const Versions = onDemand(() => import('./versions.tsx').then((m) => m.Versions))
export const CameraAudio = onDemand(() => import('./camera-audio-ui.tsx').then((m) => m.CameraAudio))
export const MaskTracker = onDemand(() => import('./mask-tracker.tsx').then((m) => m.MaskTracker))
export const Multicam = onDemand(() => import('./multicam-ui.tsx').then((m) => m.Multicam))
export const RecordingDialog = onDemand(() => import('./recording-ui.tsx').then((m) => m.RecordingDialog))
export const DeliveryReview = onDemand(() => import('./delivery-review.tsx').then((m) => m.DeliveryReview))
export const Takes = onDemand(() => import('./takes.tsx').then((m) => m.Takes))
export const FrameNotes = onDemand(() => import('./notes-panel.tsx').then((m) => m.FrameNotes), true)
export const Assistant = onDemand(() => import('./assistant.tsx').then((m) => m.Assistant), true)
