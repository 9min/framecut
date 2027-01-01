import { gradientKey } from './gradient-keys.ts'
import { sky, vignette } from './gradient.ts'
import { eqNames, eqPresets, neutralEQ } from './equalizer.ts'
import { soundSource } from './camera-mic.ts'
import { crossfadeCurves } from './crossfade.ts'
import { fadeShapes, fadeNames } from './fades.ts'
import { blendModes, blendLabels } from './blends.ts'
import { calibrate } from './camera-time.ts'
import { pictureId } from './source-color.ts'
import { cameraRun, switchAt } from './multicam.ts'
import { isAudio as isAudioTrack } from './tracks.ts'
import { nextLane, nextText, type TextLane, type Channel, type Lane, type videos } from './tracks.ts'
import { audioPairs } from './audio-edits.ts'
import { themes } from './titles.ts'
import type { FitMethod } from './fit-source.ts'
import { rippleTrim } from './model.ts'
import { type Op, plan } from './commands.ts'
import { type Project, type Clip, FPS, SPF, at, stop } from './model.ts'
import { type Bank, mix } from './media.ts'

// Average the stereo power per sequence frame before proposing any ripple cuts.
export async function silences(
  p: Project,
  c: Clip,
  bank: Bank,
  minimum: number,
  padding: number,
  signal: AbortSignal,
  progress?: (n: number) => void,
) {
  if (!soundSource(p, c)?.hasSound) throw Error('소리가 있는 원본 클립을 선택하세요.')
  if (p.locks[c.lane]) throw Error('선택한 트랙이 잠겨 있습니다.')
  if (
    !Number.isFinite(minimum) ||
    !Number.isFinite(padding) ||
    minimum < 0.1 ||
    padding < 0 ||
    padding * 2 >= minimum
  )
    throw Error('남길 길이는 무음 길이의 절반보다 짧아야 합니다.')
  const source = {
    ...p,
    muted: {},
    mixer: undefined,
    clips: [{ ...c, muted: false, gain: 0, volume: undefined, fadeIn: undefined, fadeOut: undefined }],
  }
  const ranges: Op[] = []
  let f = c.start,
    begin = -1
  const pad = Math.round(FPS * padding)
  function flush() {
    if (begin >= 0 && f - begin >= Math.ceil(FPS * minimum) && f - begin > pad * 2)
      ranges.push({ type: 'ripple', primary: c.lane, a: begin + pad, b: f - pad })
    begin = -1
  }
  for await (const { samples } of mix(source, bank, c.start, stop(c))) {
    signal.throwIfAborted()
    if ((f - c.start) % 30 === 0) progress?.((f - c.start) / c.len)
    for (let j = 0; j < samples.length; j += SPF * 2, f++) {
      let energy = 0
      for (let i = j; i < j + SPF * 2; i++) energy += samples[i] ** 2
      if (energy / (SPF * 2) < 10 ** (-42 / 10)) {
        if (begin === -1) begin = f
      } else flush()
    }
  }
  flush()
  if (!ranges.length) throw Error('해당 길이 이상의 무음이 없습니다.')
  if (ranges.length > 200) throw Error('무음 구간이 200개를 넘습니다. 클립을 나눠서 분석하세요.')
  return ranges
}
export function parseCommands(
  p: Project,
  selection: string,
  head: number,
  text: string,
  ids: string[] = selection ? [selection] : [],
) {
  const frame = (n: string) => Math.round(Number(n) * FPS)
  const changes: string[] = []
  let q = p
  for (const line of text.trim().split(/\n+/)) {
    if (changes.length >= 60) throw Error('한 번에 60개까지 입력하세요.')
    const s = line.trim()
    const selected = q.clips.find((c) => c.id === selection)
    let op: Op
    const span = s.match(/^([\d.]+)\s*초?\s*(?:에서|부터|~|–|-)\s*([\d.]+)\s*초?(?:까지)?\s*(.*)$/)
    const cut = s.match(/^([\d.]+)\s*초(?:에|에서)?\s*(분할|자르기|마커)(?:\s*추가)?$/)
    const level = s.match(
      /^(?:([\d.]+)\s*초(?:에)?\s*)?(?:음량|볼륨)\s*키(?:프레임)?\s*(삭제|초기화|[-+−]?\d+(?:\.\d+)?)\s*(?:dB)?$/i,
    )
    const note = s.match(
      /^(?:(\d+(?:\.\d+)?)\s*초(?:에)?\s*)?(?:(편집|색상|음향|자막)\s*)?(?:검토\s*)?메모\s+(.+)$/,
    )
    const replyAction = s.match(/^(\d+)\s*번\s*메모\s*답글\s+(.+)$/)
    const noteAction = s.match(/^(\d+)\s*번\s*메모\s*(해결|다시\s*열기|삭제|수정\s+(.+))$/)
    const eqPreset = (Object.keys(eqNames) as (keyof typeof eqNames)[]).find(
      (k) => s.replace(/\s/g, '') === eqNames[k].replace(/\s/g, ''),
    )
    const renameSequence = s.match(/^시퀀스\s+(.+?)\s+이름\s+변경\s+(.+)$/)
    const copySequence = s.match(/^시퀀스\s+(.+?)\s+복제(?:\s+(.+))?$/)
    const sequenceRange = s.match(
      /^시퀀스\s+(.+?)\s+([\d.]+)\s*초(?:에서|부터|~)\s*([\d.]+)\s*초(?:까지)?\s*(?:V([1-8])(?:에)?\s*)?(삽입|덮어쓰기|배치)$/i,
    )
    const gradientAction = s.match(/^(?:그라데이션|그라디언트)\s*키(?:프레임)?\s*(추가|삭제|초기화)$/)
    const gradientCommand = s.match(
      /^(?:그라데이션|그라디언트)(?:\s*마스크)?\s*(선형|방사형|반전|해제|제거)$/,
    )
    const eqCommand = s.match(/^(?:EQ|이퀄라이저)\s*(끄기|켜기|초기화|원음)$/i)
    const channel = s.match(
      /^(?:소스\s*|오디오\s*)?채널\s*(원본|왼쪽|오른쪽|교환|좌우\s*교환|모노)(?:만|\s*믹스)?$/,
    )
    const cross = s.match(
      /^(?:오디오\s*)?(?:교차\s*페이드|크로스\s*페이드)(?:\s*(일정\s*파워|S자|선형|제거))?(?:\s+(덮어쓰기))?$/i,
    )
    const fade = s.match(/^페이드\s*(인|아웃)\s*([\d.]+)\s*초(?:\s*(일정\s*파워|S자|선형|제곱))?$/i)
    const motion = s.match(
      /^([\d.]+)\s*초(?:에|에서)?\s*(?:키프레임\s*)?(크기|회전|불투명도)\s*([+-]?[\d.]+)\s*(?:%|°|도)?$/,
    )
    const property = s.match(
      /^(?:(.+?)\s+)?(음량|크기|회전|채도|밝기|대비|불투명도|노출|색온도|색조|밝은 영역|어두운 영역|하이라이트|그림자)\s*([+-]?[\d.]+)\s*(?:dB|%|도|°|EV)?$/i,
    )
    const vertical = s.match(/^(?:선택(?:한)?(?: 클립)?\s*)?(위|아래)\s*트랙(?:으)?로\s*이동$/)
    const move = s.match(/^선택(?:한)?(?: 클립)?\s*([+-]?\d+)\s*(초|프레임)\s*이동$/)
    const speed = s.match(
      /^속도\s*(\d+(?:\.\d+)?)\s*%?(?:\s*(?:에서|→|~)\s*(\d+(?:\.\d+)?)\s*%?)?(?:\s*(역재생))?(?:\s*(?:음높이|음정)\s*(유지|해제))?$/,
    )
    const lengthFit = s
      .replace(/^(끝|시작)\s*고정\s*/, '')
      .match(/^길이\s*맞추기\s*(\d+(?:\.\d+)?)\s*(초|프레임)(?:\s*음높이\s*(유지|해제))?$/)
    const hold = s.match(/^(?:정지\s*(?:화면|프레임)|프레임 고정)\s*([\d.]+)\s*초$/)
    const transition = s.match(
      /^(?:크로스\s*)?(디졸브|검정 딥|흰색 딥|와이프)(?:\s*([\d.]+)\s*(초|프레임))?$/,
    )
    const bus = s.match(
      /^([VA][1-8]|마스터)\s*(게인|밸런스|솔로|음소거)\s*([+-]?[\d.]+|켜기|끄기)\s*(?:dB)?$/i,
    )
    const theme = s.match(/^(모든\s*)?자막\s*스타일\s*(기본|인터뷰|강조|필름|라벨|기록)$/)
    const custom = s.match(/^LUT\s+(.+?)(?:\s+(\d+)\s*%)?$/i)
    const effects = s.match(/^([1-9]\d*)번\s*영상\s*(모션|색상|효과|음향|혼합 모드)\s*붙여넣기$/)
    const addTrack = s.match(/^(영상|오디오|음향|자막)\s*트랙\s*추가(?:\s+(.+))?$/)
    const captionPick = s.match(/^(T[1-8])\s*(?:자막\s*)?(선택|만\s*표시|복제(?:\s+(.+))?)$/i)
    const opTrack = s.match(/^([AVT][1-8])\s*(?:트랙\s*)?(위로|아래로|삭제|이름\s+(.+))$/i)
    const toLane = s.match(/^(?:선택한?\s*클립\s*)?([AVT][1-8])(?:으)?로\s*이동$/i)
    const detach = s.match(/^(?:오디오|음향|소리)\s*분리(?:\s+(A[1-8]))?$/i)
    const sync = s.match(/^([AVT][1-8])\s*(리플|삽입)\s*동기화\s*(켜기|끄기)$/i)
    const pair = s.match(/^(?:영상과\s*)?(?:오디오|소리)\s*(싱크\s*맞추기|동기화|연결|(?:다시\s*)?합치기)$/)
    const timing = s.match(
      /^(?:멀티캠|카메라)\s*([2-4])번\s*싱크\s*([+-]?\d+)\s*(?:프레임|f)?(?:\s*(?:에서|→|~)\s*([+-]?\d+)\s*(?:프레임|f)?)?$/,
    )
    const flatten = s.match(
      /^멀티캠\s*(현재\s*컷|선택\s*컷|연속\s*구간|구간)?\s*(?:일반\s*컷(?:으로)?\s*변환|확정)$/,
    )
    const dissolve = s.match(
      /^멀티캠\s*(?:녹음|마이크|오디오)?\s*교차\s*페이드(?:\s*(\d+)\s*프레임)?(?:\s*(선형|일정 파워|S자))?$/i,
    )
    const mics = s.match(
      /^멀티캠\s*(전체|[1-4](?:\s*[+·]\s*[1-4])*)\s*번?\s*(?:소리|오디오)\s*(가져오기|사용)$/,
    )
    const rollCam = s.match(
      /^(?:([\d.]+)\s*초(?:에|에서)?\s*)?멀티캠\s*전환점\s*([+-]?\d+)\s*프레임(?:\s*이동)?$/,
    )
    const replaceCam = s.match(
      /^(?:([\d.]+)\s*초(?:에|에서)?\s*)?멀티캠\s*(?:현재\s*)?컷\s*([1-4])번(?:으로)?\s*교체$/,
    )
    const cam = s.match(
      /^(?:([\d.]+)\s*초(?:에|에서)?\s*)?(?:멀티캠|카메라)\s*([1-4])번?(?:으로)?(?:\s*전환)?$/,
    )
    const replaceMedia = s.match(/^원본\s*교체\s+(.+?)\s+(\d+(?:\.\d+)?)\s*(초|프레임)(?:\s*(헤드\s*맞춤))?$/)
    const media = s.match(
      /^(.+?)\s+(\d+(?:\.\d+)?)초부터\s*(\d+(?:\.\d+)?)초까지\s+([VA][1-8])(?:\s*(?:\+\s*)?(A[1-8]|영상만))?\s+(삽입|덮어쓰기)(?:\s+(\d+(?:\.\d+)?)초\s*~\s*(\d+(?:\.\d+)?)초\s+(원본 IN|원본 OUT|타임라인 IN|타임라인 OUT|속도 맞춤)(?:\s+(음높이 유지))?)?$/i,
    )
    const independent = s.match(/^(?:시퀀스\s*)?독립\s*사본(?:\s+(.+))?$/)
    const nest = s.match(/^(?:시퀀스\s*)?중첩(?:\s+(.+))?$/)
    const sourceGrade = s.match(/^원본(?:으로)? (?:색상 |색 )?(?:프리셋 (.+?) (적용|옮기기)|보정 해제)$/)
    const preset = s.match(/^색상?\s*프리셋\s+(.+?)\s+(저장|덮어쓰기|적용|삭제)$/)
    const gaps = s.match(
      /^(?:([vat][1-8](?:\s+[vat][1-8])*)\s+)?(?:(현재|전체|모든)\s+)?(?:(\d+)\s*프레임\s*이하\s+)?빈\s*구간\s*(?:닫기|제거|삭제)$/i,
    )
    const arrange = s.match(
      /^(V[1-8])\s+(?:마커(?:에)?|(\d+(?:\.\d+)?)\s*BPM\s+(1|2|4|8|16)\s*박(?:마다)?)\s+(반복\s+)?(?:자동\s*)?배치\s+(.+)$/i,
    )
    const markers = s.match(/^전체\s*마커\s*(?:([+-]?\d+)\s*프레임\s*이동|(\d+)\s*개마다\s*남기기|삭제)$/)
    if (markers)
      op = {
        type: 'editMarkers',
        mode: markers[1]
          ? { kind: 'shift', frames: +markers[1] }
          : markers[2]
            ? { kind: 'thin', every: +markers[2] }
            : { kind: 'remove' },
      }
    else if (arrange) {
      const sources = arrange[5].split('|').map((name) => {
        const matches = q.assets.filter((a) => a.name === name.trim() && a.kind !== 'audio')
        if (matches.length !== 1) throw Error('원본 이름이 하나만 일치해야 합니다 · ' + name.trim())
        return { asset: matches[0].id }
      })
      op = {
        type: 'montage',
        lane: arrange[1].toUpperCase() as (typeof import('./tracks.ts').videos)[number],
        repeat: !!arrange[4],
        sources,
        tempo: arrange[2] ? { bpm: +arrange[2], beats: +arrange[3] as 1 | 2 | 4 | 8 | 16 } : undefined,
      }
    } else if (gaps) {
      op = {
        type: 'closeGaps',
        lanes: gaps[1]?.toUpperCase().split(/\s+/) as Lane[] | undefined,
        frame: gaps[2] === '현재' ? head : undefined,
        maxFrames: gaps[3] ? Number(gaps[3]) : undefined,
      }
    } else if (sourceGrade) {
      const asset = selected && pictureId(selected)
      if (!asset) throw Error('원본을 보정할 영상이나 사진을 선택하세요.')
      op = {
        type: 'sourceColor',
        asset,
        name: sourceGrade[1] ?? null,
        moveFrom: sourceGrade[2] === '옮기기' ? selected!.id : undefined,
      }
    } else if (preset) {
      const name = preset[1],
        command = preset[2]
      if (command === '적용') op = { type: 'applyColorPreset', name, ids }
      else if (command === '삭제') op = { type: 'deleteColorPreset', name }
      else {
        if (!selected) throw Error('색상 보정을 저장할 영상을 선택하세요.')
        op = { type: 'saveColorPreset', name, id: selected.id, replace: command === '덮어쓰기' }
      }
    } else if (replyAction) {
      const item = q.notes?.[Number(replyAction[1]) - 1]
      if (!item) throw Error('해당 번호의 검토 메모가 없습니다.')
      op = { type: 'replyNote', id: item.id, text: replyAction[2] }
    } else if (noteAction) {
      const item = q.notes?.[Number(noteAction[1]) - 1]
      if (!item) throw Error('해당 번호의 검토 메모가 없습니다.')
      op =
        noteAction[2] === '삭제'
          ? { type: 'removeNote', id: item.id }
          : noteAction[3]
            ? { type: 'editNote', id: item.id, text: noteAction[3] }
            : { type: 'editNote', id: item.id, done: noteAction[2] === '해결' }
    } else if (note) {
      const kind =
        note[2] === '색상' ? 'color' : note[2] === '음향' ? 'sound' : note[2] === '자막' ? 'caption' : 'edit'
      op = { type: 'addNote', frame: note[1] ? frame(note[1]) : head, kind, text: note[3] }
    } else if (renameSequence || copySequence) {
      const match = renameSequence ?? copySequence!
      const items = q.sequences?.filter((x) => x.name === match[1])
      if (items?.length !== 1) throw Error('시퀀스 관리에서 이름을 확인하세요.')
      op = {
        type: 'manageSequence',
        sequence: items[0].id,
        action: renameSequence ? 'rename' : 'duplicate',
        name: match[2],
      }
    } else if (sequenceRange) {
      const items = q.sequences?.filter((x) => x.name === sequenceRange[1])
      if (!items?.length) throw Error('미디어의 시퀀스 이름을 확인하세요.')
      if (items.length !== 1)
        throw Error('같은 이름이 여러 개입니다. 미디어 목록에서 시퀀스 구간을 선택하세요.')
      op = {
        type: 'placeSequence',
        sequence: items[0].id,
        lane: ('V' + (sequenceRange[4] ?? '1')) as (typeof videos)[number],
        frame: head,
        range: { a: frame(sequenceRange[2]), b: frame(sequenceRange[3]) },
        mode: sequenceRange[5] === '삽입' ? 'insert' : sequenceRange[5] === '덮어쓰기' ? 'overwrite' : 'add',
      }
    } else if (/^시퀀스\s*(?:내용|내부)\s*끝에?\s*맞추기(?:\s*뒤\s*컷\s*이동)?$/.test(s)) {
      op = { type: 'fitSequence', id: selection, shift: s.endsWith('이동') }
    } else if (s === '시퀀스 열기' || s === '중첩 열기') op = { type: 'openSequence', id: selection }
    else if (/^(시퀀스|중첩)\s*(펼치기|풀기)$/.test(s)) op = { type: 'expandSequence', id: selection }
    else if (s === '상위 시퀀스로' || s === '시퀀스 닫기') op = { type: 'closeSequence' }
    else if (/^(?:메인|최상위)\s*시퀀스로$/.test(s)) op = { type: 'closeSequence', depth: 0 }
    else if (/^[0-7]단계\s*시퀀스로$/.test(s)) op = { type: 'closeSequence', depth: Number(s[0]) }
    else if (replaceMedia) {
      if (!selected) throw Error('교체할 컷을 선택하세요.')
      const matches = q.assets.filter((x) => x.name === replaceMedia[1])
      if (matches.length !== 1) throw Error('미디어에서 이름이 일치하는 원본 하나를 찾을 수 없습니다.')
      op = {
        type: 'replaceSource',
        id: selected.id,
        asset: matches[0].id,
        offset: replaceMedia[3] === '초' ? frame(replaceMedia[2]) : +replaceMedia[2],
        frame: replaceMedia[4] ? head : undefined,
      }
    } else if (media) {
      const originals = q.assets.filter((asset) => asset.name === media[1])
      if (originals.length !== 1) throw Error('미디어에서 이름이 일치하는 원본 하나를 찾을 수 없습니다.')
      const offset = frame(media[2]),
        end = frame(media[3]),
        audio = media[5]?.toUpperCase()
      if (end <= offset || end > originals[0].frames) throw Error('원본 길이 안에서 시작과 끝을 확인하세요.')
      op = {
        type: 'place',
        asset: originals[0].id,
        lane: media[4].toUpperCase() as Channel,
        audio: isAudioTrack(audio) ? audio : audio === '영상만' ? 'off' : undefined,
        mode: media[6] === '삽입' ? 'insert' : 'overwrite',
        offset,
        len: end - offset,
        frame: media[7] ? frame(media[7]) : head,
        ...(media[7]
          ? {
              fit: {
                end: frame(media[8]),
                method: (
                  {
                    '원본 IN': 'sourceIn',
                    '원본 OUT': 'sourceOut',
                    '타임라인 IN': 'timelineIn',
                    '타임라인 OUT': 'timelineOut',
                    '속도 맞춤': 'speed',
                  } as Record<string, FitMethod>
                )[media[9].toUpperCase()],
                preservePitch: !!media[10],
              },
            }
          : {}),
      }
    } else if (independent) op = { type: 'independentSequence', id: selection, name: independent[1] }
    else if (nest) op = { type: 'nest', ids, name: nest[1] }
    else if (timing) {
      if (!selected) throw Error('멀티캠의 기준 영상을 선택하세요.')
      const { angles, cuts, first, end } = cameraRun(q, selected)
      const i = +timing[1] - 1
      if (!angles[i]) throw Error('보조 카메라 번호를 확인하세요.')
      const a = first.offset,
        b = a + end - first.start - 1
      angles[i] = calibrate(angles[i], a, b, +timing[2], Number(timing[3] ?? timing[2]))
      op = { type: 'multicam', id: selected.id, angles, cuts }
    } else if (
      /^(?:멀티캠\s*)?(?:카메라\s*따라\s*(?:소리|오디오)\s*전환|기준\s*(?:소리|오디오)\s*유지)$/.test(s)
    ) {
      if (!selected?.rig) throw Error('멀티캠 컷을 선택하세요.')
      op = { type: 'followCameraAudio', id: selected.id, on: s.includes('전환') }
    } else if (/^(?:멀티캠\s*)?[1-4]번\s*마이크\s*고정$/.test(s)) {
      if (!selected?.rig) throw Error('멀티캠 컷을 선택하세요.')
      op = { type: 'followCameraAudio', id: selected.id, on: false, camera: Number(s.match(/[1-4]/)![0]) }
    } else if (flatten) {
      if (!selected?.rig) throw Error('멀티캠 컷을 선택하세요.')
      op = { type: 'flattenCamera', id: selected.id, scope: flatten[1]?.endsWith('컷') ? 'shot' : 'run' }
    } else if (dissolve) {
      if (!selected?.rig) throw Error('멀티캠 컷을 선택하세요.')
      op = {
        type: 'cameraCrossfade',
        id: selected.id,
        frames: Number(dissolve[1] ?? 6),
        curve: dissolve[2] === '선형' ? 'linear' : dissolve[2]?.toUpperCase() === 'S자' ? 'smooth' : 'power',
      }
    } else if (mics) {
      if (!selected?.rig) throw Error('멀티캠 컷을 선택하세요.')
      const cameras =
        mics[1] === '전체'
          ? selected.rig.flatMap((angle, i) =>
              q.assets.some((a) => a.id === angle.id && a.hasSound) ? [i + 1] : [],
            )
          : mics[1].split(/[+·]/).map(Number)
      if (mics[2] === '사용' && cameras.length !== 1) throw Error('사용할 주 음원은 하나만 지정하세요.')
      op = { type: 'cameraAudio', id: selected.id, cameras, listen: mics[2] === '사용' ? cameras[0] : 0 }
    } else if (rollCam || replaceCam) {
      if (!selected) throw Error('멀티캠 컷을 선택하세요.')
      const at = (rollCam || replaceCam)![1]
      const f = at ? frame(at) : head
      op = rollCam
        ? { type: 'cameraRoll', id: selected.id, frame: f, delta: +rollCam[2] }
        : { type: 'cameraReplace', id: selected.id, frame: f, camera: +replaceCam![2] }
    } else if (cam) {
      if (!selected) throw Error('멀티캠의 기준 영상을 선택하세요.')
      const { angles, cuts, first, end } = cameraRun(q, selected)
      const f = cam[1] ? frame(cam[1]) : head
      if (f < first.start || f >= end || !angles[+cam[2] - 1])
        throw Error('멀티캠 구간과 카메라 번호를 확인하세요.')
      op = { type: 'multicam', id: selected.id, angles, cuts: switchAt(cuts, f, +cam[2]) }
    } else if (pair) {
      const candidates = audioPairs(
        q,
        q.clips.filter((c) => ids.includes(c.id)),
      )
      if (candidates.length !== 1) throw Error('같은 원본의 영상과 분리된 오디오 한 쌍을 선택하세요.')
      const { video, audio } = candidates[0]
      op = {
        type: 'pairAudio',
        id: video.id,
        audioId: audio.id,
        mode: pair[1] === '연결' ? 'link' : pair[1].endsWith('합치기') ? 'merge' : 'move',
      }
    } else if (sync) {
      op = {
        type: 'sync',
        lane: sync[1].toUpperCase() as Lane,
        mode: sync[2] === '리플' ? 'ripple' : 'insert',
        on: sync[3] === '켜기',
      }
    } else if (/^(?:오디오\s*)?(?:좌우(?:\s*채널)?|스테레오)\s*분리$/.test(s)) {
      if (!selected || ids.length !== 1) throw Error('마이크가 녹음된 클립 한 개를 선택하세요.')
      op = { type: 'splitStereo', id: selected.id }
    } else if (detach) {
      if (!selected || ids.length !== 1) throw Error('소리를 분리할 영상 클립 하나를 선택하세요.')
      const lane = detach[1]?.toUpperCase()
      op = { type: 'detachAudio', id: selected.id, lane: isAudioTrack(lane) ? lane : undefined }
    } else if (captionPick) {
      op = {
        type: 'captionTrack',
        lane: captionPick[1].toUpperCase() as TextLane,
        action: captionPick[2] === '선택' ? 'target' : captionPick[2].startsWith('만') ? 'solo' : 'duplicate',
        name: captionPick[3],
      }
    } else if (addTrack) {
      const lane =
        addTrack[1] === '자막' ? nextText(q) : nextLane(q, addTrack[1] === '영상' ? 'video' : 'audio')
      if (!lane) throw Error('종류별로 트랙을 여덟 개까지 만들 수 있습니다.')
      op = { type: 'track', lane, action: 'add', name: addTrack[2] }
    } else if (opTrack) {
      op = {
        type: 'track',
        lane: opTrack[1].toUpperCase() as Lane,
        action: opTrack[3]
          ? 'rename'
          : opTrack[2] === '위로'
            ? 'up'
            : opTrack[2] === '아래로'
              ? 'down'
              : 'remove',
        name: opTrack[3],
      }
    } else if (toLane) {
      if (!selected || ids.length !== 1) throw Error('이동할 클립 하나를 선택하세요.')
      op = { type: 'change', id: selected.id, patch: { lane: toLane[1].toUpperCase() as Lane } }
    } else if (/^(혼합|블렌드)( 모드)? /.test(s)) {
      if (!selected) throw Error('영상이나 조정 레이어를 선택하세요.')
      const name = s
        .replace(/^(혼합|블렌드)( 모드)? /, '')
        .toLowerCase()
        .replace(/(?:으로|로)?(?: 변경| 설정| 적용)$/, '')
        .replace(/[ -]/g, '')
      const blend =
        name === '해제'
          ? 'normal'
          : blendModes.find((v) => v.replace(/-/g, '') === name || blendLabels[v].replace(/ /g, '') === name)
      if (!blend) throw Error('혼합 모드 이름을 확인하세요.')
      op = { type: 'change', id: selected.id, patch: { blend } }
    } else if (effects) {
      const source = q.clips.filter((c) => c.lane === 'V1').sort((a, b) => a.start - b.start)[
        Number(effects[1]) - 1
      ]
      if (!source) throw Error('V1 트랙의 영상 순서를 확인하세요.')
      op = {
        type: 'pasteAttributes',
        sourceId: source.id,
        ids,
        fields:
          effects[2] === '모션'
            ? ['motion']
            : effects[2] === '혼합 모드'
              ? ['blend']
              : effects[2] === '색상'
                ? ['color']
                : effects[2] === '음향'
                  ? ['audio', 'volume', 'fades']
                  : ['grade'],
      }
    } else if (/^다각형 마스크\s+/.test(s)) {
      if (!selected) throw Error('영상이나 조정 레이어를 선택하세요.')
      const polygon = s
        .replace(/^다각형 마스크\s+/, '')
        .trim()
        .split(/\s+/)
        .map((token) => {
          const pair = token.match(/^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/)
          if (!pair) throw Error('좌표는 20,70처럼 쉼표로 구분하고 점을 띄어 쓰세요.')
          return { x: Number(pair[1]), y: Number(pair[2]) }
        })
      op = { type: 'grade', id: selected.id, patch: { polygon } }
    } else if (/^마스크 (?:반전(?: 켜기| 끄기| 해제)?|페더 (?:\d{1,3}|끄기|해제))$/.test(s)) {
      if (!selected) throw Error('영상이나 조정 레이어를 선택하세요.')
      const g = selected.grade
      const off = /끄기|해제/.test(s)
      const invert = s === '마스크 반전' ? !g?.invertMask : !off
      const patch = s.includes('페더')
        ? { feather: off ? null : Number(s.split(' ').at(-1)) || null }
        : { invertMask: invert || null }
      op = { type: 'grade', id: selected.id, patch }
    } else if (/^모자이크(?: (?:켜기|끄기|해제|\d{1,3}))?$/.test(s)) {
      if (!selected) throw Error('영상이나 조정 레이어를 선택하세요.')
      const pixelSize = /끄기|해제/.test(s) ? null : Number(s.match(/\d+$/)?.[0] ?? 36)
      if (pixelSize !== null && (pixelSize < 4 || pixelSize > 216))
        throw Error('모자이크 크기는 4에서 216 사이입니다.')
      op = { type: 'grade', id: selected.id, patch: { pixelSize } }
    } else if (custom || /^(크로마 키 (켜기|끄기)|타원 마스크|마스크 해제)$/.test(s)) {
      if (!selected) throw Error('영상을 선택하세요.')
      if (custom) {
        const l = q.looks?.find((l) => l.name === custom[1])
        if (!l && custom[1] !== '해제') throw Error('프로젝트에 가져온 LUT 파일명을 입력하세요.')
        op = {
          type: 'grade',
          id: selected.id,
          patch: { look: l?.id ?? null, amount: custom[2] ? +custom[2] : 100 },
        }
      } else
        op = {
          type: 'grade',
          id: selected.id,
          patch: s.includes('마스크')
            ? s.startsWith('타원')
              ? { matte: 'ellipse' }
              : { matte: null, feather: null, invertMask: null, gradient: null }
            : { chroma: s.endsWith('켜기') ? { color: '#00ff00', tolerance: 25, softness: 10 } : null },
        }
    } else if (theme) {
      if (!selected) throw Error('자막을 선택하세요.')
      op = { type: 'captionStyle', id: selected.id, patch: themes[theme[2]], all: !!theme[1] }
    } else if (bus) {
      const fields: Record<string, 'gain' | 'balance' | 'mute' | 'solo'> = {
        게인: 'gain',
        밸런스: 'balance',
        솔로: 'solo',
        음소거: 'mute',
      }
      const field = fields[bus[2]]
      op = {
        type: 'mixer',
        bus: bus[1] === '마스터' ? 'master' : (bus[1].toUpperCase() as Channel),
        patch: { [field]: /켜기|끄기/.test(bus[3]) ? bus[3] === '켜기' : Number(bus[3]) },
      }
    } else if (transition || s === '전환 해제') {
      if (!selected) throw Error('전환할 앞쪽 클립을 선택하세요.')
      const kinds: Record<string, 'dissolve' | 'black' | 'white' | 'wipe'> = {
        디졸브: 'dissolve',
        '검정 딥': 'black',
        '흰색 딥': 'white',
        와이프: 'wipe',
      }
      const kind = transition ? kinds[transition[1]] : 'none'
      op = {
        type: 'transition',
        id: selected.id,
        kind,
        frames: transition?.[2] ? Math.round(+transition[2] * (transition[3] === '초' ? FPS : 1)) : undefined,
      }
    } else if (lengthFit) {
      if (!selected) throw Error('클립을 선택하세요.')
      op = {
        type: 'fitDuration',
        id: selected.id,
        frames: lengthFit[2] === '초' ? frame(lengthFit[1]) : Number(lengthFit[1]),
        ...(s.startsWith('끝')
          ? { anchor: 'end' as const, ripple: false }
          : s.startsWith('시작')
            ? { anchor: 'start' as const, ripple: false }
            : {}),
        preservePitch: lengthFit[3] ? lengthFit[3] === '유지' : undefined,
      }
    } else if (speed || hold || s === '역재생' || s === '정방향') {
      if (!selected) throw Error('클립을 선택하세요.')
      op = hold
        ? { type: 'hold', id: selected.id, frame: head, frames: frame(hold[1]) }
        : {
            type: 'speed',
            id: selected.id,
            from: speed ? +speed[1] : (selected.clock?.from ?? 100),
            to: speed ? (speed[2] ? +speed[2] : undefined) : selected.clock?.to,
            reverse: speed ? !!speed[3] : s === '역재생',
            preservePitch: speed?.[4] ? speed[4] === '유지' : undefined,
          }
    } else if (s === '앞 리플 트림' || s === '뒤 리플 트림')
      op = rippleTrim(q, selected, head, s.startsWith('앞') ? 'left' : 'right')
    else if (vertical) op = { type: 'move', ids, delta: 0, rows: vertical[1] === '위' ? -1 : 1 }
    else if (move) op = { type: 'move', ids, delta: Number(move[1]) * (move[2] === '초' ? FPS : 1) }
    else if (s === '그룹' || s === '그룹 만들기') op = { type: 'group', ids }
    else if (s === '그룹 해제') op = { type: 'ungroup', ids }
    else if (s === '선택 복제' || s === '선택 삭제')
      op = { type: s === '선택 복제' ? 'duplicate' : 'discard', ids }
    else if (s === '전체 분할')
      op = {
        type: 'cutAll',
        ids: q.clips.filter((c) => !q.locks[c.lane] && at(c, head)).map((c) => c.id),
        frame: head,
      }
    else if (span) {
      const a = frame(span[1]),
        b = frame(span[2]),
        what = span[3]
      const zone = what.match(
        /^(?:((?:[VAT][1-8])(?:\s+(?:[VAT][1-8]))*)\s+)?(들어내기|리프트|(?:리플\s*)?삭제)$/i,
      )
      const adjust = what.match(/^(?:(흑백|선명|부드러운|비네팅|하늘\s*보정)\s*)?조정\s*레이어(?:\s*추가)?$/)
      if (adjust)
        op = {
          type: 'adjustment',
          a,
          b,
          preset:
            adjust[1] === '비네팅'
              ? 'vignette'
              : adjust[1]?.startsWith('하늘')
                ? 'sky'
                : adjust[1] === '흑백'
                  ? 'mono'
                  : adjust[1] === '선명'
                    ? 'vivid'
                    : adjust[1] === '부드러운'
                      ? 'soft'
                      : 'neutral',
        }
      else if (zone)
        op = {
          type: /들어내기|리프트/.test(zone[2]) ? 'lift' : 'ripple',
          a,
          b,
          lanes: zone[1]?.toUpperCase().split(/\s+/) as Lane[] | undefined,
        }
      else if (/^자막\s+./.test(what))
        op = { type: 'caption', a, b, text: what.replace(/^자막\s+/, '').replace(/^["“]|["”]$/g, '') }
      else throw Error('구간 뒤에 “V1 들어내기”, “리플 삭제” 또는 “자막 내용”을 입력하세요.')
    } else if (cut || s === '분할' || s === '마커') {
      const f = cut ? frame(cut[1]) : head
      if ((cut?.[2] || s) === '마커') op = { type: 'marker', frame: f }
      else {
        const c = selected && at(selected, f) ? selected : q.clips.find((x) => x.lane === 'V1' && at(x, f))
        if (!c) throw Error('분할할 위치에 영상이 없습니다.')
        op = { type: 'split', id: c.id, frame: f }
      }
    } else if (level) {
      if (!selected || ids.length !== 1) throw Error('음량을 조절할 클립 하나를 선택하세요.')
      const reset = level[2] === '초기화'
      op = {
        type: 'volume',
        id: selected.id,
        replace: reset,
        points: reset
          ? []
          : [
              {
                frame: level[1] ? frame(level[1]) : head,
                db: level[2] === '삭제' ? null : Number(level[2].replace('−', '-')),
              },
            ],
      }
    } else if (gradientAction) {
      if (!selected) throw Error('그라데이션 키를 설정할 클립을 선택하세요.')
      const mode = gradientAction[1] === '삭제' ? 'remove' : gradientAction[1] === '초기화' ? 'clear' : 'set'
      op = { type: 'grade', id: selected.id, patch: { gradient: gradientKey(selected, head, mode) } }
    } else if (gradientCommand) {
      if (!selected) throw Error('그라데이션을 적용할 영상이나 조정 레이어를 선택하세요.')
      const mode = gradientCommand[1],
        g = selected.grade?.gradient
      if (mode === '반전' && !g) throw Error('그라데이션을 먼저 적용하세요.')
      const gradient =
        mode === '반전' && g
          ? { ...g, reverse: !g.reverse }
          : mode === '선형'
            ? g?.keys
              ? { ...g, kind: 'linear' as const }
              : sky
            : mode === '방사형'
              ? g?.keys
                ? { ...g, kind: 'radial' as const }
                : vignette
              : null
      op = { type: 'grade', id: selected.id, patch: { gradient } }
    } else if (eqPreset || eqCommand) {
      if (!selected) throw Error('이퀄라이저를 설정할 클립을 먼저 고르세요.')
      const eq = eqPreset
        ? eqPresets[eqPreset]
        : eqCommand?.[1] === '초기화'
          ? neutralEQ
          : { ...(selected.eq ?? neutralEQ), bypass: eqCommand?.[1] !== '켜기' }
      op = { type: 'change', id: selected.id, patch: { eq } }
    } else if (channel) {
      if (!selected) throw Error('오디오 채널을 선택할 클립을 먼저 고르세요.')
      const m = channel[1]
      op = {
        type: 'change',
        id: selected.id,
        patch: {
          audioChannels:
            m === '원본'
              ? 'stereo'
              : m === '왼쪽'
                ? 'left'
                : m === '오른쪽'
                  ? 'right'
                  : m === '모노'
                    ? 'mono'
                    : 'swap',
        },
      }
    } else if (cross) {
      if (ids.length !== 2) throw Error('교차 페이드를 적용할 두 클립을 선택하세요.')
      const curve =
        cross[1] === '제거'
          ? 'none'
          : (crossfadeCurves.find(
              (k) => fadeNames[k].replace(' ', '') === cross[1]?.replace(/\s/g, '').toUpperCase(),
            ) ?? 'power')
      op = { type: 'audioCrossfade', ids, curve, replace: !!cross[2] }
    } else if (fade) {
      if (!selected) throw Error('음향이 있는 클립을 선택하세요.')
      const curve = fadeShapes.find(
        (key) => fadeNames[key].replace(' ', '') === fade[3]?.replace(/\s/g, '').toUpperCase(),
      )
      op = {
        type: 'fade',
        id: selected.id,
        side: fade[1] === '인' ? 'in' : 'out',
        frames: frame(fade[2]),
        ...(curve ? { curve } : {}),
      }
    } else if (motion) {
      if (!selected) throw Error('키프레임을 추가할 클립을 선택하세요.')
      const key = motion[2] === '크기' ? 'scale' : motion[2] === '회전' ? 'angle' : 'opacity'
      op = { type: 'keyframe', id: selected.id, frame: frame(motion[1]), patch: { [key]: Number(motion[3]) } }
    } else if (property) {
      const matches = property[1]
        ? q.clips.filter((c) => q.assets.find((a) => a.id === c.asset)?.name === property[1])
        : [selected]
      const c = matches[0]
      if (!c || matches.length !== 1) throw Error('대상 클립을 선택하고 파일명을 빼고 지시하세요.')
      const key = (
        {
          음량: 'gain',
          크기: 'scale',
          회전: 'angle',
          채도: 'saturation',
          노출: 'exposure',
          색온도: 'temperature',
          색조: 'tint',
          '밝은 영역': 'highlights',
          '어두운 영역': 'shadows',
          하이라이트: 'highlights',
          그림자: 'shadows',
          밝기: 'brightness',
          대비: 'contrast',
          불투명도: 'opacity',
        } as Record<string, string>
      )[property[2]]
      if (key === 'gain' && !c.sequence && !soundSource(q, c)?.hasSound)
        throw Error('소리가 있는 클립을 선택하세요.')
      if (key !== 'gain' && isAudioTrack(c.lane)) throw Error('영상 클립을 선택하세요.')
      op =
        c.motion?.length && ['scale', 'angle', 'opacity'].includes(key)
          ? { type: 'keyframe', id: c.id, frame: head, patch: { [key]: Number(property[3]) } }
          : { type: 'change', id: c.id, patch: { [key]: Number(property[3]) } }
    } else if (/^(16:9|9:16|1:1)$/.test(s)) op = { type: 'ratio', ratio: s as Project['ratio'] }
    else throw Error('해석할 수 없습니다. 아래 예시처럼 한 줄에 한 명령씩 입력하세요.')
    const preview = plan(q, [op])
    q = preview.project
    changes.push(...preview.changes)
  }
  return { project: q, changes }
}
