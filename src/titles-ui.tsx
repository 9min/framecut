import { AlignLeft, AlignRight, AlignCenter, Bold } from 'lucide-react'
import { classic, themes, type TitleEdit, type TitleStyle } from './titles.ts'
import type { Clip } from './model.ts'
import { NumberBox, Icon } from './ui.tsx'
export function Titles({
  c,
  dispatch,
  multiple,
}: {
  c: Clip
  multiple: boolean
  dispatch: (a: TitleEdit) => void
}) {
  const s = c.style ?? classic
  function patch(patch: Partial<TitleStyle>, all = false) {
    dispatch({ type: 'captionStyle', id: c.id, patch, all })
  }
  return (
    <div className="title-styles">
      <div className="title-presets">
        {Object.entries(themes).map(([name, x]) => (
          <button
            key={name}
            aria-label={name + ' 자막 스타일'}
            onClick={() => patch(x)}
            style={{
              fontFamily: x.face === 'sans' ? 'inherit' : x.face === 'serif' ? 'serif' : 'monospace',
              fontWeight: x.weight,
              background: x.opacity ? x.box : '#141519',
              color: x.color,
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="title-font">
        <select
          aria-label="자막 글꼴"
          value={s.face}
          onChange={(e) => patch({ face: e.target.value as TitleStyle['face'] })}
        >
          <option value="sans">고딕</option>
          <option value="serif">명조</option>
          <option value="mono">고정폭</option>
        </select>
        <Icon
          icon={Bold}
          label="굵게"
          active={s.weight === 'bold'}
          onClick={() => patch({ weight: s.weight === 'bold' ? 'normal' : 'bold' })}
        />
        {(['left', 'center', 'right'] as const).map((v, i) => (
          <Icon
            key={v}
            icon={[AlignLeft, AlignCenter, AlignRight][i]}
            label={['왼쪽', '가운데', '오른쪽'][i] + ' 정렬'}
            active={s.align === v}
            onClick={() => patch({ align: v })}
          />
        ))}
      </div>
      <div className="property">
        <span>글자색</span>
        <input
          key={s.color}
          type="color"
          aria-label="자막 글자색"
          defaultValue={s.color}
          onChange={(e) => patch({ color: e.target.value })}
        />
        <NumberBox
          prefix="윤곽"
          label="자막 윤곽"
          min={0}
          max={25}
          value={s.outline}
          change={(outline) => patch({ outline })}
          unit="%"
        />
      </div>
      <div className="property">
        <span>배경색</span>
        <input
          key={s.box}
          type="color"
          aria-label="자막 배경색"
          defaultValue={s.box}
          onChange={(e) => patch({ box: e.target.value })}
        />
        <NumberBox
          prefix="농도"
          label="자막 배경 농도"
          min={0}
          max={100}
          value={s.opacity}
          change={(opacity) => patch({ opacity })}
          unit="%"
        />
      </div>
      <button className="secondary wide" onClick={() => patch(s, true)}>
        {multiple ? c.lane + ' 자막에만 스타일과 크기 적용' : '모든 자막에 스타일과 크기 적용'}
      </button>
    </div>
  )
}
