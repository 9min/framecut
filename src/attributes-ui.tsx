import { useState } from 'react'
import { ClipboardPaste } from 'lucide-react'
import { type Clip, type Project, tc } from './model.ts'
import { attributes, eligible, fieldName, type Field, type PasteAttributes } from './attributes.ts'
import { Modal } from './ui.tsx'

export function AttributeDialog({
  p,
  source,
  targets,
  act,
  close,
}: {
  p: Project
  source: Clip
  targets: Clip[]
  act: (edit: PasteAttributes) => boolean
  close: () => void
}) {
  const rows = attributes.flatMap((field) => {
    if (!eligible(p, source, field)) return []
    const matches = targets.filter((c) => eligible(p, c, field))
    if (!matches.length) return []
    return [{ field, matches, locked: matches.some((c) => p.locks[c.lane]) }]
  })
  const [checked, setChecked] = useState<Field[]>(() => rows.filter((r) => !r.locked).map((r) => r.field))
  const receivers = new Set(rows.filter((r) => checked.includes(r.field)).flatMap((r) => r.matches))
  const name = source.text || p.assets.find((a) => a.id === (source.visual?.id || source.asset))?.name
  return (
    <Modal title="속성 붙여넣기" close={close}>
      <div className="attr-paste">
        <small>
          복사한 클립 · {source.lane}　{tc(source.start)}
        </small>
        <strong>{name}</strong>
        {rows.map(({ field, matches, locked }) => (
          <label key={field}>
            <input
              type="checkbox"
              aria-label={fieldName[field]}
              checked={checked.includes(field)}
              disabled={locked}
              onChange={(e) =>
                setChecked(e.target.checked ? [...checked, field] : checked.filter((v) => v !== field))
              }
            />
            {fieldName[field]} <span>{locked ? '트랙 잠김' : matches.length + '개'}</span>
          </label>
        ))}
        <p>
          {rows.length
            ? '선택한 속성을 지원하는 클립에만 덮어씁니다. 키프레임 위치와 페이드 길이는 클립 길이에 비례해 맞춥니다.'
            : '공통으로 적용할 수 있는 속성이 없습니다.'}
        </p>
        <button
          className="primary"
          disabled={!receivers.size}
          onClick={() => {
            if (
              act({
                type: 'pasteAttributes',
                sourceId: source.id,
                snapshot: source,
                ids: targets.map((c) => c.id),
                fields: checked,
              })
            )
              close()
          }}
        >
          <ClipboardPaste size={15} />
          {receivers.size}개 클립에 적용
        </button>
      </div>
    </Modal>
  )
}
