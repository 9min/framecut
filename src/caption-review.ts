import { FPS, stop, type Clip, type Project } from './model.ts'
import { layout, textRows, type TextLane } from './tracks.ts'

export const profiles = {
  korean: { label: '한국어', width: 16, cps: 12, weighted: true },
  children: { label: '한국어 · 어린이', width: 16, cps: 9, weighted: true },
  plain: { label: '일반', width: 42, cps: 20, weighted: false },
}
export type Profile = keyof typeof profiles
export type Rules = { profile: Profile; minGap: number; maxCps?: number; maxWidth?: number }
export const issues = {
  empty: '빈 자막',
  width: '한 줄 길이',
  speed: '읽기 속도',
  lines: '줄 수',
  gap: '앞 자막과 간격',
}
export type Issue = keyof typeof issues
const half = /^[\p{Script=Latin}\p{P}\s0-9]/u
const ordinary = /^[\x20-\x7e가-힣]*$/
let splitter: Intl.Segmenter | undefined
function units(line: string, weighted: boolean) {
  const simple = ordinary.test(line)
  if (simple) {
    if (!weighted) return line.length
    let size = 0
    for (let i = 0; i < line.length; i++) size += line.charCodeAt(i) >= 0xac00 ? 1 : 0.5
    return size
  }
  let n = 0
  splitter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (const { segment } of splitter.segment(line)) n += weighted && half.test(segment) ? 0.5 : 1
  return n
}

// Replace one existing space only. Preserve all spoken words, punctuation, timing and authored breaks.
function breakAtSpace(line: string, weight: boolean, max: number, width: number) {
  if (width > 2 * max + (weight ? 0.5 : 1)) return
  let best = -1,
    score = Infinity
  for (let i = 1; i < line.length - 1; i++) {
    if (line[i] !== ' ' || /\s/u.test(line[i - 1]) || /\s/u.test(line[i + 1])) continue
    const left = units(line.slice(0, i), weight),
      right = width - left - (weight ? 0.5 : 1)
    if (Math.max(left, right) > max) continue
    if (Math.abs(left - right) < score) {
      score = Math.abs(left - right)
      best = i
    }
  }
  return best < 0 ? undefined : line.slice(0, best) + '\n' + line.slice(best + 1)
}

export function audit(p: Project, lane: TextLane, rules: Rules) {
  if (!textRows(layout(p)).includes(lane)) throw Error(lane + ' 자막 트랙을 찾을 수 없습니다.')
  const preset = profiles[rules.profile]
  const width = rules.maxWidth ?? preset.width
  const cps = rules.maxCps ?? preset.cps
  const clips = p.clips.filter((c) => c.lane === lane && !c.disabled).sort((a, b) => a.start - b.start)
  const counts = { empty: 0, lines: 0, speed: 0, width: 0, gap: 0 }
  type Problem = {
    clip: Clip
    codes: Issue[]
    speed: number
    longest: number
    lines: number
    gap?: number
    suggestion?: string
  }
  const problems: Problem[] = []
  for (const [n, clip] of clips.entries()) {
    const lines = clip.text.split(/\r\n?|\n/)
    const lengths = lines.map((s) => units(s, preset.weighted))
    const longest = lengths.reduce((a, b) => Math.max(a, b), 0)
    const speed = (lengths.reduce((a, b) => a + b, 0) * FPS) / clip.len
    const gap = n ? clip.start - stop(clips[n - 1]) : undefined
    const codes: Issue[] = []
    if (!clip.text.trim()) codes.push('empty')
    if (longest > width) codes.push('width')
    if (speed > cps) codes.push('speed')
    if (lines.length > 2) codes.push('lines')
    if (gap !== undefined && gap < rules.minGap) codes.push('gap')
    if (!codes.length) continue
    for (const code of codes) counts[code]++
    const suggestion =
      longest > width && lines.length === 1
        ? breakAtSpace(clip.text, preset.weighted, width, longest)
        : undefined
    problems.push({ clip, codes, speed, longest, lines: lines.length, gap, suggestion })
  }
  return { lane, limits: { width, cps, gap: rules.minGap, lines: 2 }, total: clips.length, counts, problems }
}

export function reviewPage(p: Project, lane: TextLane, rules: Rules, offset = 0) {
  const { problems, ...result } = audit(p, lane, rules)
  const rows = problems.slice(offset, offset + 50).map(({ clip, speed, ...row }) => ({
    id: clip.id,
    a: clip.start,
    b: stop(clip),
    cps: Math.round(speed * 100) / 100,
    ...row,
  }))
  return {
    ...result,
    profile: rules.profile,
    flagged: problems.length,
    offset,
    rows,
    next: offset + rows.length < problems.length ? offset + rows.length : undefined,
  }
}
