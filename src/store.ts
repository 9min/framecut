import { reconnectExits } from './transitions.ts'
import { selected, trackSelection, type TrackSelection } from './selection.ts'
import { openDB } from 'idb'
import { type Project, blank, validate, demo, duration, edit, type Action } from './model.ts'
import type { Sources } from './media.ts'
import { sequenceView } from './sequences.ts'
import peaks from './peaks.json'
const db = openDB('framecut-studio', 1, {
  upgrade(d) {
    d.createObjectStore('data')
    d.createObjectStore('files')
  },
})
export const studioDatabase = () => db
type Snapshot = { project: Project; head: number; selection: string; picked?: string[]; revision: number }
export const initial = (): Snapshot => {
  const p = demo(peaks)
  return { project: p, head: 54, selection: p.clips[0].id, revision: 0 }
}
export class MissingMedia extends Error {
  missing: Project['assets']
  id: string
  title: string
  revision: number
  constructor(s: Snapshot, missing: Project['assets']) {
    super('저장된 원본을 찾을 수 없습니다 · ' + missing[0].name)
    this.missing = missing
    this.id = s.project.id
    this.title = s.project.title
    this.revision = s.revision
  }
}

export const getFiles = async (s: Snapshot) => {
  validate(s.project)
  const files: Sources = {}
  const d = await db
  await Promise.all(
    s.project.assets
      .filter((a) => !a.url)
      .map(async (a) => {
        const f = await d.get('files', a.id)
        if (f) files[a.id] = f
      }),
  )
  const missing = s.project.assets.filter((a) => !a.url && !files[a.id])
  if (missing.length) throw new MissingMedia(s, missing)
  return files
}

// Repair only absent originals. add() and a single transaction prevent a
// concurrent repair from being overwritten or a partial batch from sticking.
export async function restoreMedia(request: MissingMedia, links: Map<string, File>) {
  const d = await db
  const tx = d.transaction(['files', 'data'], 'readwrite')
  try {
    const data = tx.objectStore('data')
    const active: Snapshot | undefined = await data.get('active')
    const target: Snapshot | undefined =
      active?.project.id === request.id ? active : await data.get(projectKey(request.id))
    if (!target || target.revision !== request.revision || target.project.id !== request.id)
      throw Error('다른 탭에서 편집본이 바뀌었습니다. 프로젝트를 다시 여세요.')
    for (const asset of request.missing) {
      const file = links.get(asset.id)
      if (!file) throw Error(asset.name + ' 원본을 선택하세요.')
      await tx.objectStore('files').add(file, asset.id)
    }
    await tx.done
  } catch (e) {
    try {
      tx.abort()
    } catch {
      /* transaction already closed */
    }
    await tx.done.catch(() => {})
    if (e instanceof DOMException && e.name === 'ConstraintError')
      throw Error('이미 연결된 원본이 있습니다. 프로젝트를 다시 여세요.')
    throw e
  }
}
export async function restore(preload?: (assets: Project['assets']) => void) {
  const d = await db
  const s: Snapshot | undefined = await d.get('data', 'active')
  if (!s) return { ...initial(), files: {} as Sources }
  preload?.(s.project.assets)
  return { ...s, files: await getFiles(s), project: reconnectExits(s.project) }
}
function summary(s: Snapshot) {
  const { project: p, revision } = s
  return { id: p.id, title: p.title, revision, frames: duration(p), ratio: p.ratio }
}
export type ProjectInfo = ReturnType<typeof summary>
const projectKey = (id: string) => 'project:' + id
const infoKey = (id: string) => 'info:' + id
const prefix = (name: string) => IDBKeyRange.bound(name, name + '\uffff')

// Recent projects use small records. Migrate pre-index projects one at a time,
// without keeping every timeline, keyframe, waveform and transcript in memory.
export async function savedProjects() {
  const d = await db
  const tx = d.transaction('data')
  const [keys, values] = await Promise.all([
    tx.store.getAllKeys(prefix('project:')),
    tx.store.getAll(prefix('info:')) as Promise<ProjectInfo[]>,
  ])
  const info = new Map(values.map((row) => [row.id, row]))
  const result: ProjectInfo[] = []
  for (const key of keys) {
    const id = String(key).slice('project:'.length)
    let item = info.get(id)
    if (!item) {
      const fill = d.transaction('data', 'readwrite')
      const s: Snapshot | undefined = await fill.store.get(key)
      if (s) {
        item = summary(s)
        try {
          await fill.store.put(item, infoKey(id))
          await fill.done
        } catch {
          // Listing and backups must stay available even when the quota is exhausted.
          await fill.done.catch(() => {})
        }
      }
    }
    if (item) result.push(item)
  }
  return result.sort((a, b) => b.revision - a.revision)
}

// A fresh timeline is allowed only after confirming the original edit is in
// Recent projects. save() also checks for changes to the active tab.
export async function startSeparate(request: MissingMedia) {
  const d = await db
  const saved: Snapshot | undefined = await d.get('data', projectKey(request.id))
  if (!saved || saved.revision !== request.revision || saved.project.id !== request.id)
    throw Error('기존 편집본이 보존되는지 확인할 수 없습니다. 원본을 먼저 연결하세요.')
  await save(
    { project: blank(), revision: request.revision + 1, head: 0, selection: '' },
    {},
    request.revision,
  )
}

