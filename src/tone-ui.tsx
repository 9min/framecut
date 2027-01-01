import { Pipette, RotateCcw } from 'lucide-react'
import { toneKeys, hasTone, neutralTone, type Tone, type ToneKey } from './tone.ts'
import { NumberBox, fill } from './ui.tsx'

const labels = {
  temperature: '색온도',
  tint: '색조',
  exposure: '노출',
  shadows: '어두운 영역',
  highlights: '밝은 영역',
}
export function ToneFields({
  c,
  patch,
  balance,
}: {
  balance: () => void
  c: Tone
  patch: (part: Tone, temp?: boolean) => void
}) {
  const field = (key: ToneKey) => {
    const val = c[key] ?? 0,
      ev = key === 'exposure',
      limit = ev ? 4 : 100,
      step = ev ? 0.1 : 1
    const name = labels[key],
      unit = ev ? 'EV' : ''
    const apply = (v: number, temp = false) => {
      if (c[key] === undefined && v === 0) return
      patch({ [key]: v }, temp)
    }
    return (
      <div className={'property ' + key} key={key}>
        <span onDoubleClick={() => apply(0)}>{name}</span>
        <input
          type="range"
          min={-limit}
          max={limit}
          step={step}
          aria-label={name}
          value={val}
          aria-valuetext={val + (unit ? ' ' + unit : '')}
          style={fill(50 + (val * 50) / limit)}
          onChange={(e) => apply(+e.target.value, true)}
          onPointerUp={(e) => apply(+e.currentTarget.value)}
          onKeyUp={(e) => apply(+e.currentTarget.value)}
          onBlur={(e) => apply(+e.currentTarget.value)}
          onDoubleClick={() => apply(0)}
        />
        <NumberBox
          label={name + ' 값'}
          value={val}
          min={-limit}
          max={limit}
          unit={unit}
          step={step}
          change={apply}
        />
      </div>
    )
  }
  return (
    <div>
      <button className="secondary wide" onClick={balance}>
        <Pipette size={14} />
        화이트 밸런스
      </button>
      {toneKeys.map(field)}
      <div className="tone-reset">
        <small>LUT 적용 전 · SDR</small>
        <button
          className="secondary"
          disabled={!hasTone(c)}
          onClick={() => patch(neutralTone)}
          aria-label="색온도와 노출 초기화"
        >
          <RotateCcw size={13} /> 초기화
        </button>
      </div>
    </div>
  )
}
