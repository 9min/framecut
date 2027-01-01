import { InspectorSection } from './inspector-section.tsx'
import { isAudio as isAudioTrack } from './tracks.ts'
import { useState, useLayoutEffect } from 'react'
import { Gauge, Frame, ChevronDown } from 'lucide-react'
import { at, tc, type Clip } from './model.ts'
import { sourceTime, rateLabel, type SpeedEdit, type HoldEdit } from './retime.ts'
import { NumberBox } from './ui.tsx'
export function SpeedUI({
  sound,
  c,
  head,
  dispatch,
}: {
  sound: boolean
  c: Clip
  head: number
  dispatch: (a: SpeedEdit | HoldEdit) => void
}) {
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
  const width = Math.abs(sourceTime(c, c.offset + c.len) - sourceTime(c, c.offset))
  const unchanged = c.clock?.from === from && c.clock.to === (ramp ? to : from) && c.clock.reverse === reverse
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
      {() => (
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
                    value={from}
                    min={25}
                    max={400}
                    unit="%"
                    change={(n) => setFrom(Math.round(n))}
                  />
                  {ramp && (
                    <NumberBox
                      label="종료 속도"
                      prefix="끝"
                      value={to}
                      min={25}
                      max={400}
                      unit="%"
                      change={(n) => setTo(Math.round(n))}
                    />
                  )}
                  <time>
                    {tc(
                      unchanged
                        ? c.len
                        : Math.max(1, Math.round((width * 200) / (from + (ramp ? to : from)))),
                    )}
                  </time>
                </div>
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
                <label>
                  <input type="checkbox" checked={ripple} onChange={() => setRipple(!ripple)} />
                  같은 트랙의 다음 클립 함께 이동
                </label>
                <button
                  className="secondary wide"
                  onClick={() =>
                    dispatch({
                      type: 'speed',
                      id: c.id,
                      from,
                      to: ramp ? to : from,
                      reverse,
                      ripple,
                      preservePitch: pitch,
                    })
                  }
                >
                  속도 적용
                </button>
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
            {!isAudioTrack(c.lane) && (
              <>
                <div className="property">
                  <NumberBox
                    label="정지 시간"
                    value={hold}
                    min={1 / 30}
                    max={60}
                    unit="초"
                    change={setHold}
                  />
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
      )}
    </InspectorSection>
  )
}
