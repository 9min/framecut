import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FolderOpen,
  Palette,
  Plus,
  Trash2,
} from 'lucide-react'
import { blank, clip, at, edit, tc, type Project } from './model.ts'
import { pictureId, sourceScope, canMoveColor } from './source-color.ts'
import { isVideo } from './tracks.ts'
import { members } from './selection.ts'
import { capturePreset, type PresetEdit, type ColorPreset } from './color-presets.ts'
import { compositeFrame } from './analyze.ts'
import { presetFile, readPreset } from './preset-file.ts'
import { download } from './archive.ts'
import type { Sources } from './media.ts'
import { Icon, Modal } from './ui.tsx'
import './preset.css'

const fields = {
  brightness: '밝기',
  contrast: '대비',
  saturation: '채도',
  exposure: '노출',
  temperature: '색온도',
  tint: '색조',
  shadows: '어두운 영역',
  highlights: '밝은 영역',
}
const describe = (v: ColorPreset, k: keyof typeof fields) => {
  const n = Number(v.values[k].toFixed(2))
  if (k === 'brightness' || k === 'contrast' || k === 'saturation') return n + '%'
  return (n > 0 ? '+' : '') + n + (k === 'exposure' ? ' EV' : '')
}
function Preview({ p, files, frame, title }: { p: Project; files: Sources; frame: number; title: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [attempt, retry] = useState(0)
  const [status, set] = useState('loading')
  useLayoutEffect(() => {
    set('loading')
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const shot = await compositeFrame(p, files, frame, ctrl.signal)
        const node = ref.current
        if (!node || ctrl.signal.aborted) return
        node.width = shot.width
        node.height = shot.height
        node.getContext('2d')!.putImageData(shot, 0, 0)
        set('ready')
      } catch {
        if (!ctrl.signal.aborted) set('error')
      }
    }, 100)
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [p, files, frame, attempt])
  return (
    <div className="preset-image" aria-busy={status === 'loading'}>
      <canvas aria-label={title} ref={ref} hidden={status !== 'ready'} />
      {status === 'loading' && <small>미리보기 준비 중</small>}
      {status === 'error' && (
        <button className="secondary" onClick={() => retry((v) => v + 1)}>
          미리보기 다시 시도
        </button>
      )}
      <span>{title}</span>
    </div>
  )
}
type Props = {
  p: Project
  originalId?: string
  ids: string[]
  head: number
  files: Sources
  commit: (p: Project) => void
  close: () => void
}
export function ColorPresetDialog({ p, ids, head, files, commit, close, originalId }: Props) {
  const raw = originalId ? p.assets.find((a) => a.id === originalId) : undefined
  const [position, move] = useState(head)
  const [ungraded, compare] = useState(false)
  const targets = useMemo(
    () =>
      raw
        ? [clip(raw, 0)]
        : members(p, ids)
            .filter((c) => isVideo(c.lane))
            .sort((a, b) => a.start - b.start),
    [p, ids, raw],
  )
  const list = p.colorPresets ?? []
  const [index, focus] = useState(() =>
    Math.max(
      0,
      targets.findIndex((c) => at(c, head)),
    ),
  )
  const [selected, choose] = useState('')
  const [target, setTarget] = useState(originalId ?? '')
  const [clearSource, clear] = useState(false)
  const [moving, moveToSource] = useState(false)
  const [withLut, include] = useState(true)
  const [name, rename] = useState('')
  const [filter, search] = useState('')
  const [issue, report] = useState('')
  const [message, notice] = useState('')
  const [removing, confirm] = useState(false)
  const [reading, busy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const active = list.find((v) => v.name === selected)
  const source = targets[index] ?? targets[0]
  const asset = source && p.assets.find((a) => a.id === pictureId(source))
  const original = asset && asset.id === target ? asset : undefined
  const scope = useMemo(() => original && sourceScope(p, original.id), [p, original])
  const transferable = !!(
    !raw &&
    original &&
    !original.sourceColor &&
    active &&
    !clearSource &&
    canMoveColor(source, active)
  )
  const moveFrom = transferable && moving ? source.id : undefined
  function range(id: string) {
    moveToSource(false)
    setTarget(id)
    confirm(false)
    clear(false)
    notice('')
    report('')
  }
  const frame = raw
    ? position
    : source
      ? at(source, head)
        ? head
        : source.start + Math.floor(source.len / 2)
      : 0
  const duplicate = list.some((v) => v.name === name.trim())
  const trial = useMemo(() => {
    try {
      if (original && (clearSource || active)) {
        return {
          next: edit(p, {
            type: 'sourceColor',
            asset: original.id,
            name: clearSource ? null : active!.name,
            moveFrom,
          }),
        }
      }
      if (!active) return {}
      return { next: edit(p, { type: 'applyColorPreset', ids, name: active.name }) }
    } catch (e) {
      return { reason: (e as Error).message }
    }
  }, [active, ids, p, original, clearSource, moveFrom])
  const preview = useMemo(() => {
    const result = trial.next ?? p
    if (!raw) return result
    const src = result.assets.find((a) => a.id === raw.id)!
    const media = ungraded ? { ...src, sourceColor: undefined } : src
    const view = blank()
    view.ratio = media.width === media.height ? '1:1' : media.height > media.width ? '9:16' : '16:9'
    view.clips = [clip(media, 0)]
    view.assets = [media]
    view.looks = result.looks
    return view
  }, [trial.next, p, raw, ungraded])
  function select(name: string) {
    moveToSource(false)
    compare(false)
    choose(name)
    clear(false)
    confirm(false)
    notice('')
    report('')
  }
  function change(a: Exclude<PresetEdit, { type: 'applyColorPreset' }>, label: string) {
    try {
      const result = edit(p, a)
      commit(result)
      select(a.type === 'deleteColorPreset' ? '' : result.colorPresets!.at(-1)!.name)
      notice(label)
      search('')
      rename('')
    } catch (e) {
      report((e as Error).message)
    }
  }
  async function upload(file: File) {
    busy(true)
    try {
      const action = await readPreset(file)
      if (alive.current) change(action, '프로젝트에 가져왔습니다.')
    } catch (e) {
      if (alive.current) report((e as Error).message)
    } finally {
      if (alive.current) busy(false)
    }
  }
  if (!source)
    return (
      <Modal close={close} title={raw ? '원본 색 보정' : '색상 프리셋'}>
        <p>영상을 선택하세요.</p>
      </Modal>
    )
  const neutral: ColorPreset = {
    name: '원본 보정 없음',
    values: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      exposure: 0,
      temperature: 0,
      tint: 0,
      shadows: 0,
      highlights: 0,
    },
  }
  const current = original ? (original.sourceColor ?? neutral) : capturePreset(source, '', withLut)
  const values = clearSource ? neutral : (active ?? current)
  const displayed = list.filter((v) => v.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const lutName = p.looks?.find((l) => l.id === values.lut?.look)?.name
  return (
    <Modal close={close} title={raw ? '원본 색 보정' : '색상 프리셋'}>
      <div className="preset-work">
        <div className="preset-catalog">
          <div className="preset-line">
            <strong>이 프로젝트</strong>
            <small>{list.length} / 100</small>
            <Icon
              icon={FolderOpen}
              label="프리셋 파일 가져오기"
              disabled={reading}
              onClick={() => input.current?.click()}
            />
            <input
              type="file"
              accept=".json"
              aria-label="색상 프리셋 파일"
              ref={input}
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void upload(file)
              }}
            />
          </div>
          {list.length > 5 && (
            <input
              className="preset-input"
              type="search"
              aria-label="프리셋 찾기"
              placeholder="이름 검색"
              value={filter}
              onChange={(e) => {
                search(e.target.value)
                select('')
              }}
            />
          )}
          <div className="preset-list" role="group" aria-label="저장된 프리셋">
            <button aria-pressed={!active && !clearSource} onClick={() => select('')}>
              <Eye size={14} />
              현재 보정
            </button>
            {original?.sourceColor && (
              <button
                aria-pressed={clearSource}
                onClick={() => {
                  select('')
                  clear(true)
                }}
              >
                <Trash2 size={14} />
                원본 보정 해제
              </button>
            )}
            {!displayed.length && (
              <p>
                {filter
                  ? '일치하는 프리셋이 없습니다.'
                  : raw
                    ? '프리셋 파일을 가져오거나 타임라인에서 색상 프리셋을 먼저 저장하세요.'
                    : '현재 컷의 색상을 저장하면 여기서 다른 컷에 적용할 수 있습니다.'}
              </p>
            )}
            {[...displayed].reverse().map((v) => (
              <button key={v.name} aria-pressed={v === active} onClick={() => select(v.name)}>
                <Palette size={14} />
                <span title={v.name}>{v.name}</span>
                {v.lut && <small>LUT</small>}
              </button>
            ))}
          </div>
          {raw ? (
            <p>이 프로젝트에서만 적용합니다. 미디어 파일은 그대로 유지됩니다.</p>
          ) : (
            <form
              className={original ? 'source-form' : undefined}
              onSubmit={(e) => {
                e.preventDefault()
                if (!reading && name.trim() && !duplicate)
                  change(
                    { type: 'saveColorPreset', id: source.id, name: name.trim(), withLut },
                    '현재 보정을 저장했습니다.',
                  )
              }}
            >
              <strong>현재 컷에서 저장</strong>
              {original && <small>원본 보정은 제외하고 컷에 지정한 값만 저장합니다.</small>}
              <input
                className="preset-input"
                maxLength={60}
                aria-label="새 프리셋 이름"
                placeholder="프리셋 이름"
                value={name}
                onChange={(e) => {
                  rename(e.target.value)
                  report('')
                  notice('')
                }}
              />
              {source.grade?.look && (
                <label>
                  <input type="checkbox" checked={withLut} onChange={(e) => include(e.target.checked)} />
                  현재 컷의 LUT 포함
                </label>
              )}
              {duplicate ? (
                <button
                  className="secondary wide"
                  type="button"
                  disabled={reading}
                  onClick={() =>
                    change(
                      { type: 'saveColorPreset', id: source.id, name: name.trim(), withLut, replace: true },
                      '현재 보정으로 덮어썼습니다.',
                    )
                  }
                >
                  같은 이름에 덮어쓰기
                </button>
              ) : (
                <button type="submit" className="secondary wide" disabled={!name.trim() || reading}>
                  <Plus size={15} />
                  프리셋 저장
                </button>
              )}
            </form>
          )}
        </div>
        <div className="preset-detail">
          <div className="preset-line">
            <strong>
              {raw ? '원본' : source.lane} · {tc(frame)}
            </strong>
            {targets.length > 1 && (
              <>
                <Icon
                  label="이전 선택 컷"
                  icon={ChevronLeft}
                  disabled={index === 0}
                  onClick={() => {
                    range('')
                    focus(index - 1)
                  }}
                />
                <span>
                  {index + 1} / {targets.length}
                </span>
                <Icon
                  label="다음 선택 컷"
                  icon={ChevronRight}
                  disabled={index >= targets.length - 1}
                  onClick={() => {
                    range('')
                    focus(index + 1)
                  }}
                />
              </>
            )}
            {active && (
              <>
                <Icon
                  icon={Download}
                  label="프리셋 파일 저장"
                  onClick={() =>
                    download(
                      presetFile(p, active),
                      active.name.replace(/[\\/:*?"<>|]/g, '_') + '.framecut-color.json',
                    )
                  }
                />
                <Icon
                  icon={Trash2}
                  disabled={reading}
                  label="프리셋 삭제"
                  onClick={() => confirm(!removing)}
                />
              </>
            )}
          </div>
          {raw && (
            <div className="preset-scope">
              <span title={raw.name}>{raw.name}</span>
              <div className="raw-comparison" role="group" aria-label="원본과 보정 비교">
                <button aria-pressed={ungraded} onClick={() => compare(true)}>
                  보정 전
                </button>
                <button aria-pressed={!ungraded} onClick={() => compare(false)}>
                  보정 후
                </button>
              </div>
            </div>
          )}
          {!raw && asset && (
            <div className="preset-scope">
              <div role="group" aria-label="적용 범위">
                <button aria-pressed={!original} onClick={() => range('')}>
                  선택한 컷
                </button>
                <button aria-pressed={!!original} onClick={() => range(asset.id)}>
                  원본 전체
                </button>
              </div>
              <span title={asset.name}>{asset.name}</span>
              {asset.sourceColor && (
                <small title={asset.sourceColor.name}>원본 · {asset.sourceColor.name}</small>
              )}
            </div>
          )}
          <Preview
            p={preview}
            frame={frame}
            files={files}
            title={
              raw && ungraded ? '보정 전' : trial.next ? (clearSource ? '해제 후' : '적용 후') : '현재 보정'
            }
          />
          {raw?.kind === 'video' && (
            <input
              type="range"
              className="raw-frame"
              aria-label="원본 보정 위치"
              aria-valuetext={tc(position)}
              value={position}
              min={0}
              max={raw.frames - 1}
              onChange={(e) => move(Number(e.target.value))}
            />
          )}
          <div className="preset-description">
            <strong>{original ? values.name : (active?.name ?? '현재 보정')}</strong>
            <small title={lutName}>
              {values.lut
                ? 'LUT · ' + lutName + ' · ' + values.lut.amount + '%'
                : original
                  ? '원본 LUT 없음'
                  : '기존 LUT 유지'}
            </small>
          </div>
          <dl>
            {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
              <div key={k}>
                <dt>{fields[k]}</dt>
                <dd className={values.values[k] !== current.values[k] ? 'changed' : ''}>
                  {describe(values, k)}
                </dd>
              </div>
            ))}
          </dl>
          {transferable && !trial.reason && (
            <label className="move-source">
              <input type="checkbox" checked={moving} onChange={(e) => moveToSource(e.target.checked)} />
              현재 컷의 보정을 원본으로 옮기기
            </label>
          )}
          <div className="preset-line preset-footer">
            {removing && active ? (
              <>
                <span>이미 적용한 컷은 그대로 유지됩니다.</span>
                <button disabled={reading} className="secondary" onClick={() => confirm(false)}>
                  취소
                </button>
                <button
                  disabled={reading}
                  className="secondary"
                  onClick={() => change({ type: 'deleteColorPreset', name: active.name }, '삭제했습니다.')}
                >
                  삭제 확인
                </button>
              </>
            ) : (
              <>
                <span role={issue || trial.reason ? 'alert' : 'status'}>
                  {issue ||
                    trial.reason ||
                    (scope
                      ? scope.count === 0
                        ? '처음 추가할 컷부터 이 원본의 보정이 반영됩니다.'
                        : '시퀀스 ' +
                          scope.timelines +
                          '개 · 이 원본을 쓴 ' +
                          scope.count +
                          '컷과 새 컷에 반영됩니다. ' +
                          (moveFrom
                            ? '이 컷에서만 같은 보정을 지웁니다.'
                            : transferable
                              ? '현재 컷에는 같은 보정이 두 번 적용됩니다.'
                              : '컷별 보정은 유지됩니다.')
                      : message || '마스크와 모션, 오디오는 유지됩니다.')}
                </span>
                <button
                  className="primary"
                  disabled={!trial.next || reading || ungraded}
                  onClick={() => {
                    if (trial.next) {
                      commit(trial.next)
                      close()
                    }
                  }}
                >
                  <Check size={15} />
                  {original
                    ? clearSource
                      ? '원본 보정 해제 확인'
                      : moveFrom
                        ? '원본으로 옮기기'
                        : '원본 전체에 적용'
                    : '영상 ' + targets.length + '개에 적용'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
