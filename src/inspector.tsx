import { soundSource } from './camera-mic.ts'
import { blendLabels, blendModes, type BlendMode } from './blends.ts'
import type { FlattenCamera } from './flatten-camera.ts'
import {
  EqualizerUI,
  FlattenUI,
  ToneUI,
  VolumeUI,
  GradeUI,
  TransitionUI,
  SpeedUI,
} from './inspector-tools.tsx'
import { isAudio as isAudioTrack, layout, isText as captionLane, textRows, type Lane } from './tracks.ts'
import type { FitSequence } from './fit-sequence.ts'
import { SequenceFitUI, AudioPairUI, TitleControls } from './inspector-tools.tsx'
import type { DetachEdit, PairEdit, SeparateEdit } from './audio-edits.ts'
import type { VolumeEdit } from './volume.ts'
import type { GradeEdit } from './grade.ts'
import type { TitleEdit } from './titles.ts'
import type { TransitionEdit } from './transitions.ts'
import type { SpeedEdit, HoldEdit } from './retime.ts'
import { channelModes, channelNames, type ChannelMode } from './audio-channels.ts'
import { visibleFade, fadeNames, fadeShapes, shapeLevel, type FadeEdit, type FadeShape } from './fades.ts'
import { activeRecipe, layerPreset, recipes } from './adjustment.ts'
import { MotionUI } from './motion-ui.tsx'
import { axes, pose, type MotionEdit } from './motion.ts'
import { useState } from 'react'
import {
  Scan,
  PanelsTopLeft,
  Layers,
  UnfoldHorizontal,
  AudioLines,
  Split,
  ChevronDown,
  ChevronRight,
  Move,
  RotateCcw,
  SlidersHorizontal,
  Palette,
  Sun,
  Type,
  Volume2,
  VolumeX,
  Blend,
  Scaling,
  Copy,
  ClipboardPaste,
} from 'lucide-react'
import { type Project, type Clip, stop, FPS, tc, fitAspect } from './model.ts'
import { fill, Icon, NumberBox } from './ui.tsx'

