import { useMemo, useState } from 'react'
import { AudioLines, Check, Volume2, VolumeX } from 'lucide-react'
import { type Clip, type Project, tc } from './model.ts'
import { cameraAudio, followPlan, type FollowCameraEdit, type CameraAudioEdit } from './camera-audio.ts'
import { cameraCrossfade, type CameraCrossfade } from './camera-crossfade.ts'
import { fadeNames, shapeLevel } from './fades.ts'
import { crossfadeCurves, type CrossfadeCurve } from './crossfade.ts'
import { Modal } from './ui.tsx'
import './camera-audio.css'

type Props = {
  p: Project
  item: Clip
  apply: (op: CameraAudioEdit | FollowCameraEdit | CameraCrossfade) => boolean
  close: () => void
}
export function CameraAudio({ p, item, apply, close }: Props) {
  const {
    options,
    first,
    end,
    run,
    issue: followIssue,
    fallback,
    silent,
  } = useMemo(() => followPlan(p, item), [p, item])
  const [picked, select] = useState(() => options.filter((x) => x.span).map((x) => x.number))
  const [blend, expand] = useState(false)
  const [listen, hear] = useState(0)
  const fixed = item.pinnedMic ? (options.find((x) => x.asset.id === item.pinnedMic)?.number ?? 1) : 1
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
        <div className="mic-follow">
          <div>
            <b>
              {item.followAudio
                ? '화면에 따라 마이크 전환'
                : item.muted
                  ? '내장 마이크 꺼짐'
                  : fixed + '번 마이크 고정'}
            </b>
            <button
              className="secondary"
              disabled={
                !!(
                  p.locks[item.lane] ||
                  p.muted[item.lane] ||
                  item.disabled ||
                  (!item.followAudio && followIssue)
                )
              }
              onClick={() => {
                if (apply({ type: 'followCameraAudio', id: item.id, on: !item.followAudio })) close()
              }}
            >
              {item.followAudio ? '1번 마이크 고정' : '화면에 따라 전환'}
            </button>
          </div>
          <div className="mic-pin" role="group" aria-label="마이크 고정">
            <span>전체 구간 고정</span>
            {options.map(({ number, complete, span, asset }) => {
              const active = !item.followAudio && number === fixed
              const reason = complete ? asset.name : span ? '녹음이 구간보다 짧습니다.' : '녹음이 없습니다.'
              return (
                <button
                  key={asset.id}
                  title={number + '번 · ' + reason}
                  aria-label={number + '번 녹음 고정'}
                  aria-pressed={active}
                  disabled={active || !!followIssue || (number !== 1 && !complete)}
                  onClick={() => {
                    if (apply({ type: 'followCameraAudio', id: item.id, on: false, camera: number })) close()
                  }}
                >
                  {number}
                </button>
              )
            })}
          </div>
          {!followIssue && options.some((x) => x.number > 1 && !x.complete) && (
            <small>구간보다 짧거나 소리가 없는 보조 카메라는 고정할 수 없습니다.</small>
          )}
          <small>{followIssue || '화면에 맞춰 마이크를 바꾸면 녹음이 부족한 컷은 1번을 사용합니다.'}</small>
          {!followIssue && !!(fallback || silent) && (
            <small>
              화면에 따라 전환 시 · 1번 대체 {fallback}컷 · 무음 {silent}컷
            </small>
          )}
        </div>
        <div className="mic-output-mode" role="group" aria-label="별도 트랙 구성">
          <button aria-pressed={!blend} onClick={() => expand(false)}>
            원본별 트랙
          </button>
          <button aria-pressed={blend} onClick={() => expand(true)}>
            마이크 교차 페이드
          </button>
        </div>
        {blend ? (
          <MicOverlap p={p} item={item} apply={apply} close={close} />
        ) : (
          <>
            <p>별도 트랙에 녹음 가져오기 · 전환점에서 자르지 않습니다.</p>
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
                          yes
                            ? picked.filter((x) => x !== number)
                            : [...picked, number].sort((a, b) => a - b),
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
                가져온 클립은 먼저 음소거됩니다. 전체 구간에 소리가 있는 카메라만 주 음원으로 선택할 수
                있습니다.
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
          </>
        )}
      </div>
    </Modal>
  )
}

function MicOverlap({ p, item, apply, close }: Props) {
  const [frames, set] = useState(6)
  const [curve, select] = useState<CrossfadeCurve>('power')
  const edit: CameraCrossfade = { type: 'cameraCrossfade', id: item.id, frames, curve }
  let plan,
    error = ''
  try {
    plan = cameraCrossfade(p, edit)
  } catch (e) {
    error = (e as Error).message
  }
  return (
    <div className="mic-crossfade">
      <p>
        화면에 맞춰 녹음을 두 트랙에 번갈아 놓고 내장 소리를 끕니다. 이후 카메라를 바꿔도 분리한 소리는 그대로
        유지됩니다.
      </p>
      <svg
        viewBox="0 0 420 64"
        role="img"
        aria-label={fadeNames[curve] + ' 곡선으로 앞 녹음에서 뒤 녹음으로 전환'}
      >
        <path d="M210 3v58" stroke="#666e77" strokeDasharray="3 3" />
        {['#b29ffb', '#63e3cb'].map((stroke, i) => (
          <g key={stroke}>
            <polyline
              stroke={stroke}
              strokeWidth="2"
              fill="none"
              points={Array.from({ length: 81 }, (_, j) => {
                const t = j / 80
                return 16 + t * 388 + ',' + (55 - 46 * shapeLevel(i ? t : 1 - t, curve))
              }).join(' ')}
            />
            <text x={i ? 404 : 16} textAnchor={i ? 'end' : 'start'} y={35} fill={stroke} fontSize="12">
              {i ? '뒤 녹음' : '앞 녹음'}
            </text>
          </g>
        ))}
      </svg>
      <div className="mic-fade-shape">
        <select
          aria-label="마이크 교차 페이드 곡선"
          value={curve}
          onChange={(e) => select(e.target.value as CrossfadeCurve)}
        >
          {crossfadeCurves.map((c) => (
            <option key={c} value={c}>
              {fadeNames[c]}
            </option>
          ))}
        </select>
        <input
          type="range"
          min="1"
          max="30"
          aria-label="마이크 교차 페이드 길이"
          value={frames}
          onChange={(e) => set(+e.target.value)}
        />
        <span>
          {frames}프레임 · {Math.round((frames * 1000) / 30)}ms
        </span>
      </div>
      {plan ? (
        <small>
          {plan.left} + {plan.right} · 전환 {plan.lengths.length}곳
          {!!plan.shortened && ' · ' + plan.shortened + '곳 단축 (최단 ' + plan.shortest + '프레임)'}
          {!!plan.fallback && ' · 1번으로 대체 ' + plan.fallback + '컷'}
        </small>
      ) : (
        <small role="alert">{error}</small>
      )}
      <footer>
        <button className="secondary" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          disabled={!plan}
          onClick={() => {
            if (apply(edit)) close()
          }}
        >
          <Check size={16} />두 트랙으로 분리하고 교차 페이드
        </button>
      </footer>
    </div>
  )
}
