import type { Project, Clip } from './model.ts'
import { copyName, copySequence, rootProject, type Sequence } from './sequences.ts'

export type ManageSequence = {
  type: 'manageSequence'
  sequence: string
  action: 'rename' | 'duplicate' | 'deleteUnused'
  name?: string
}
type Parent = { id: string; name: string; count: number; locked: string }
type Row = { sequence: Sequence; parents: Parent[]; count: number; locked: string; open: boolean }

export function catalog(p: Project) {
  const root = rootProject(p)
  const open = new Set(p.focus?.path.map((x) => x.seq))
  const rows = new Map<string, Row>()
  for (const sequence of root.sequences ?? [])
    rows.set(sequence.id, { sequence, parents: [], count: 0, locked: '', open: open.has(sequence.id) })
  for (const parent of [root, ...(root.sequences ?? [])]) {
    const usage = new Map<string, Parent>()
    for (const c of parent.clips) {
      if (!c.sequence) continue
      const row = rows.get(c.sequence)
      if (!row) continue
      let entry = usage.get(c.sequence)
      if (!entry) {
        entry = { id: parent.id, name: 'name' in parent ? parent.name : '메인', count: 0, locked: '' }
        row.parents.push(entry)
        usage.set(c.sequence, entry)
      }
      entry.count++
      row.count++
      if (parent.locks[c.lane]) {
        entry.locked ||= c.lane
        row.locked ||= entry.name + ' · ' + entry.locked
      }
    }
  }
  return { rows, root }
}

export function manageSequence(p: Project, op: ManageSequence) {
  const { rows, root } = catalog(p)
  const row = rows.get(op.sequence)
  if (!row) throw Error('시퀀스를 찾지 못했습니다.')
  const source = row.sequence
  const registry = new Map([...rows.values()].map((x) => [x.sequence.id, x.sequence]))
  const used = new Set([...registry.values()].map((x) => x.name))
  const base = { source, count: row.count }
  if (op.action === 'deleteUnused') {
    if (op.name !== undefined) throw Error('제거할 시퀀스 ID만 지정하세요.')
    if (row.count || row.open) throw Error('다른 타임라인에 놓였거나 열려 있는 시퀀스입니다.')
    const sequences = root.sequences!.filter((s) => s.id !== source.id)
    return { ...base, project: { ...p, sequences }, name: source.name, copied: 0 }
  }
  if (op.action !== 'duplicate' && op.action !== 'rename') throw Error('시퀀스 관리 방법을 확인하세요.')
  const name =
    op.action === 'duplicate' && op.name === undefined
      ? copyName(used, source.name)
      : typeof op.name === 'string'
        ? op.name.trim()
        : ''
  if (!name || name.length > 80 || /[\r\n]/.test(name))
    throw Error('시퀀스 이름은 한 줄로 1~80자까지 입력하세요.')
  if ([...used].some((n) => n.normalize('NFC') === name.normalize('NFC')))
    throw Error('사용 중인 시퀀스 이름입니다.')
  if (op.action === 'duplicate') {
    const { copies } = copySequence(source, name, used, registry)
    return {
      ...base,
      name,
      copied: copies.size,
      project: { ...p, sequences: [...registry.values(), ...copies.values()] },
    }
  }
  if (row.locked) throw Error(row.locked + ' 트랙 잠금을 먼저 해제하세요.')
  // A manually labeled instance keeps its own label. Rename only references
  // still displaying the previous source name, even while inside a nested path.
  const refresh = (clips: Clip[]) =>
    clips.some((c) => c.sequence === source.id && c.text === source.name)
      ? clips.map((c) => (c.sequence === source.id && c.text === source.name ? { ...c, text: name } : c))
      : clips
  const sequences = root.sequences!.map((s) => {
    const clips = refresh(s.clips)
    if (s.id === source.id) return { ...s, name, clips }
    return clips === s.clips ? s : { ...s, clips }
  })
  const focus = p.focus && { ...p.focus, root: { ...p.focus.root, clips: refresh(root.clips) } }
  const project = { ...p, clips: refresh(p.clips), sequences, focus }
  return { ...base, name, copied: 0, project }
}
