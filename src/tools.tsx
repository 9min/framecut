import { useEffect, useRef, useState } from 'react'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

type Entry = { name: string; description?: string; schema?: unknown; resource?: string }
type Result = { type: string; text?: string; data?: string; mimeType?: string; blob?: string }
export default function Tools({ add }: { add: (f: File) => void }) {
  const [list, setList] = useState<Entry[]>([]),
    [server, setServer] = useState(''),
    [error, setError] = useState('')
  const [selection, setSelection] = useState(0),
    [results, setResults] = useState<Result[]>([])
  const [busy, setBusy] = useState(false),
    [payload, setPayload] = useState('{}')
  const client = useRef<Client | null>(null)
  const controller = useRef<AbortController | null>(null)
  const entry = list[selection]
  function stop() {
    controller.current?.abort()
    const c = client.current
    client.current = null
    void c?.close().catch(() => {})
  }
  useEffect(() => () => stop(), [])
  function disconnect() {
    stop()
    setServer('')
    setBusy(false)
    setList([])
    setSelection(0)
    setPayload('{}')
    setResults([])
  }
  async function connect(url: string, token: string) {
    setBusy(true)
    setError('')
    try {
      const u = new URL(url)
      if (
        !(
          u.protocol === 'https:' ||
          (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
        ) ||
        u.username ||
        u.password ||
        u.hash ||
        u.search
      )
        throw Error('HTTPS 또는 로컬 주소만 지원합니다. URL에 계정이나 토큰을 넣지 마세요.')
      const c = (client.current = new Client({ name: 'framecut-web', version: '0.1.0' }))
      const transport = new StreamableHTTPClientTransport(u, {
        requestInit: { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' },
        authProvider: token ? { token: async () => token } : undefined,
      })
      const ctrl = (controller.current = new AbortController())
      const opts = { signal: ctrl.signal, timeout: 12000 }
      await c.connect(transport, opts)
      const caps = c.getServerCapabilities()
      const items: Entry[] = []
      if (caps?.tools) {
        const out = await c.listTools({}, opts)
        for (const t of out.tools)
          items.push({ name: t.name, description: t.description, schema: t.inputSchema })
      }
      if (caps?.resources) {
        const out = await c.listResources({}, opts)
        for (const r of out.resources)
          items.push({ name: r.name, resource: r.uri, description: r.description })
      }
      if (c !== client.current) return
      setList(items)
      setServer(u.origin)
    } catch (e) {
      disconnect()
      setError(e instanceof Error ? e.message : '연결되지 않았습니다. 주소와 CORS 설정을 확인하세요.')
    } finally {
      setBusy(false)
    }
  }
  async function run() {
    const c = client.current
    if (!c || !entry) return
    setError('')
    setResults([])
    setBusy(true)
    const ctrl = (controller.current = new AbortController())
    try {
      const input = JSON.parse(payload)
      if (!input || Array.isArray(input) || typeof input !== 'object')
        throw Error('입력값을 JSON 객체로 작성하세요.')
      const opts = { signal: ctrl.signal, timeout: 30000 }
      let data: Result[]
      if (entry.resource) {
        const r = await c.readResource({ uri: entry.resource }, opts)
        data = r.contents.map((x) => ({
          type: 'resource',
          text: 'text' in x ? x.text : undefined,
          blob: 'blob' in x ? x.blob : undefined,
          mimeType: x.mimeType,
        }))
      } else {
        const r = await c.callTool({ name: entry.name, arguments: input }, opts)
        if (!Array.isArray(r.content)) throw Error('지원하지 않는 응답 형식입니다.')
        if (r.isError)
          throw Error(
            '도구 실행 실패 · ' + String((r.content[0] as Result)?.text || entry.name).slice(0, 300),
          )
        data = r.content as Result[]
      }
      if (client.current === c) setResults(data.slice(0, 12))
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : '실행 실패')
    } finally {
      setBusy(false)
    }
  }
  function admit(r: Result) {
    try {
      const encoded = r.blob || r.data
      if (!encoded || encoded.length > 16 * 1024 * 1024)
        throw Error('이 미디어를 가져올 수 없습니다. 최대 12MB까지 지원합니다.')
      const data = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))
      add(new File([data], entry.name + '.' + (r.mimeType?.split('/')[1] || 'media'), { type: r.mimeType }))
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="external">
      {!server ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            void connect(String(data.get('url')), String(data.get('token') || '').trim())
          }}
        >
          <p>
            신뢰하는 Streamable HTTP 서버에 직접 연결합니다. 이 사이트의 요청을 허용한 서버만 사용할 수
            있습니다.
          </p>
          <input
            className="code"
            type="url"
            name="url"
            aria-label="MCP 서버 주소"
            placeholder="https://…/mcp"
            required
            disabled={busy}
          />
          <input
            className="code"
            type="password"
            name="token"
            placeholder="임시 액세스 토큰 (선택)"
            aria-label="임시 액세스 토큰"
            autoComplete="off"
            disabled={busy}
          />
          <button className="primary wide" disabled={busy}>
            {busy ? '연결 중' : '서버 연결'}
          </button>
        </form>
      ) : (
        <>
          <div className="server">
            <span>{server}</span>
            <button className="secondary" onClick={disconnect}>
              연결 해제
            </button>
          </div>
          {!entry ? (
            <p>사용 가능한 도구나 리소스가 없습니다.</p>
          ) : (
            <>
              <select
                aria-label="사용할 도구"
                className="code"
                disabled={busy}
                value={selection}
                onChange={(e) => {
                  setSelection(+e.target.value)
                  setResults([])
                  setPayload('{}')
                  setError('')
                }}
              >
                {list.map((v, i) => (
                  <option key={i} value={i}>
                    {v.resource ? '리소스' : '도구'} · {v.name}
                  </option>
                ))}
              </select>
              <p>{entry.description?.slice(0, 400)}</p>
              {!entry.resource && (
                <>
                  <details>
                    <summary>입력 형식</summary>
                    <pre>{JSON.stringify(entry.schema, null, 2).slice(0, 4000)}</pre>
                  </details>
                  <textarea
                    className="code"
                    aria-label="도구 입력"
                    value={payload}
                    onChange={(e) => setPayload(e.target.value)}
                    disabled={busy}
                  />
                </>
              )}
              <p className="privacy">
                실행하면 위 입력을 해당 서버에 보냅니다. 외부 도구는 비용이나 변경을 발생시킬 수 있습니다.
              </p>
              {busy ? (
                <button className="secondary wide" onClick={() => controller.current?.abort()}>
                  요청 중단
                </button>
              ) : (
                <button className="primary wide" onClick={run}>
                  {entry.resource ? '리소스 읽기' : '입력 승인 및 실행'}
                </button>
              )}
              {results.map((r, i) =>
                r.text ? (
                  <pre key={i}>{r.text.slice(0, 5000)}</pre>
                ) : (r.data || r.blob) && /^(audio|video|image)\//.test(r.mimeType || '') ? (
                  <button className="secondary wide" key={i} onClick={() => admit(r)}>
                    미디어 검증 후 가져오기
                  </button>
                ) : (
                  <p key={i}>지원하지 않는 응답입니다.</p>
                ),
              )}
            </>
          )}
        </>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
