import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ProxyBatch } from './proxy-batch.ts'
import { Gauge } from 'lucide-react'
import { Bank } from './media.ts'
import type { Asset } from './model.ts'
import type { Monitor, PreviewRate } from './playback.ts'
import { findProxy, proxyName, proxyRate } from './proxy-format.ts'
const eligible = (a: Asset) => a.kind === 'video' && Math.max(a.width, a.height) > 960
const directory = async (create = true) =>
  (await navigator.storage.getDirectory()).getDirectoryHandle('framecut-proxy-v1', { create })
async function list(assets: Asset[]) {
  const candidates = assets.filter(eligible)
  if (!candidates.length || !navigator.storage?.getDirectory) return {}
  const dir = await directory(false)
  const found = await Promise.all(
    candidates.map(async (a) => {
      const file = await findProxy(dir, a.id)
      return file && ([a.id, file] as const)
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
async function encode(
  asset: Asset,
  original: Blob | undefined,
  rate: PreviewRate,
  signal: AbortSignal,
  report: (value: number) => void,
) {
  signal.throwIfAborted()
  const handle = await (await directory()).getFileHandle(proxyName(asset.id, rate), { create: true })
  signal.throwIfAborted()
  const worker = new Worker(new URL('./proxy.worker.ts', import.meta.url), { type: 'module' })
  let stop: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, { once: true })
      worker.onerror = (e) => reject(Error(e.message || '프록시를 만들 수 없습니다.'))
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error))
        else if (data.done) resolve()
        else report(data.progress)
      }
      worker.postMessage({
        asset: { ...asset, poster: '', strip: '', peaks: undefined },
        original,
        handle,
        rate,
      })
    })
  } finally {
    worker.terminate()
    if (stop) signal.removeEventListener('abort', stop)
  }
}

function ProxyProgress({ batch, bar = false }: { batch: ProxyBatch; bar?: boolean }) {
  const state = useSyncExternalStore(batch.subscribe, batch.read)
  return bar ? (
    <progress aria-label="파일 변환" max={1} value={state.fraction} />
  ) : (
    <>
      {state.assets.length > 1 ? state.index + 1 + '/' + state.assets.length + ' · ' : ''}
      {Math.floor(state.overall * 100)}%
    </>
  )
}
export function useProxies(
  engine: Monitor,
  assets: Asset[],
  refresh: () => void,
  notice: (s: string) => void,
  previewRate: PreviewRate,
) {
  const jobRate = useRef(previewRate)
  const [enabled, enable] = useState(true)
  const [batch] = useState(() => new ProxyBatch())
  const activeId = useSyncExternalStore(batch.subscribe, batch.stage)
  const [epoch, bump] = useState(0)
  const [error, warn] = useState('')

  const [cache] = useState(() => ({ current: new Bank(), initial: true, enabled: true }))
  const [, repaint] = useState(0)
  const eligibleAssets = useMemo(() => assets.filter(eligible), [assets])
  const sourceKey = eligibleAssets.map((a) => a.id).join(',')
  const refreshFrame = useRef(refresh)
  refreshFrame.current = refresh
  useEffect(() => {
    const current = batch.read()
    if (current.running) {
      const ids = new Set(eligibleAssets.map((a) => a.id))
      if (current.assets.some((a) => !ids.has(a.id))) batch.cancel()
    }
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
      engine.bank.retirePreview(previous)
      if (!engine.running && (!wait || late)) refreshFrame.current()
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
      batch.cancel()
      engine.bank.retirePreview(cache.current)
    },
    [],
  )
  function finish() {
    if (!batch.read().completed.length) return
    cache.enabled = true
    enable(true)
    bump((n) => n + 1)
  }
  function cancel() {
    batch.cancel()
    finish()
  }
  async function start(selected: Asset[], rate = previewRate) {
    if (batch.stage()) return
    const wanted = selected.filter((a) => eligible(a) && !cache.current.files[a.id])
    if (!wanted.length) return
    warn('')
    jobRate.current = rate
    const state = await batch.run(wanted, (asset, signal, report) =>
      encode(asset, engine.bank.files[asset.id], rate, signal, report),
    )
    if (!state) return
    finish()
    const failed = Object.values(state.errors)
    if (failed.length) warn(failed[0])
    notice(
      wanted.length === 1
        ? failed[0] || '프록시를 만들었습니다 · ' + wanted[0].name
        : '프록시 ' +
            state.completed.length +
            '개 완료' +
            (failed.length ? ' · ' + failed.length + '개 실패' : ''),
    )
  }
  async function remove(asset: Asset) {
    const file = cache.current.files[asset.id]
    if (!file || batch.stage()) return
    try {
      await (await directory()).removeEntry(proxyName(asset.id, proxyRate(file)))
      bump((n) => n + 1)
    } catch (e) {
      warn('프록시 삭제 실패 · ' + String(e))
    }
  }
  const active = assets.some((a) => cache.current.files[a.id])
  return {
    manager: {
      batch,
      ready: cache.current.files,
      assets: eligibleAssets,
      start,
      cancel,
      remove,
      enabled,
      rate: activeId ? jobRate.current : previewRate,
    },
    control: activeId ? (
      <button
        className="toggle-proxy using"
        title="프록시 생성 취소"
        aria-label="프록시 생성 취소"
        onClick={cancel}
      >
        <Gauge size={14} />
        <ProxyProgress batch={batch} /> 중지
      </button>
    ) : active ? (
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
    ) : null,
    options: (a: Asset) =>
      eligible(a) && (
        <div className="proxy-options">
          <div>
            <b>편집용 프록시</b>
            <span>
              960px ·{' '}
              {cache.current.files[a.id]
                ? proxyRate(cache.current.files[a.id])
                : activeId
                  ? jobRate.current
                  : previewRate}
              fps · 원본으로 출력
            </span>
          </div>
          {cache.current.files[a.id] ? (
            <button disabled={!!activeId} onClick={() => void remove(a)}>
              프록시 삭제
            </button>
          ) : activeId === a.id ? (
            <>
              <ProxyProgress batch={batch} bar />
              <button onClick={cancel}>생성 취소</button>
            </>
          ) : (
            <button disabled={!!activeId || !navigator.storage?.getDirectory} onClick={() => void start([a])}>
              {activeId ? '다른 파일 작업 중' : '프록시 만들기'}
            </button>
          )}
          {error && <p className="warning">{error}</p>}
        </div>
      ),
  }
}