export async function savedProject(item: ProjectInfo) {
  const d = await db
  const found: Snapshot | undefined = await d.get('data', projectKey(item.id))
  if (!found || found.revision !== item.revision || found.project.id !== item.id)
    throw Error('다른 탭에서 편집본이 변경됐습니다. 최근 프로젝트를 다시 여세요.')
  const files = await getFiles(found)
  return { ...found, project: reconnectExits(found.project), files, stored: true }
}

export async function save(snapshot: Snapshot, files: Sources, baseRevision = snapshot.revision - 1) {
  const d = await db
  const tx = d.transaction(['data', 'files'], 'readwrite')
  const store = tx.objectStore('data')
  try {
    const latest: Snapshot | undefined = await store.get('active')
    if ((latest?.revision || 0) !== baseRevision) {
      throw Error('다른 탭에서 저장했습니다. 이 탭의 작업을 백업한 뒤 새로고침하세요.')
    }
    for (const [key, value] of Object.entries(files)) await tx.objectStore('files').put(value, key)
    if (latest) await store.put(latest, 'previous')
    await Promise.all([
      store.put(snapshot, 'active'),
      store.put(snapshot, projectKey(snapshot.project.id)),
      store.put(summary(snapshot), infoKey(snapshot.project.id)),
    ])
    await tx.done
  } catch (error) {
    // A quota failure may already have aborted this transaction.
    try {
      tx.abort()
    } catch {
      /* already closed */
    }
    await tx.done.catch(() => {})
    throw error
  }
}
export class Session {
  state: Snapshot
  past: Snapshot[] = []
  future: Snapshot[] = []
  files: Sources
  notify = () => {}
  status = '저장됨'
  // Finishing a disk write only updates the badge and recovery action.
  // Publishing it as an edit also re-renders the entire timeline and inspector.
  private saveListeners = new Set<() => void>()
  readStatus = () => this.status
  subscribeSave = (listener: () => void) => {
    this.saveListeners.add(listener)
    return () => {
      this.saveListeners.delete(listener)
    }
  }
  private publishStatus(status: string) {
    if (this.status === status) return
    this.status = status
    for (const listener of this.saveListeners) listener()
  }
  async saved() {
    await this.tail
    if (this.status.startsWith('저장 실패')) throw Error(this.status)
  }
  // A rejected edit still advances the in-memory revision. Compare to the last
  // durable save, never to the local edit counter, to prevent stale tab writes.
  private tail = Promise.resolve()
  private persisted: number
  private unsavedFiles: Sources = {}
  constructor(s: Snapshot, files: Sources) {
    this.state = s
    this.persisted = s.revision
    this.files = files
  }
  get picked() {
    return this.state.picked ?? (this.state.selection ? [this.state.selection] : [])
  }
  pick(input: string[] | TrackSelection) {
    const { project, head } = this.state
    const { keys: picked, frame } = Array.isArray(input)
      ? { keys: selected(project, input), frame: head }
      : trackSelection(project, input, head)
    this.state = { ...this.state, picked, selection: picked[0] || '' }
    return frame
  }
  setView(head: number, selection?: string) {
    this.state = { ...this.state, head }
    if (selection !== undefined) this.pick(selection ? [selection] : [])
  }
  commit(
    project: Project,
    selection?: string,
    head?: number,
    files: Sources = {},
    remember = true,
    pick?: string[],
  ) {
    const prev = this.state
    const moved =
      remember && selection === undefined && head === undefined && !pick
        ? sequenceView(prev.project, project, prev.head)
        : undefined
    selection ??= moved?.selection ?? prev.selection
    head ??= moved?.head ?? prev.head
    if (remember) {
      this.past.push(prev)
      this.future = []
      if (this.past.length > 100) this.past.shift()
    }
    const picked = selected(
      project,
      pick ??
        (selection === prev.selection && project.id === prev.project.id
          ? this.picked
          : selection
            ? [selection]
            : []),
    )
    const next = {
      project,
      picked,
      selection: picked[0] || '',
      head: Math.min(head, duration(project)),
      revision: prev.revision + 1,
    }
    this.state = next
    this.publishStatus('저장 중')
    Object.assign(this.files, files)
    this.tail = this.tail
      .then(async () => {
        Object.assign(this.unsavedFiles, files)
        await save(next, this.unsavedFiles, this.persisted)
        this.persisted = next.revision
        this.unsavedFiles = {}
        if (next.revision === this.state.revision) {
          this.publishStatus('저장됨')
          // Only release source references after every queued write has succeeded.
          // An undo crossing a media boundary reopens the immutable blobs by ID.
          const active = new Set(next.project.assets.map((a) => a.id))
          for (const key of Object.keys(this.files)) if (!active.has(key)) delete this.files[key]
        }
      })
      .catch((e) => {
        this.publishStatus('저장 실패 · ' + String(e))
      })
    this.notify()
  }
  act(action: Action, selection?: string, head?: number, files?: Sources) {
    this.commit(edit(this.state.project, action), selection, head, files)
  }
  async history(back = true, keepHead = false) {
    const [read, write] = back ? [this.past, this.future] : [this.future, this.past]
    const last = read.at(-1)
    if (last) {
      if (last.project.assets.some((a) => !a.url && !this.files[a.id])) {
        const revision = this.state.revision
        const files = await getFiles(last)
        if (revision !== this.state.revision || read.at(-1) !== last)
          throw Error('미디어를 여는 동안 편집 상태가 바뀌었습니다.')
        Object.assign(this.files, files)
      }
      read.pop()
      write.push(this.state)
      this.commit(
        last.project,
        last.selection,
        keepHead ? this.state.head : last.head,
        {},
        false,
        last.picked,
      )
    }
  }
}
