import { useMemo, useState } from 'react'
import { AudioLines, Check, Volume2, VolumeX } from 'lucide-react'
import { type Clip, type Project, tc } from './model.ts'
import { cameraAudio, microphoneOptions, type CameraAudioEdit } from './camera-audio.ts'
import { Modal } from './ui.tsx'
import './camera-audio.css'

type Props = { p: Project; item: Clip; apply: (op: CameraAudioEdit) => boolean; close: () => void }
export function CameraAudio({ p, item, apply, close }: Props) {
  const { options, first, end, run } = useMemo(() => microphoneOptions(p, item), [p, item])
  const [picked, select] = useState(() => options.filter((x) => x.span).map((x) => x.number))
  const [listen, hear] = useState(0)
  const op: CameraAudioEdit = { type: 'cameraAudio', id: item.id, cameras: picked, listen }
  let issue = '',
    plan
  try {
    plan = cameraAudio(p, op)
  } catch (err) {
    issue = options.some((m) => m.span)
      ? (err as Error).message
      : '가져올 녹음이 없습니다. 카메라의 소리와 겹치는 구간을 확인하세요.'
  }
  const target = plan?.rows
  const width = end - first.start
  return (
    <Modal title="멀티캠 오디오" close={close}>
      <div className="mic-panel">
        <div className="mic-head">
          <AudioLines size={16} /> {run.length}컷{' '}
          <time>
            {tc(first.start)} – {tc(end)}
          </time>
        </div>
        <p>카메라마다 한 트랙으로 가져옵니다. 전환점에서 소리를 자르지 않습니다.</p>
        <div className="mic-list">
          {options.map(({ number, span, asset, complete }) => {
            const yes = picked.includes(number)
            const current = target?.find((x) => x.number === number)?.sound
            const gap = width - (span?.len ?? 0)
            return (
              <label className="mic-row" key={asset.id} data-on={yes} data-play={number === listen}>
                <input
                  type="checkbox"
                  aria-label={number + '번 카메라 오디오 가져오기'}
                  checked={yes}
                  disabled={!span}
                  onChange={() => {
                    select(
                      yes ? picked.filter((x) => x !== number) : [...picked, number].sort((a, b) => a - b),
                    )
                    if (yes && number === listen) hear(0)
                  }}
                />
                <b>{number}</b>
                <div>
                  <div className="mic-file" title={asset.name}>
                    {asset.name}
                  </div>
                  <div className="mic-band">
                    {span && (
                      <i
                        style={{
                          left: (100 * (span.start - first.start)) / width + '%',
                          width: (100 * span.len) / width + '%',
                        }}
                      />
                    )}
                  </div>
                  <small>
                    {span
                      ? (complete ? '전체 구간' : gap + '프레임 부족') +
                        ' · ' +
                        (span.clock
                          ? '싱크 보정 ' + Number(span.clock.from.toFixed(4)) + '%'
                          : '원본 ' + tc(span.offset))
                      : asset.hasSound
                        ? '겹치는 구간 또는 싱크 확인'
                        : '녹음 없음'}
                  </small>
                </div>
                {current && (
                  <strong>
                    {current.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    {current.lane}
                  </strong>
                )}
              </label>
            )
          })}
        </div>
        <label className="mic-listen">
          주 음원
          <select aria-label="주 음원" value={listen} onChange={(e) => hear(Number(e.target.value))}>
            <option value={0}>기존 소리 유지</option>
            {options
              .filter((m) => m.complete && picked.includes(m.number))
              .map((m) => (
                <option key={m.number} value={m.number}>
                  {m.number}번 카메라
                </option>
              ))}
          </select>
        </label>
        {listen ? (
          <p>
            {listen}번 원음을 0dB로 사용하고 위 {run.length}컷의 내장 소리를 끕니다. 다른 오디오 트랙은
            유지됩니다.
          </p>
        ) : (
          <p>
            가져온 클립은 먼저 음소거됩니다. 전체 구간에 소리가 있는 카메라만 주 음원으로 선택할 수 있습니다.
          </p>
        )}
        <small>
          지금의 싱크로 독립 클립을 만듭니다. 이후에 카메라 위치나 싱크를 바꾸면 소리도 확인하세요.
        </small>
        {issue && (
          <div role="alert" className="warning">
            {issue}
          </div>
        )}
        <footer>
          <button className="secondary" onClick={close}>
            취소
          </button>
          <button
            className="primary"
            disabled={!plan}
            onClick={() => {
              if (apply(op)) close()
            }}
          >
            <Check size={16} />
            {picked.length}개 트랙에 가져오기
          </button>
        </footer>
      </div>
    </Modal>
  )
}
