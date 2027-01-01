import { contextSummary, readPage, selectionData } from './mcp-pages.ts'
import { plan, schemas, type Call } from './commands.ts'
import { duration, type Project } from './model.ts'
import type { Session } from './store.ts'
import { analyze, measureMaster } from './analyze.ts'
import { loudnessGain } from './loudness.ts'
export type Approval = { changes: string[]; before: number; after: number; accept: (value: boolean) => void }
import type { Transport } from './commands.ts'
export type MonitorControls = { run: (t: Transport) => unknown; read: () => unknown }
type Options = {
  controls: MonitorControls
  session: Session
  seek: (f: number) => void
  pause: () => void
  show: (a?: Approval) => void
  status: (s: string) => void
}
type Preview = ReturnType<typeof plan> & { revision: number }
export function connect(code: string, options: Options) {
  const match = /^(\d{4,5})\.([a-f0-9]{40})$/.exec(code.trim())
  if (!match || +match[1] < 1024 || +match[1] > 65535) throw Error('일회용 연결 코드를 확인하세요.')
  const s = options.session,
    project = s.state.project.id
  const socket = new WebSocket('ws://127.0.0.1:' + match[1])
  const requests = new Map<string, { body: string; result: unknown }>()
  const proposals = new Map<string, Preview>()
  let analysis: AbortController | undefined
  let accepted = false,
    approval: Approval | undefined
  let closed = false
  socket.onopen = () => {
    if (!closed && project === s.state.project.id && socket.readyState === WebSocket.OPEN)
      socket.send(match[2])
    else socket.close()
  }
  socket.onclose = () => {
    if (closed) return
    closed = true
    analysis?.abort()
    approval?.accept(false)
    options.status(accepted ? '연결 해제됨' : '연결 실패 · 코드를 다시 발급하세요.')
  }
  const check = (projectId: string, revision: number) => {
    if (closed || s.state.project.id !== project || projectId !== project || s.state.revision !== revision)
      throw Error('탭 또는 프로젝트 상태가 바뀌었습니다. editor_context를 다시 읽으세요.')
  }
  function consent(changes: string[], before: number, after: number) {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => approval?.accept(false), 40000)
      approval = {
        changes,
        before,
        after,
        accept(value) {
          clearTimeout(timer)
          approval = undefined
          options.show()
          resolve(value)
        },
      }
      options.show(approval)
    })
  }
  async function invoke(name: Call, input: unknown) {
    if (!Object.hasOwn(schemas, name)) throw Error('Unknown command')
    if (s.state.project.id !== project) throw Error('프로젝트가 변경되어 다시 연결해야 합니다.')
    const args = schemas[name].parse(input)
    if (name === 'editor_context')
      return {
        ...contextSummary(s.state.project, 'includeNotes' in args && args.includeNotes === true, {
          viewer: options.controls.read(),
          selectedIds: s.picked,
        }),
        revision: s.state.revision,
        selection: s.state.selection,
        head: s.state.head,
      }
    if (!('revision' in args)) throw Error('Missing revision')
    const body = JSON.stringify({ name, args })
    if ('requestId' in args && requests.has(args.requestId)) {
      const cached = requests.get(args.requestId)!
      if (cached.body !== body) throw Error('이미 사용된 요청 ID입니다.')
      return cached.result
    }
    check(args.projectId, args.revision)
    if ('section' in args) {
      const preview = args.previewId ? proposals.get(args.previewId) : undefined
      if (args.previewId && (!preview || preview.revision !== args.revision))
        throw Error('미리보기가 만료되었습니다.')
      return readPage(preview?.project ?? s.state.project, args, {
        selectedIds: s.picked,
        viewer: options.controls.read(),
      })
    }
    if (approval) throw Error('다른 편집이 승인을 기다립니다.')
    if ('ids' in args) {
      const ids = new Set(s.state.project.clips.map((c) => c.id))
      if (args.ids.some((id) => !ids.has(id))) throw Error('클립을 찾을 수 없습니다.')
      s.pick(args.ids)
      s.notify()
      return selectionData(s.state.selection, s.picked)
    }
    if ('analysis' in args || 'measurement' in args) {
      if (analysis) throw Error('분석이 진행 중입니다.')
      const job = new AbortController()
      analysis = job
      const timer = setTimeout(
        () => job.abort(Error('분석 시간이 초과되었습니다. 클립을 나누거나 편집기에서 직접 분석하세요.')),
        45000,
      )
      try {
        if ('measurement' in args) {
          const { range, targetLufs = -16, ceiling = -1 } = args.measurement
          const { reading } = await measureMaster(s.state.project, s.files, job.signal, range)
          check(args.projectId, args.revision)
          const suggestion = range ? undefined : loudnessGain(s.state.project, reading, targetLufs, ceiling)
          const operations =
            suggestion && !suggestion.unsafe && suggestion.current !== suggestion.gain
              ? [{ type: 'mixer', bus: 'master', patch: { gain: suggestion.gain } }]
              : []
          return { reading, suggestion, operations }
        }
        const { ops, peaks, duck, alignment, tracking } = await analyze(
          s.state.project,
          args.clipId,
          s.files,
          args.analysis,
          job.signal,
        )
        check(args.projectId, args.revision)
        const peak = peaks?.[0]
        if (peak && !ops.length)
          throw Error(peak.db === null ? '무음 클립입니다.' : '목표 피크와 게인 한도를 확인하세요.')
        const operations = ops.reverse()
        const preview = plan(s.state.project, operations)
        if (proposals.size >= 8) proposals.clear()
        proposals.set(preview.previewId, { ...preview, revision: args.revision })
        const { project: doc, ...info } = preview
        return {
          ...info,
          operations,
          peak,
          alignment,
          tracking,
          duckRegions: duck?.ranges,
          frames: duration(doc),
        }
      } finally {
        clearTimeout(timer)
        analysis = undefined
      }
    }
    if ('control' in args) return options.controls.run(args.control)
    if ('frame' in args) {
      if (args.frame > duration(s.state.project)) throw Error('재생 범위를 확인하세요.')
      if (args.select && !s.state.project.clips.some((c) => c.id === args.select))
        throw Error('클립을 찾을 수 없습니다.')
      s.setView(args.frame, args.select)
      options.seek(args.frame)
      s.notify()
      return {
        head: s.state.head,
        ...selectionData(s.state.selection, s.picked),
        revision: s.state.revision,
      }
    }
    if ('operations' in args) {
      const preview = plan(s.state.project, args.operations)
      if (proposals.size >= 8) proposals.clear()
      proposals.set(preview.previewId, { ...preview, revision: args.revision })
      const { project: doc, ...info } = preview
      return { ...info, result: contextSummary(doc) }
    }
    if (!('requestId' in args)) throw Error('Missing requestId')
    let target: Project | undefined, changes: string[]
    if ('previewId' in args && typeof args.previewId === 'string') {
      const preview = proposals.get(args.previewId)
      if (!preview || preview.revision !== s.state.revision) throw Error('미리보기가 만료되었습니다.')
      target = preview.project
      changes = preview.changes
    } else {
      const undo = name === 'history_undo'
      target = (undo ? s.past : s.future).at(-1)?.project
      if (!target || target.id !== project) throw Error('이 프로젝트에서 되돌릴 변경이 없습니다.')
      changes = [undo ? '실행 취소' : '다시 실행']
    }
    options.pause()
    const ok = await consent(changes, duration(s.state.project), duration(target))
    if (!ok || socket.readyState !== WebSocket.OPEN)
      throw Error('사용자가 취소했거나 승인 시간이 지났습니다.')
    check(args.projectId, args.revision)
    options.pause()
    if ('previewId' in args) s.commit(target)
    else await s.history(name === 'history_undo')
    const result = {
      projectId: project,
      revision: s.state.revision,
      frames: duration(s.state.project),
      clipIds: s.state.project.clips.slice(0, 500).map((c) => c.id),
      ...(s.state.project.clips.length > 500
        ? { clipCount: s.state.project.clips.length, nextClipOffset: 500 }
        : {}),
    }
    await s.saved()
    proposals.clear()
    requests.set(args.requestId, { body, result })
    if (requests.size > 120) requests.delete(requests.keys().next().value!)
    return result
  }
  socket.onmessage = async (ev) => {
    if (closed || s.state.project.id !== project) return
    const respond = (value: unknown) => {
      if (socket.readyState !== 1) return
      const reply = JSON.stringify(value)
      // Leave the paired socket usable on exceptional replies too.
      if (reply.length > 600000 && new Blob([reply]).size > 1950000) {
        socket.send(
          JSON.stringify({ id, error: '응답이 너무 큽니다. editor_page로 범위를 나누어 조회하세요.' }),
        )
      } else socket.send(reply)
    }
    let id: string | undefined
    try {
      const msg = JSON.parse(ev.data)
      if (!accepted) {
        if (msg.kind !== 'paired') throw Error('페어링 실패')
        accepted = true
        options.status('연결됨')
        return
      }
      id = msg.id
      const data = await invoke(msg.name, msg.args)
      respond({ id, data })
    } catch (e) {
      respond({ id, error: e instanceof Error ? e.message : '편집 오류' })
    }
  }
  return () => {
    if (closed) return
    closed = true
    analysis?.abort()
    approval?.accept(false)
    socket.close()
  }
}
