import { useRef, useState, useEffect } from 'react'
import { Mic, Download } from 'lucide-react'
import { edit, stop, tc, type Project, type Clip } from './model.ts'
import { captionTarget } from './tracks.ts'
import { parseCaptions, serializeCaptions } from './captions.ts'
import { Modal, Icon } from './ui.tsx'
import type { Session } from './store.ts'
import { download } from './archive.ts'

export function Speech({ s, close, seek }: { s: Session; close: () => void; seek: (n: number) => void }) {
  const [lang, language] = useState('ko')
  const [error, report] = useState(''),
    [progress, set] = useState<number>()
  const [lines, put] = useState<Clip[]>([])
  const [selected, check] = useState<boolean[]>([]),
    [remove, mode] = useState(false)
  const [query, search] = useState('')
  const [revision] = useState(s.state.revision)
  const { project: p } = s.state
  const target = captionTarget(p)
  const inputs = p.clips
    .filter((c) => !c.disabled && c.clock?.from !== 0 && p.assets.some((a) => a.id === c.asset && a.hasSound))
    .sort((a, b) => a.start - b.start)
  const [id, choose] = useState(inputs.find((c) => c.id === s.state.selection)?.id || inputs[0]?.id || '')
  const worker = useRef<Worker | null>(null)
  const input = inputs.find((c) => c.id === id)
  const stale = revision !== s.state.revision
  useEffect(() => () => worker.current?.terminate(), [])
  function abort() {
    worker.current?.terminate()
    worker.current = null
    set(undefined)
  }
  function start() {
    if (!input || worker.current || stale) return
    if (location.origin !== 'http://127.0.0.1:5180') {
      report('Whisper가 설치된 컴퓨터에서 로컬 서버를 실행하세요.')
      return
    }
    const asset = p.assets.find((a) => a.id === input.asset)!
    const project: Project = {
      ...p,
      looks: [],
      assets: [{ ...asset, peaks: undefined, poster: '', strip: '' }],
      clips: [
        {
          ...input,
          muted: false,
          gain: 0,
          volume: undefined,
          fadeIn: undefined,
          fadeOut: undefined,
          exit: undefined,
          grade: undefined,
          visual: undefined,
        },
      ],
      muted: {},
      mixer: undefined,
    }
    const w = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    report('')
    set(0)
    w.onerror = () => {
      report('음성을 읽을 수 없습니다.')
      abort()
    }
    w.onmessage = ({ data }) => {
      if (w !== worker.current) return
      if (data.progress !== undefined) {
        set(data.progress)
        return
      }
      abort()
      try {
        if (data.error) throw Error(data.error)
        const items = parseCaptions(data.text)
          .filter((c) => c.start < input.len)
          .map((c) => ({ ...c, start: input.start + c.start, len: Math.min(input.len - c.start, c.len) }))
        if (!items.length) throw Error('음성을 인식하지 못했습니다.')
        put(items)
        check(items.map(() => true))
        mode(false)
        search('')
      } catch (e) {
        report(e instanceof Error ? e.message : '인식할 문장이 없습니다.')
      }
    }
    w.postMessage({ project, language: lang, files: { [asset.id]: s.files[asset.id] } })
  }
  const chosen = lines.filter((_, i) => selected[i])
  function apply() {
    if (stale || !chosen.length || !input) return
    try {
      if (remove && p.locks[input.lane]) throw Error('대상 트랙의 잠금을 해제하세요.')
      if (!remove && chosen.some((c) => !c.text.trim())) throw Error('빈 문장은 체크를 해제하세요.')
      if (
        !remove &&
        chosen.some((c) => p.clips.some((x) => x.lane === target && c.start < stop(x) && stop(c) > x.start))
      )
        throw Error('기존 자막과 겹칩니다. 해당 문장의 선택을 해제하거나 SRT로 저장하세요.')
      const result = remove
        ? chosen.reduceRight(
            (q, c) => edit(q, { type: 'ripple', primary: input.lane, a: c.start, b: stop(c) }),
            p,
          )
        : edit(p, { type: 'import', assets: [], clips: chosen.map((c) => ({ ...c, lane: target })) })
      s.commit(result, remove ? '' : chosen[0].id, chosen[0].start)
      close()
    } catch (e) {
      report(e instanceof Error ? e.message : '편집에 실패했습니다.')
    }
  }
  const save = () => {
    try {
      download(
        new Blob([serializeCaptions(chosen, 'srt')], { type: 'text/plain;charset=utf-8' }),
        p.title + '-음성.srt',
      )
    } catch (e) {
      report(String(e))
    }
  }
  return (
    <Modal title="음성으로 편집" close={close}>
      <div className="speech">
        {!lines.length ? (
          <>
            <p>
              이 컴퓨터의 Whisper로 클립의 원본 소리를 인식합니다. 속도 변경은 반영하고 볼륨과 음소거는
              무시합니다. 선택한 클립의 음성만 로컬 편집 서버에서 처리합니다.
            </p>
            <label>
              대상 클립
              <select
                aria-label="음성 인식 대상"
                disabled={progress !== undefined}
                value={id}
                onChange={(e) => choose(e.target.value)}
              >
                {inputs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.lane}　{tc(c.start)}　{p.assets.find((a) => a.id === c.asset)?.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              음성 언어
              <select
                aria-label="음성 언어"
                value={lang}
                disabled={progress !== undefined}
                onChange={(e) => language(e.target.value)}
              >
                {Object.entries({
                  ko: '한국어',
                  en: '영어',
                  ja: '일본어',
                  zh: '중국어',
                  auto: '자동 감지',
                }).map(([v, k]) => (
                  <option value={v} key={v}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {input
                ? '선택 길이 ' + tc(input.len) + ' · 1회 최대 20분 · 로컬 whisper-cli 필요'
                : '소리가 있는 영상을 가져오세요.'}
            </small>
            {progress === undefined ? (
              <button className="primary wide" disabled={!input || stale} onClick={start}>
                <Mic size={15} />이 기기에서 음성 인식
              </button>
            ) : (
              <>
                <p role="status">
                  {progress < 1
                    ? '음성 준비 중 · ' + Math.floor(100 * progress) + '%'
                    : 'Whisper로 문장을 인식하는 중입니다.'}
                </p>
                <button className="secondary wide" onClick={abort}>
                  인식 중지
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <div className="method">
              {['자막 만들기', '대사로 컷 편집'].map((t, i) => (
                <button
                  key={t}
                  className={remove === !!i ? 'current' : ''}
                  onClick={() => {
                    if (remove !== !!i) {
                      check(lines.map(() => !i))
                      mode(!!i)
                      report('')
                    }
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <p>
              {remove
                ? '원본 트랙과 리플 동기화가 켜진 잠금 해제 트랙에서 선택한 대사를 삭제합니다. 뒤쪽 클립은 앞으로 이동합니다.'
                : '문구와 시간을 확인하세요. 선택한 문장만 ' + target + ' 트랙에 추가합니다.'}
            </p>
            <div className="speech-filter">
              <input
                placeholder="인식한 문장 검색"
                aria-label="인식한 문장 검색"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <span>
                선택 {chosen.length} / {lines.length}
              </span>
              <Icon icon={Download} label="선택 대사 SRT 저장" disabled={!chosen.length} onClick={save} />
            </div>
            <div className="speech-lines">
              {lines.map(
                (c, i) =>
                  c.text.toLowerCase().includes(query.toLowerCase()) && (
                    <div key={c.id}>
                      <input
                        type="checkbox"
                        aria-label={i + 1 + '번 대사 선택'}
                        checked={selected[i]}
                        onChange={() => check(selected.map((v, j) => (j === i ? !v : v)))}
                      />
                      <button title="재생 위치 이동" onClick={() => seek(c.start)}>
                        {tc(c.start)} – {tc(stop(c))}
                      </button>
                      <textarea
                        aria-label={i + 1 + '번 대사'}
                        readOnly={remove}
                        value={c.text}
                        onChange={(e) =>
                          put(lines.map((x) => (x === c ? { ...x, text: e.target.value } : x)))
                        }
                      />
                    </div>
                  ),
              )}
            </div>
            <button
              className={'wide ' + (remove ? 'secondary danger' : 'primary')}
              disabled={!chosen.length || stale}
              onClick={apply}
            >
              {remove ? '선택 대사 구간 리플 삭제' : '선택 대사를 자막으로 추가'}
            </button>
          </>
        )}
        {(error || stale) && (
          <p className="warning" role="alert">
            {stale ? '프로젝트가 바뀌었습니다. 창을 닫고 다시 열어 주세요.' : error}
          </p>
        )}
      </div>
    </Modal>
  )
}
