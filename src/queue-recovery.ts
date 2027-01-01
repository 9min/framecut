import { renders, type Info } from './render-queue.ts'
import { studioDatabase } from './store.ts'
import { recipe, readRecipe } from './queue-recipe.ts'

type Row = { key: string; owner: string; time: number; order: number; info: Info }
type Snapshot = { items: Row[]; saving: boolean; busy?: string; warning?: string; error?: string }
let state: Snapshot = { items: [], saving: false }
const listeners = new Set<() => void>()
const get = () => state
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function publish(patch: Partial<Snapshot>) {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}
const prefix = 'render-info:'
const inputKey = (key: string) => 'render-input:' + key
const lockKey = (owner: string) => 'framecut-queue:' + owner
const owner = crypto.randomUUID()
let writing = Promise.resolve()
let stored: Row[] = []
let order = ''
let transfer: Row | undefined
let installed = false
let locked: Promise<void> | undefined
let release: (() => void) | undefined

// Keep active tabs out of the recovery list. A closed tab automatically
// releases its lock, even when it was terminated during a render.
function hold() {
  return (locked ??= new Promise<void>((ready, reject) => {
    navigator.locks
      .request(
        lockKey(owner),
        () =>
          new Promise<void>((done) => {
            release = done
            ready()
          }),
      )
      .catch(reject)
  }))
}

async function refresh() {
  try {
    const db = await studioDatabase()
    const [all, locks] = await Promise.all([
      db.getAll('data', IDBKeyRange.bound(prefix, prefix + '\uffff')) as Promise<Row[]>,
      navigator.locks.query(),
    ])
    const live = new Set(locks.held?.map((item) => item.name))
    publish({
      items: all
        .filter((item) => item.owner !== owner && !live.has(lockKey(item.owner)))
        .sort((a, b) => (a.owner === b.owner ? a.order - b.order : b.time - a.time)),
    })
  } catch {
    publish({ warning: '이 브라우저에서 출력 작업 복구 목록을 읽을 수 없습니다.' })
  }
}

// Persist each immutable recipe once. Percent updates and playback holds
// must not clone any timelines or write to IndexedDB.
function changed() {
  const jobs = renders
    .get()
    .jobs.filter(
      (j) => j.status === 'waiting' || j.status === 'rendering' || (j.status === 'ready' && !j.downloaded),
    )
  const sequence = jobs.map((j) => j.id).join(',')
  if (order === sequence) return
  order = sequence
  const old = transfer
  transfer = undefined
  const time = Date.now()
  const next = jobs.map(({ id, name, mime, summary, estimate, revision }, i) => ({
    row: { key: owner + '-' + id, owner, order: i, time, info: { name, mime, summary, estimate, revision } },
    request: renders.request(id),
  }))
  publish({ saving: true })
  const save = async () => {
    if (next.length) await hold()
    const db = await studioDatabase()
    if (next.some(({ row, request }) => !request && !stored.some((x) => x.key === row.key)))
      throw Error('출력 작업을 다시 추가하세요.')
    const tx = db.transaction('data', 'readwrite')
    const keep = new Set(next.map((x) => x.row.key))
    const deletes = stored.filter((x) => !keep.has(x.key))
    if (old) deletes.push(old)
    try {
      const ops = []
      for (const row of deletes)
        ops.push(tx.store.delete(prefix + row.key), tx.store.delete(inputKey(row.key)))
      for (const { row, request } of next) {
        const exists = stored.some((x) => x.key === row.key)
        if (!exists && request) {
          ops.push(tx.store.put(recipe(request, row.info), inputKey(row.key)))
        }
        ops.push(tx.store.put(row, prefix + row.key))
      }
      await Promise.all([...ops, tx.done])
      stored = next.map((n) => n.row)
      if (order === sequence) publish({ warning: undefined })
    } catch (e) {
      try {
        tx.abort()
      } catch {}
      await tx.done.catch(() => {})
      throw e
    }
  }
  const task = writing
    .then(save)
    .catch(() => {
      publish({ warning: '대기열 복구 정보를 저장하지 못했습니다. 탭을 닫기 전에 출력 파일을 저장하세요.' })
    })
    .finally(() => {
      if (writing === task) {
        if (!next.length) {
          release?.()
          release = locked = undefined
        }
        publish({ saving: false })
      }
    })
  writing = task
}

function start() {
  if (installed) return
  installed = true
  renders.subscribe(changed)
  changed()
  void refresh()
}

async function take(row: Row, discard = false) {
  if (state.busy) return
  publish({ busy: row.key, error: undefined })
  try {
    await navigator.locks.request(lockKey(row.owner), { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error('다른 탭에서 작업을 사용 중입니다.')
      const db = await studioDatabase()
      const saved: Row | undefined = await db.get('data', prefix + row.key)
      if (saved?.owner !== row.owner) throw Error('다른 탭에서 이미 처리한 작업입니다.')
      if (discard) {
        const tx = db.transaction('data', 'readwrite')
        await Promise.all([tx.store.delete(prefix + row.key), tx.store.delete(inputKey(row.key)), tx.done])
        return
      }
      const request = await db.get('data', inputKey(row.key))
      const { input, info } = await readRecipe(request, (key) => db.get('files', key))
      // Insert paused. The same transaction moves the original checkpoint
      // into this tab. A storage failure leaves the old copy recoverable.
      transfer = row
      try {
        renders.add(input, info, true)
        await writing
      } finally {
        transfer = undefined
      }
    })
  } catch (e) {
    publish({ error: e instanceof Error ? e.message : '이전 작업을 복구하지 못했습니다.' })
  } finally {
    await refresh()
    publish({ busy: undefined })
  }
}
export const journal = { get, subscribe, start, refresh, take }
