import { useEffect, useRef, useState } from 'react'
import { Gauge } from 'lucide-react'
import { Bank } from './media.ts'
import type { Asset } from './model.ts'
import type { Monitor } from './playback.ts'
const filename = (a: Asset) => a.id + '.mp4'
const eligible = (a: Asset) => a.kind === 'video' && Math.max(a.width, a.height) > 960
const directory = async (create = true) =>
  (await navigator.storage.getDirectory()).getDirectoryHandle('framecut-proxy-v1', { create })
async function list(assets: Asset[]) {
  const candidates = assets.filter(eligible)
  if (!candidates.length || !navigator.storage?.getDirectory) return {}
  const dir = await directory(false)
  const found = await Promise.all(
    candidates.map(async (a) => {
      try {
        const f = await (await dir.getFileHandle(filename(a))).getFile()
        return f.size ? ([a.id, f] as const) : undefined
      } catch {
        return
      }
    }),
  )
  return Object.fromEntries(found.filter((x) => x !== undefined))
}
let initial: { assets: Asset[]; lookup: ReturnType<typeof list> } | undefined
// Read cached previews concurrently with the project blobs. Only the
// matching asset list can consume this result, and exports never use it.
export function preloadProxies(assets: Asset[]) {
  if (assets.some((a) => eligible(a) && !a.url)) initial = { assets, lookup: list(assets).catch(() => ({})) }
}
export function useProxies(
  engine: Monitor,
  assets: Asset[],
  refresh: () => void,
  notice: (s: string) => void,
) {
  const [enabled, enable] = useState(true)
  const [progress, update] = useState<{ id: string; value: number }>()
  const [epoch, bump] = useState(0)
  const [error, warn] = useState('')
  const job = useRef<Worker | null>(null)
  const [cache] = useState(() => ({ current: new Bank(), initial: true, enabled: true }))
  const [, repaint] = useState(0)
  const sourceKey = assets
    .filter(eligible)
    .map((a) => a.id)
    .join(',')
  const refreshFrame = useRef(refresh)
  refreshFrame.current = refresh
  useEffect(() => {
    let ended = false
    const wait = cache.initial && assets.some((a) => eligible(a) && !a.url)
    cache.initial = false
    let late = false
    async function load() {
      const lookup = initial?.assets === assets ? initial.lookup : list(assets)
      initial = undefined
      const next = await lookup
      if (ended) return
      if (!Object.keys(next).length && !Object.keys(cache.current.files).length) return
      const previous = cache.current
      const bank = (cache.current = new Bank())
      bank.files = next
      engine.bank.proxy = cache.enabled ? bank : undefined
      if (!engine.running) {
        previous.dispose()
        if (!wait || late) refreshFrame.current()
      } else engine.bank.retired.push(previous)
      repaint((n) => n + 1)
    }
    const read = load().catch(() => {})
    // The first seek can otherwise start a full-size long-GOP decoder before
    // OPFS answers. Give local sources a bounded head start. A late answer
    // refreshes the preview, and never blocks original playback indefinitely.
    let release: (() => void) | undefined
    if (wait) {
      let finish!: () => void
      const ready = new Promise<void>((resolve) => {
        finish = resolve
      })
      engine.bank.previewReady = ready
      const timer = window.setTimeout(() => {
        late = true
        release?.()
      }, 150)
      release = () => {
        window.clearTimeout(timer)
        if (engine.bank.previewReady === ready) engine.bank.previewReady = undefined
        finish()
      }
      void read.then(release)
    }
    return () => {
      ended = true
      release?.()
    }
  }, [sourceKey, epoch])
  useEffect(
    () => () => {
      job.current?.terminate()
      cache.current.dispose()
    },
    [],
  )
  function cancel() {
    job.current?.terminate()
    job.current = null
    update(undefined)
  }
  async function start(asset: Asset) {
    if (job.current) return
    warn('')
    const worker = (job.current = new Worker(new URL('./proxy.worker.ts', import.meta.url), {
      type: 'module',
    }))
    update({ id: asset.id, value: 0 })
    function fail(error: string) {
      cancel()
      warn(error)
      notice(error)
    }
    worker.onerror = (e) => fail(e.message || '프록시를 만들 수 없습니다.')
    worker.onmessage = ({ data }) => {
      if (job.current !== worker) return
      if (data.error) return fail(data.error)
      if (data.done) {
        cancel()
        cache.enabled = true
        enable(true)
        bump((n) => n + 1)
        notice('프록시를 만들었습니다 · ' + asset.name)
      } else update({ id: asset.id, value: data.progress })
    }
    try {
      const handle = await (await directory()).getFileHandle(filename(asset), { create: true })
      if (job.current === worker) worker.postMessage({ asset, original: engine.bank.files[asset.id], handle })
    } catch (e) {
      if (job.current === worker) fail('임시 저장 공간을 확인하세요. ' + String(e))
    }
  }
  async function remove(asset: Asset) {
    try {
      await (await directory()).removeEntry(filename(asset))
      bump((n) => n + 1)
    } catch (e) {
      warn('프록시 삭제 실패 · ' + String(e))
    }
  }
  const active = assets.some((a) => cache.current.files[a.id])
  return {
    control: active ? (
      <button
        className={'toggle-proxy ' + (enabled ? 'using' : '')}
        aria-label={enabled ? '프록시 사용 중' : '원본 사용 중'}
        title={enabled ? '프록시 사용 중 · 원본으로 전환' : '원본 사용 중 · 프록시로 전환'}
        onClick={() => {
          engine.bank.proxy = enabled ? undefined : cache.current
          cache.enabled = !enabled
          enable(!enabled)
          refresh()
        }}
      >
        <Gauge size={14} />
        {enabled ? '프록시' : '원본'}
      </button>
    ) : progress ? (
      <button className="toggle-proxy" title="프록시 생성 취소" onClick={cancel}>
        <Gauge size={14} />
        {Math.floor(progress.value * 100)}%
      </button>
    ) : null,
    options: (a: Asset) =>
      eligible(a) && (
        <div className="proxy-options">
          <div>
            <b>편집용 프록시</b>
            <span>긴 변 960px · 원본으로 출력</span>
          </div>
          {cache.current.files[a.id] ? (
            <button onClick={() => void remove(a)}>프록시 삭제</button>
          ) : progress?.id === a.id ? (
            <>
              <progress max={1} value={progress.value} />
              <button onClick={cancel}>생성 취소</button>
            </>
          ) : (
            <button disabled={!!progress || !navigator.storage?.getDirectory} onClick={() => void start(a)}>
              {progress ? '다른 파일 작업 중' : '프록시 만들기'}
            </button>
          )}
          {error && <p className="warning">{error}</p>}
        </div>
      ),
  }
}
