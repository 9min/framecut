import { id, FPS } from './primitives.ts'

export const noteKinds = ['edit', 'color', 'sound', 'caption'] as const
export type NoteKind = (typeof noteKinds)[number]
export const noteLabels: Record<NoteKind, string> = {
  edit: '편집',
  color: '색상',
  sound: '음향',
  caption: '자막',
}
export const noteLimit = 500
export const noteCount = 2000
export type NoteReply = { id: string; text: string }
export const repliesPerNote = 100
export type FrameNote = {
  id: string
  frame: number
  text: string
  kind: NoteKind
  done: boolean
  replies?: NoteReply[]
  displaced?: true
}
export type NoteEdit =
  | { type: 'addNote'; frame: number; text: string; kind?: NoteKind }
  | { type: 'editNote'; id: string; frame?: number; text?: string; kind?: NoteKind; done?: boolean }
  | { type: 'removeNote'; id: string }
  | { type: 'replyNote'; id: string; text: string }
  | { type: 'editReply'; id: string; replyId: string; text: string }
  | { type: 'removeReply'; id: string; replyId: string }

function checkNote(n: FrameNote) {
  if (
    !n ||
    typeof n.id !== 'string' ||
    !n.id.trim() ||
    n.id.length > 128 ||
    !Number.isSafeInteger(n.frame) ||
    n.frame < 0 ||
    n.frame > FPS * 86400 ||
    typeof n.text !== 'string' ||
    !n.text.trim() ||
    n.text.length > noteLimit ||
    !noteKinds.includes(n.kind) ||
    typeof n.done !== 'boolean' ||
    (n.displaced !== undefined && n.displaced !== true)
  )
    throw Error('검토 메모의 시점, 분류와 내용을 확인하세요.')
}

// Validation is shared by project restore, MCP and manual edits. A trim can
// leave valid notes after the new end. Retain those for explicit relocation.
export function checkNotes(notes?: FrameNote[]) {
  if (notes === undefined) return
  if (!Array.isArray(notes) || notes.length > noteCount)
    throw Error('한 시퀀스에 검토 메모를 최대 ' + noteCount + '개까지 둘 수 있습니다.')
  const ids = new Set<string>()
  let replies = 0
  let last = -1
  for (const n of notes) {
    checkNote(n)
    if (ids.has(n.id) || n.frame < last) throw Error('검토 메모의 순서와 ID를 확인하세요.')
    ids.add(n.id)
    if (n.replies !== undefined) {
      if (
        !Array.isArray(n.replies) ||
        n.replies.length > repliesPerNote ||
        (replies += n.replies.length) > noteCount
      )
        throw Error('메모당 최대 100개, 시퀀스당 최대 2,000개의 답글을 남길 수 있습니다.')
      for (const r of n.replies) {
        if (
          !r ||
          typeof r.id !== 'string' ||
          !r.id.trim() ||
          r.id.length > 128 ||
          ids.has(r.id) ||
          typeof r.text !== 'string' ||
          !r.text.trim() ||
          r.text.length > noteLimit
        )
          throw Error('검토 메모의 답글과 ID를 확인하세요.')
        ids.add(r.id)
      }
    }
    last = n.frame
  }
}

export function changeNotes(notes: FrameNote[] = [], op: NoteEdit, frames: number) {
  if (
    'frame' in op &&
    op.frame !== undefined &&
    (!Number.isInteger(op.frame) || op.frame < 0 || op.frame >= frames)
  )
    throw Error('시퀀스 안의 프레임에 메모를 남기세요.')
  let result: FrameNote[]
  if (op.type === 'addNote') {
    result = [
      ...notes,
      { id: id(), frame: op.frame, text: op.text.trim(), kind: op.kind ?? 'edit', done: false },
    ]
  } else {
    const index = notes.findIndex((n) => n.id === op.id)
    if (index < 0) throw Error('수정할 검토 메모를 찾지 못했습니다.')
    if (op.type === 'removeNote') return notes.filter((n) => n.id !== op.id)
    if (op.type !== 'editNote') {
      const before = notes[index]
      const replies = before.replies?.slice() ?? []
      if (op.type === 'replyNote') replies.push({ id: id(), text: op.text.trim() })
      else {
        const at = replies.findIndex((r) => r.id === op.replyId)
        if (at === -1) throw Error('이 메모에서 답글을 찾지 못했습니다.')
        if (op.type === 'removeReply') replies.splice(at, 1)
        else replies[at] = { ...replies[at], text: op.text.trim() }
      }
      const next = { ...before }
      if (replies.length) next.replies = replies
      else delete next.replies
      result = notes.with(index, next)
      checkNotes(result)
      return result
    }
    if (op.text === undefined && op.kind === undefined && op.frame === undefined && op.done === undefined)
      throw Error('메모의 변경 사항을 선택하세요.')
    const before = notes[index]
    const next = { ...before }
    if (op.text !== undefined) next.text = op.text.trim()
    if (op.kind !== undefined) next.kind = op.kind
    if (op.done !== undefined) next.done = op.done
    if (op.frame !== undefined) {
      next.frame = op.frame
      delete next.displaced
    }
    result = notes.with(index, next)
  }
  result.sort((a, b) => a.frame - b.frame)
  checkNotes(result)
  return result
}

// Carry sequence notes with a ripple. Keep feedback from removed footage at
// the edit point, flagged for review, even if that point is now at the end.
export function rippleNotes(notes: FrameNote[], a: number, b: number) {
  return notes.map((n): FrameNote =>
    n.frame < a ? n : n.frame < b ? { ...n, frame: a, displaced: true } : { ...n, frame: n.frame - (b - a) },
  )
}

export function noteIndex(notes: FrameNote[], frame: number) {
  let lo = 0,
    hi = notes.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (notes[m].frame < frame) lo = m + 1
    else hi = m
  }
  return lo
}
