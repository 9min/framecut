import { isAudio as isAudioTrack } from './tracks.ts'
import { speedPartner } from './audio-edits.ts'
import { useMemo, useState, useLayoutEffect } from 'react'
import { Frame } from 'lucide-react'
import { at, tc, type Project, type Clip } from './model.ts'
import { durationBounds } from './stretch-edge.ts'
import { speedForFrames, type SpeedEdit, type HoldEdit } from './retime.ts'
import { NumberBox } from './ui.tsx'
export function SpeedFields({
  p,
  sound,
  c,
  head,
  dispatch,
}: {
  p: Project
  sound: boolean
  c: Clip
  head?: number
  dispatch: (a: SpeedEdit | HoldEdit) => void
}) {
  const partner = useMemo(() => speedPartner(p, c), [p, c.id])
  const [linked, link] = useState(true)
  const [from, setFrom] = useState(c.clock?.from ?? 100),
    [to, setTo] = useState(c.clock?.to ?? 100)
  const [ramp, setRamp] = useState(from !== to),
    [reverse, setReverse] = useState(!!c.clock?.reverse)
  const [pitch, setPitch] = useState(!!c.clock?.preservePitch)
  const [ripple, setRipple] = useState(true),
    [hold, setHold] = useState(2)
  useLayoutEffect(() => {
    const first = c.clock?.from ?? 100,
      last = c.clock?.to ?? first
    setFrom(first)
    setTo(last)
    setRamp(first !== last)
    setReverse(!!c.clock?.reverse)
    setPitch(!!c.clock?.preservePitch)
  }, [c.clock])
  const { width, minLength, maxLength } = durationBounds(c)
  const unchanged = c.clock?.from === from && c.clock.to === (ramp ? to : from) && c.clock.reverse === reverse
  const nextLength = unchanged ? c.len : Math.max(1, Math.round((width * 200) / (from + (ramp ? to : from))))
  return (
    <>
      <div>
        {!c.visual ? (
          <>
            <div className="speed-list">
              {[25, 50, 100, 150, 200, 400].map((value) => (
                <button
                  key={value}
                  aria-pressed={value === from && !ramp}
                  onClick={() => {
                    setFrom(value)
                    setRamp(false)
                  }}
                >
                  {value / 100}×
                </button>
              ))}
            </div>
            <div className="property">
              <NumberBox
                label="시작 속도"
                prefix={ramp ? '시작' : '속도'}
                value={Number(from.toFixed(4))}
                step={0.01}
                min={25}
                max={400}
                unit="%"
                change={setFrom}
              />
              {ramp && (
                <NumberBox
                  label="종료 속도"
                  prefix="끝"
                  value={Number(to.toFixed(4))}
                  step={0.01}
                  min={25}
                  max={400}
                  unit="%"
                  change={setTo}
                />
              )}
              {ramp && <time>{tc(nextLength)}</time>}
            </div>
            {!ramp && (
              <div className="property">
                {maxLength >= minLength && (
                  <NumberBox
                    label="속도 변경 후 프레임 수"
                    prefix="길이"
                    value={nextLength}
                    min={minLength}
                    max={maxLength}
                    unit="f"
                    step={1}
                    change={(n) => setFrom(speedForFrames(c, Math.round(n)))}
                  />
                )}
                <time>{tc(nextLength)}</time>
              </div>
            )}
            <div className="rate-switch">
              <label>
                <input
                  type="checkbox"
                  checked={ramp}
                  onChange={() => {
                    if (!ramp) setTo(from)
                    setRamp(!ramp)
                  }}
                />
                속도 램프
              </label>
              <label>
                <input type="checkbox" checked={reverse} onChange={() => setReverse(!reverse)} />
                역재생
              </label>
            </div>
            {sound && (
              <label>
                <input type="checkbox" checked={pitch} onChange={(e) => setPitch(e.target.checked)} />
                음높이 유지
              </label>
            )}
            {partner && (
              <label>
                <input type="checkbox" checked={linked} onChange={(e) => link(e.target.checked)} />
                연결된 {partner.lane}도 함께 변경{p.locks[partner.lane] ? ' · 잠김' : ''}
              </label>
            )}
            <label>
              <input type="checkbox" checked={ripple} onChange={() => setRipple(!ripple)} />
              {partner && linked ? '두 트랙의 다음 클립 함께 이동' : '같은 트랙의 다음 클립 함께 이동'}
            </label>
            {partner && !linked && (
              <small>{c.lane}만 변경합니다. 연결된 소리와 영상이 어긋날 수 있습니다.</small>
            )}
            <button
              className="secondary wide"
              disabled={!!partner && linked && !!p.locks[partner.lane]}
              onClick={() =>
                dispatch({
                  type: 'speed',
                  id: c.id,
                  from,
                  to: ramp ? to : from,
                  reverse,
                  ripple,
                  preservePitch: pitch,
                  linked: partner ? linked : undefined,
                })
              }
            >
              속도 적용
            </button>
            {c.clock?.snapFrames && (
              <small>두 지점 싱크 보정 중입니다. 속도와 방향을 바꾸면 새 배속으로 대체합니다.</small>
            )}
            {sound && (
              <small>
                {pitch
                  ? '대사에 권장합니다. 큰 속도 차이에서는 울림이 생길 수 있습니다.'
                  : '속도에 따라 음높이도 바뀝니다.'}
              </small>
            )}
          </>
        ) : (
          <small>속도는 A/B 교체 전 원본에서 설정하세요.</small>
        )}
        {head !== undefined && !partner && !isAudioTrack(c.lane) && (
          <>
            <div className="property">
              <NumberBox label="정지 시간" value={hold} min={1 / 30} max={60} unit="초" change={setHold} />
              <button
                className="secondary"
                disabled={!at(c, head)}
                onClick={() =>
                  dispatch({ type: 'hold', id: c.id, frame: head, frames: Math.round(hold * 30) })
                }
              >
                <Frame size={13} />
                정지 화면 삽입
              </button>
            </div>
            <small>
              {at(c, head)
                ? '현재 프레임을 복제해 이 트랙을 늘립니다.'
                : '정지할 위치에 재생 헤드를 놓으세요.'}
            </small>
          </>
        )}
      </div>
    </>
  )
}