type Props = {
  audioMonitor: import('./mixer-preview.ts').AudioMonitor
  nest: () => void
  inside: () => void
  uses: () => void
  independent: () => void
  expand: () => void
  presets: () => void
  balance: () => void
  trackMask: () => void
  polygon: () => void
  multicam: () => void
  microphones: () => void
  normalize: () => void
  duck: () => void
  copy: () => void
  pasteAttributes: () => void
  head: number
  dispatch: (
    a:
      | MotionEdit
      | VolumeEdit
      | FadeEdit
      | FlattenCamera
      | FitSequence
      | DetachEdit
      | SeparateEdit
      | PairEdit
      | SpeedEdit
      | HoldEdit
      | TransitionEdit
      | TitleEdit
      | GradeEdit,
  ) => void
  seek: (n: number) => void
  adjust: (mode: 'slip' | 'slide' | 'roll', delta: number) => void
  item?: Clip
  p: Project
  patch: (part: Partial<Clip>, temp?: boolean) => void
}
export function Inspector({
  audioMonitor,
  nest,
  inside,
  independent,
  uses,
  expand,
  multicam,
  microphones,
  presets,
  balance,
  trackMask,
  polygon,
  normalize,
  duck,
  copy,
  pasteAttributes,
  item,
  head,
  dispatch,
  seek,
  p,
  patch,
  adjust,
}: Props) {
  const c = item?.motion?.length ? { ...item, ...pose(item, head) } : item
  if (c?.motion?.length) for (const k of axes) c[k] = +c[k].toFixed(2)
  const [fold, setFold] = useState<string[]>([])
  const seq = p.sequences?.find((s) => s.id === c?.sequence)
  const src = p.assets.find((a) => a.id === c?.asset)
  if (!c)
    return (
      <aside className="inspector panel">
        <h3>속성</h3>
        <div className="empty-inspect">
          <SlidersHorizontal size={28} />
          <b>클립을 선택하세요</b>속성을 여기서 조절할 수 있습니다.
        </div>
      </aside>
    )
  const picture = p.assets.find((a) => a.id === (c.visual?.id || c.asset))
  const [w, h] = fitAspect(p.ratio)
  const aspect = picture?.height ? ((picture.width / picture.height) * h) / w : 1
  const fillScale = Math.ceil(100 * Math.max(aspect, 1 / aspect) - 0.00001)
  const isText = captionLane(c.lane),
    isAudio = isAudioTrack(c.lane),
    locked = p.locks[c.lane]
  const targets = isText ? textRows(layout(p)) : layout(p).order.filter((l) => isAudioTrack(l) === isAudio)
  const header = (label: string, I: typeof Move, defaults: Partial<Clip>) => (
    <div className="section-head">
      <button
        onClick={() => setFold(fold.includes(label) ? fold.filter((x) => x !== label) : [...fold, label])}
        aria-expanded={!fold.includes(label)}
      >
        <I size={16} />
        {label}
        {fold.includes(label) ? <ChevronRight /> : <ChevronDown />}
      </button>
      <Icon size={14} icon={RotateCcw} label={label + ' 초기화'} onClick={() => patch(defaults)} />
    </div>
  )
  const slider = (
    k: 'scale' | 'opacity' | 'angle' | 'gain' | 'brightness' | 'contrast' | 'saturation' | 'size',
    name: string,
    min: number,
    max: number,
    unit = '%',
    def = 100,
  ) => {
    const val = c[k]
    const write = (v: number, temp = false) => patch({ [k]: v }, temp)
    return (
      <div className="property">
        <span onDoubleClick={() => write(def)}>{name}</span>
        <input
          type="range"
          min={min}
          max={max}
          aria-label={name}
          value={val}
          style={fill(((val - min) / (max - min)) * 100)}
          onChange={(e) => write(+e.target.value, true)}
          onPointerUp={(e) => write(+e.currentTarget.value)}
          onKeyUp={(e) => write(+e.currentTarget.value)}
          onBlur={(e) => write(+e.currentTarget.value)}
          onDoubleClick={() => write(def)}
        />
        <NumberBox label={name + ' 값'} value={val} min={min} max={max} unit={unit} change={write} />
      </div>
    )
  }
  const mic = c.followAudio || c.pinnedMic ? soundSource(p, c) : src
  const audioControls = (mic?.hasSound || seq) && (
    <section>
      {header('오디오', AudioLines, {
        muted: false,
        gain: 0,
        audioChannels: undefined,
        eq: undefined,
        volume: undefined,
        fadeIn: undefined,
        fadeOut: undefined,
      })}
      {!fold.includes('오디오') && (
        <>
          {seq && <p className="seq-sound">같은 시퀀스의 다른 컷에는 영향을 주지 않습니다.</p>}
          {slider('gain', '음량', -60, 12, 'dB', 0)}
          {!seq && c.clock?.from !== 0 && (
            <label className="property audio-channel">
              <span>소스 채널</span>
              <select
                aria-label="소스 오디오 채널"
                value={c.audioChannels ?? 'stereo'}
                onChange={(e) => patch({ audioChannels: e.target.value as ChannelMode })}
              >
                {channelModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {channelNames[mode]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!seq &&
            c.clock?.from !== 0 &&
            !c.muted &&
            (mic?.info?.channels ?? 0) >= 2 &&
            (!c.audioChannels || c.audioChannels === 'stereo') && (
              <button
                className="secondary wide split-channels"
                title={
                  c.group
                    ? '먼저 클립 묶음을 해제하세요.'
                    : '두 마이크를 각각 양쪽으로 출력합니다. 합친 음량을 확인하세요.'
                }
                disabled={locked || !!c.group}
                onClick={() => dispatch({ type: 'splitStereo', id: c.id })}
              >
                <Split size={14} />
                좌우 채널을 두 트랙으로 분리
              </button>
            )}
          <div className="audio-actions">
            <Icon
              icon={c.muted ? VolumeX : Volume2}
              label={seq ? '시퀀스 음소거' : '클립 음소거'}
              active={c.muted}
              onClick={() => patch({ muted: !c.muted })}
            >
              음소거
            </Icon>
            {!seq && !isAudio && c.clock?.from !== 0 && (
              <button
                className="secondary detach-audio"
                title={
                  c.muted
                    ? '영상의 내장 소리가 꺼져 있습니다.'
                    : '소리를 별도 트랙에 놓고 영상의 내장 소리를 끕니다.'
                }
                disabled={locked || c.muted}
                onClick={() => dispatch({ type: 'detachAudio', id: c.id })}
              >
                <Split size={14} />
                오디오 분리
              </button>
            )}
          </div>
          {!seq && src?.kind === 'video' && c.clock?.from !== 0 && (isAudio || c.muted) && (
            <AudioPairUI key={'pair:' + c.id} p={p} first={item!} act={dispatch} />
          )}
          {!seq && c.clock?.from !== 0 && (
            <div className="audio-tools">
              <button
                className="secondary peak-button"
                disabled={locked || c.muted || c.disabled}
                onClick={normalize}
              >
                <AudioLines size={14} />
                피크 정규화
              </button>
              <button
                className="secondary peak-button"
                disabled={locked || c.muted || c.disabled}
                onClick={duck}
              >
                자동 덕킹
              </button>
            </div>
          )}
          {!seq && c.clock?.from !== 0 && (
            <EqualizerUI
              key={'eq' + c.id}
              monitor={audioMonitor}
              clipId={c.id}
              eq={c.eq}
              apply={(eq) => patch({ eq })}
            />
          )}
          {c.clock?.from !== 0 && <VolumeUI key={c.id} c={c} head={head} seek={seek} dispatch={dispatch} />}
          {(['in', 'out'] as const).map((side) => {
            const name = side === 'in' ? '페이드 인' : '페이드 아웃'
            const frames = visibleFade(c, side)
            const curve = (side === 'in' ? c.fadeIn : c.fadeOut)?.curve ?? 'linear'
            return (
              <div key={side} className="property fade-property">
                <span>{name}</span>
                <NumberBox
                  label={name + ' 초'}
                  min={0}
                  max={c.len / FPS}
                  unit="초"
                  value={+(frames / FPS).toFixed(3)}
                  change={(n) => dispatch({ type: 'fade', id: c.id, side, frames: Math.round(n * FPS) })}
                />
                <label
                  className="fade-curve"
                  title={frames ? name + ' · ' + fadeNames[curve] : '먼저 페이드 길이를 정하세요'}
                >
                  <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
                    <polyline
                      points={Array.from({ length: 17 }, (_, i) =>
                        [i + 1, 13 - 12 * shapeLevel((side === 'in' ? i : 16 - i) / 16, curve)].join(','),
                      ).join(' ')}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                  <select
                    aria-label={name + ' 곡선'}
                    disabled={!frames}
                    value={curve}
                    onChange={(e) =>
                      dispatch({ type: 'fade', id: c.id, side, frames, curve: e.target.value as FadeShape })
                    }
                  >
                    {fadeShapes.map((k) => (
                      <option key={k} value={k}>
                        {fadeNames[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
  const info = seq
    ? seq.name
    : c.adjustment
      ? tc(c.start) + ' – ' + tc(stop(c))
      : isText
        ? '자막'
        : c.visual
          ? p.assets.find((a) => a.id === c.visual?.id)?.name
          : src?.name
  return (
    <aside className="inspector panel">
      <div className="inspector-head">
        <b>
          {seq
            ? '시퀀스'
            : c.adjustment
              ? '조정 레이어'
              : isText
                ? '텍스트'
                : isAudio
                  ? '오디오'
                  : src?.kind === 'image'
                    ? '이미지'
                    : '동영상'}
        </b>
        <span title={info}>{info}</span>
        {targets.length > 1 && (
          <select
            aria-label="클립 트랙"
            className="clip-track"
            value={c.lane}
            disabled={locked}
            onChange={(e) => patch({ lane: e.target.value as Lane })}
          >
            {targets.map((l) => (
              <option value={l} key={l} disabled={p.locks[l]}>
                {l}
                {p.tracks?.names[l] ? ' · ' + p.tracks.names[l] : ''}
              </option>
            ))}
          </select>
        )}
        <div className="attr-tools">
          {!isText && !isAudio && (
            <Icon icon={Layers} label="시퀀스 중첩" size={14} disabled={locked} onClick={nest} />
          )}
          <Icon icon={Copy} size={14} label="클립 복사 (⌘·Ctrl+C)" onClick={copy} />
          <Icon
            icon={ClipboardPaste}
            size={15}
            label="속성 붙여넣기"
            disabled={locked}
            onClick={pasteAttributes}
          />
        </div>
      </div>
      <div className="scroll" key={c.adjustment ? c.id : 'media'}>
        <fieldset disabled={locked}>
          {locked && <p className="warning">트랙 잠금을 해제한 뒤 편집하세요.</p>}
          {seq && (
            <>
              <button className="secondary wide seq-open" onClick={inside} aria-label="시퀀스 열기">
                <Layers size={15} />
                시퀀스 열기
                <small>
                  {seq.clips.length}컷 · {tc(seq.frames)}
                </small>
              </button>
              <SequenceFitUI key={'fit:' + c.id} p={p} item={c} apply={dispatch} />
              <button className="secondary wide seq-open" onClick={uses}>
                <Layers size={15} />
                시퀀스 사용 위치
              </button>
              <button
                className="secondary wide seq-open"
                onClick={independent}
                title="이 배치와 그 안의 시퀀스를 별도로 편집합니다."
              >
                <Copy size={15} /> 독립 사본 만들기
              </button>
              <button
                className="secondary wide seq-open"
                onClick={expand}
                title="현재 배치에서 사용하는 컷만 상위 타임라인에 복사합니다."
              >
                <UnfoldHorizontal size={15} /> 시퀀스 펼치기
              </button>
              {audioControls}
            </>
          )}
          {!isAudio && src?.kind === 'video' && !c.clock && (
            <button className="camera-open" aria-label="멀티캠 편집" onClick={multicam}>
              <PanelsTopLeft size={15} />
              멀티캠 편집<kbd>⇧ M</kbd>
            </button>
          )}
          {!!c.rig && (
            <button className="camera-open" aria-label="멀티캠 오디오" onClick={microphones}>
              <AudioLines size={15} />
              {c.pinnedMic
                ? '마이크 ' + (c.rig.findIndex((a) => a.id === c.pinnedMic) + 1) + ' · 고정'
                : c.followAudio
                  ? '마이크 ' +
                    (mic?.hasSound ? c.rig.findIndex((x) => x.id === mic.id) + 1 : '무음') +
                    ' · 화면 전환'
                  : '멀티캠 오디오'}
              <kbd>⇧ U</kbd>
            </button>
          )}
          {c.rig && <FlattenUI key={'flatten:' + c.id} p={p} item={c} apply={dispatch} />}
          {c.adjustment && (
            <section className="layer-control">
              <small>아래 영상 트랙에만 적용 · 자막 제외</small>
              <button className="secondary wide" onClick={trackMask}>
                <Scan size={16} />
                마스크 추적
              </button>
              <div>
                {Object.values(recipes).map((recipe) => (
                  <button
                    key={recipe.label}
                    aria-pressed={activeRecipe(c, recipe)}
                    onClick={() => patch(layerPreset(c, recipe))}
                  >
                    {recipe.label}
                  </button>
                ))}
              </div>
              {slider('brightness', '밝기', 0, 200)}
              {slider('contrast', '대비', 0, 200)}
              {slider('saturation', '채도', 0, 200)}
            </section>
          )}
          {!isAudio && !isText && (
            <button className="camera-open" onClick={presets} aria-label="색상 프리셋">
              <Palette size={15} />
              색상 프리셋<kbd>{p.colorPresets?.length || '저장'}</kbd>
            </button>
          )}
          {!isAudio && !isText && <ToneUI key={'tone-' + c.id} c={c} patch={patch} balance={balance} />}
          {!isAudio && !isText && (
            <GradeUI key={c.id} c={c} p={p} head={head} seek={seek} dispatch={dispatch} polygon={polygon} />
          )}
          {!c.adjustment && !isAudio && !isText && (
            <TransitionUI c={c} p={p} dispatch={dispatch} seek={seek} />
          )}
          {(src?.kind === 'video' || src?.kind === 'audio') && (
            <SpeedUI
              p={p}
              sound={src.hasSound}
              key={c.id + ':' + String(c.clock?.from === 0)}
              c={c}
              head={head}
              dispatch={dispatch}
            />
          )}
          {isText && (
            <section>
              {header('자막', Type, { style: undefined, size: 62 })}
              {!fold.includes('자막') && (
                <>
                  <textarea
                    aria-label="자막 내용"
                    key={c.id + c.text}
                    defaultValue={c.text}
                    onBlur={(e) => patch({ text: e.target.value })}
                  />
                  {slider('size', '글자 크기', 16, 180, 'px', 62)}
                  <TitleControls c={c} multiple={targets.length > 1} dispatch={dispatch} />
                </>
              )}
            </section>
          )}
          {!isAudio && (
            <>
              <section>
                {header('변형', Scaling, { x: 0, y: isText ? 37 : 0, scale: 100, angle: 0 })}
                {!fold.includes('변형') && (
                  <>
                    {slider('scale', '크기', 1, 800)}
                    {!isText && fillScale > 100 && fillScale <= 800 && (
                      <div className="cover-options">
                        <button onClick={() => patch({ x: 0, y: 0, scale: 100 })}>화면 맞춤</button>
                        <button onClick={() => patch({ x: 0, y: 0, scale: fillScale })}>화면 채우기</button>
                      </div>
                    )}
                    <div className="property">
                      <span>위치</span>
                      <NumberBox
                        label="위치 X"
                        prefix="X"
                        value={c.x}
                        min={-100}
                        max={100}
                        change={(x) => patch({ x })}
                      />
                      <NumberBox
                        label="위치 Y"
                        prefix="Y"
                        value={c.y}
                        min={-100}
                        max={100}
                        change={(y) => patch({ y })}
                      />
                    </div>
                    {slider('angle', '회전', -180, 180, '°', 0)}
                    <MotionUI c={c} head={head} dispatch={dispatch} seek={seek} />
                  </>
                )}
              </section>
              <section>
                {header(
                  '합성',
                  Blend,
                  c.blend && c.blend !== 'normal' ? { opacity: 100, blend: 'normal' } : { opacity: 100 },
                )}
                {!fold.includes('합성') && (
                  <>
                    {!isText && (
                      <label className="property blend-choice">
                        <span>혼합 모드</span>
                        <select
                          aria-label="혼합 모드"
                          value={c.blend ?? 'normal'}
                          onChange={(e) => patch({ blend: e.target.value as BlendMode })}
                        >
                          {blendModes.map((mode) => (
                            <option key={mode} value={mode}>
                              {blendLabels[mode]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {slider('opacity', '불투명도', 0, 100)}
                  </>
                )}
              </section>
            </>
          )}
          {!seq && audioControls}
          {!c.adjustment && !isAudio && !isText && (
            <section>
              {header('색상 조정', Sun, { brightness: 100, contrast: 100, saturation: 100 })}
              {!fold.includes('색상 조정') && (
                <>
                  {slider('brightness', '밝기', 0, 200)}
                  {slider('contrast', '대비', 0, 200)}
                  {slider('saturation', '채도', 0, 200)}
                </>
              )}
            </section>
          )}
          <section>
            {header('타이밍', Move, { offset: 0 })}
            {!fold.includes('타이밍') && (
              <>
                <div className="property">
                  <span>시작</span>
                  <NumberBox
                    label="시작 초"
                    value={+(c.start / FPS).toFixed(3)}
                    min={0}
                    max={86400}
                    unit="초"
                    change={(n) => patch({ start: Math.round(n * FPS) })}
                  />
                </div>
                <div className="property">
                  <span>길이</span>
                  <NumberBox
                    label="길이 초"
                    value={+(c.len / FPS).toFixed(3)}
                    min={1 / FPS}
                    max={
                      seq
                        ? (seq.frames - c.offset) / FPS
                        : src && src.kind !== 'image'
                          ? ((c.clock?.duration ?? src.frames) - c.offset) / FPS
                          : 86400
                    }
                    unit="초"
                    change={(n) => patch({ len: Math.round(n * FPS) })}
                  />
                </div>
                <div className="property">
                  <span>끝</span>
                  {tc(stop(c))}
                </div>
                {!isText &&
                  !c.adjustment &&
                  (['slip', 'slide', 'roll'] as const).map((mode, i) => (
                    <div
                      className="property"
                      key={mode}
                      title={
                        [
                          '위치를 유지하고 원본 인·아웃 이동',
                          '앞뒤 컷 길이를 바꾸며 선택 클립 이동',
                          '다음 컷과의 경계 이동',
                        ][i]
                      }
                    >
                      <span>{['슬립', '슬라이드', '롤'][i]}</span>
                      <button className="secondary" onClick={() => adjust(mode, -1)}>
                        −1f
                      </button>
                      <button className="secondary" onClick={() => adjust(mode, 1)}>
                        +1f
                      </button>
                    </div>
                  ))}
              </>
            )}
          </section>
        </fieldset>
      </div>
    </aside>
  )
}
