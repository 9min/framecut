import type { TextLane } from './tracks.ts'
import { clip, FPS, stop, type Clip } from './model.ts'
function toFrame(time: string) {
  const m = time.match(/^(?:(\d{1,4}):)?(\d{2}):(\d{2})[,.](\d{3})$/)
  if (!m || +m[2] > 59 || +m[3] > 59) throw Error('잘못된 자막 시간 · ' + time)
  const t = ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4])
  return Math.round((t * FPS) / 1000)
}
function stamp(f: number, vtt: boolean) {
  const n = Math.round((f * 1000) / FPS)
  const pad = (n: number, d = 2) => String(n).padStart(d, '0')
  return (
    pad(Math.floor(n / 3600000)) +
    ':' +
    pad(Math.floor(n / 60000) % 60) +
    ':' +
    pad(Math.floor(n / 1000) % 60) +
    (vtt ? '.' : ',') +
    pad(n % 1000, 3)
  )
}
export function parseCaptions(input: string, lane: TextLane = 'T1') {
  const normalized = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  const spans: Clip[] = []
  for (const block of normalized.split(/\n[ \t]*\n+/)) {
    const lines = block.split('\n')
    if (/^(WEBVTT|STYLE|REGION|NOTE)(?:\s|$)/.test(lines[0])) continue
    const i = lines[0].includes('-->') ? 0 : 1
    const m = lines[i]?.trim().match(/^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/)
    if (!m) throw Error(spans.length + 1 + '번째 자막의 시간을 읽지 못했습니다.')
    const start = toFrame(m[1]),
      len = toFrame(m[2]) - start
    const text = lines
      .slice(i + 1)
      .join('\n')
      .replace(/<\/?(?:b|i|u|c|v|lang)(?:\s[^>]*)?>/gi, '')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')
      .trim()
    if (!text || len < 1) throw Error('내용 또는 길이가 없는 자막 · ' + m[1])
    spans.push({ ...clip(undefined, start, lane), text, len })
  }
  if (!spans.length) throw Error('자막을 찾을 수 없습니다.')
  return spans
}
export function serializeCaptions(clips: Clip[], format: 'vtt' | 'srt', lane: TextLane = 'T1') {
  const vtt = format === 'vtt'
  const cues = clips.filter((c) => !c.disabled && c.lane === lane).sort((a, b) => a.start - b.start)
  if (!cues.length) throw Error('타임라인에 자막이 없습니다.')
  return (
    (vtt ? 'WEBVTT\n\n' : '\uFEFF') +
    cues
      .map((c, i) => {
        const text = c.text
          .trim()
          .replace(/\n\s*\n/g, '\n')
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
        if (!text) throw Error(i + 1 + '번째 자막이 비어 있습니다.')
        return (
          (vtt ? '' : i + 1 + '\n') + stamp(c.start, vtt) + ' --> ' + stamp(stop(c), vtt) + '\n' + text + '\n'
        )
      })
      .join('\n')
  )
}
