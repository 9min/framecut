import { tc } from './model.ts'
import { noteLabels, type FrameNote } from './notes.ts'

// Keep Unicode and embedded quotes/newlines. Do not let imported or pasted
// feedback start a spreadsheet formula, even with leading whitespace.
function cell(value: string) {
  const text = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value
  return '"' + text.replaceAll('"', '""') + '"'
}
export function noteSheet(notes: FrameNote[], frames: number) {
  const threads = notes.some((n) => n.replies?.length)
  const rows = [
    ['타임코드', '프레임 (30fps)', '분류', '상태', '위치 확인', '검토 메모', ...(threads ? ['답글'] : [])],
    ...notes.map((n) => [
      tc(n.frame),
      String(n.frame),
      noteLabels[n.kind],
      n.done ? '해결' : '미해결',
      n.frame >= frames ? '시퀀스 밖' : n.displaced ? '리플 편집점' : '',
      n.text,
      ...(threads ? [n.replies?.map((r, i) => i + 1 + '. ' + r.text).join('\n') ?? ''] : []),
    ]),
  ]
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
