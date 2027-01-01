import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Search, Keyboard, Delete } from 'lucide-react'
import { Modal } from './ui.tsx'
import './shortcuts.css'
type Entry = [string, string, string?]
const map: Record<string, Entry[]> = {
  도구: [
    ['선택 도구', 'V', 'selection'],
    ['칼날 도구', 'C', 'razor'],
    ['속도 조절 도구', 'Y', '배속 길이 rate stretch'],
    ['끝을 끌어 배속 변경', 'Mod+끝 끌기', 'speed'],
    ['이후 클립 선택', 'A', 'track select'],
    ['이후 클립을 한 트랙에서 선택', 'A 후 Shift+클릭'],
    ['이전 클립 선택', 'Shift+A', 'track select backward'],
    ['이전 클립을 한 트랙에서 선택', 'Shift+A 후 Shift+클릭'],
    ['스냅 켜기 · 끄기', 'N', 'snap'],
    ['마커 추가', 'M', 'marker'],
    ['마커 목록', 'Alt+M', 'marker list 이동 간격 정리'],
    ['자막 추가', 'T', 'text caption'],
    ['프레임 검토 메모', 'R', 'review'],
    ['편집 명령', 'Mod+K', 'AI Codex Claude 채팅'],
    ['단축키 검색', '/', 'keyboard'],
  ],
  이동: [
    ['재생 · 일시 정지', 'Space'],
    ['역방향 재생 · 반복하면 2배와 4배', 'J', '셔틀 shuttle JKL'],
    ['1초 뒤로 · 앞으로', 'Alt+J|Alt+L'],
    ['일시 정지', 'K'],
    ['정방향 재생 · 반복하면 2배와 4배', 'L', '셔틀 shuttle JKL'],
    ['한 프레임 이동', '←|→'],
    ['10프레임 이동', 'Shift+←|Shift+→'],
    ['이전 · 다음 컷', '↑|↓'],
    ['이전 · 다음 마커', 'Shift+↑|Shift+↓', 'marker'],
    ['구간 시작 · 끝으로 이동', 'Shift+I|Shift+O', 'go to in out'],
    ['처음 · 끝으로 이동', 'Home|End'],
    ['타임라인 확대 · 축소', '=|-', 'zoom +'],
    ['전체 구간 맞춤', 'Shift+Z', 'zoom fit'],
  ],
  편집: [
    ['선택 클립 분할', 'S', 'cut split'],
    ['모든 트랙 분할', 'Shift+S'],
    ['앞 · 뒤 리플 트림', 'Q|W', 'ripple trim'],
    ['삭제', 'Delete|Backspace'],
    ['리플 삭제', 'Shift+Delete|Shift+Backspace'],
    ['구간 시작 · 끝', 'I|O', 'in out'],
    ['현재 컷에 구간 지정', 'X', 'mark clip range'],
    ['선택 항목에 구간 지정', 'Shift+X', 'mark selection range'],
    ['구간 해제', 'Alt+X', 'clear in out'],
    ['빈 구간 닫기', 'Alt+G', 'close gaps remove space'],
    ['구간 들어내기', ';', 'lift'],
    ['구간 리플 삭제 미리보기', "'", 'extract'],
    ['크로스 디졸브', 'D', 'transition'],
    ['조정 레이어 추가', 'Shift+L', 'adjustment layer'],
    ['시퀀스 중첩', 'Shift+N', 'nest'],
    ['클립 1프레임 이동', 'Alt+←|Alt+→'],
    ['클립 10프레임 이동', 'Alt+Shift+←|Alt+Shift+→'],
    ['위 · 아래 트랙으로 이동', 'Alt+↑|Alt+↓'],
    ['클립 켜기 · 끄기', 'Mod+U'],
    ['추가 선택', 'Shift+클릭'],
    ['전체 선택', 'Mod+A'],
    ['그룹 만들기', 'Mod+G', '묶기'],
    ['그룹 해제', 'Mod+Shift+G', '풀기'],
    ['복사', 'Mod+C'],
    ['잘라내기', 'Mod+X'],
    ['붙여넣기', 'Mod+V'],
    ['속성 붙여넣기', 'Mod+Alt+V'],
    ['복제', 'Mod+D'],
    ['실행 취소', 'Mod+Z', 'undo'],
    ['다시 실행', 'Mod+Shift+Z', 'redo'],
  ],
  화면: [
    ['화면에서 변형', 'F', 'transform'],
    ['안전 영역', 'H', 'guides'],
    ['영상 스코프', 'Shift+C', 'waveform 파형 scopes histogram'],
    ['기준 화면 비교', 'Shift+B', 'compare'],
    ['미리보기 색 보정 켜기 · 끄기', 'Shift+G', 'color LUT'],
    ['구간 미리 렌더', 'Alt+Enter', 'render preview 사전 렌더'],
    ['미리보기 30 · 60fps', 'Shift+P', '재생'],
  ],
  원본: [
    ['원본 프레임 찾기', 'Shift+F', 'match frame'],
    ['타임라인에서 원본 찾기', 'Shift+R', 'reverse match'],
    ['원본 시작 · 끝', 'I|O', 'in out'],
    ['원본 재생 · 일시 정지', 'Space'],
    ['원본 한 프레임 이동', '←|→'],
    ['원본 10프레임 이동', 'Shift+←|Shift+→'],
    ['삽입', ',', 'insert'],
    ['덮어쓰기', '.', 'overwrite'],
  ],
  멀티캠: [
    ['멀티캠 편집', 'Shift+M', 'multicam'],
    ['멀티캠 오디오', 'Shift+U', 'mic'],
    ['카메라 선택', '1|2|3|4'],
    ['마이크 미리 듣기', 'Alt+1|Alt+2|Alt+3|Alt+4'],
    ['마이크 미리 듣기 끄기', 'Alt+0'],
    ['현재 컷 교체', 'Shift+1|Shift+2|Shift+3|Shift+4'],
    ['이전 · 다음 전환점', '↑|↓'],
    ['전환점 1프레임 이동', '[|]'],
    ['전환점 5프레임 이동', 'Shift+[|Shift+]'],
    ['전환점 삭제', 'Delete|Backspace'],
    ['멀티캠 실행 취소', 'Mod+Z'],
    ['멀티캠 다시 실행', 'Mod+Shift+Z'],
  ],
  파일: [
    ['미디어에만 가져오기', 'Mod+I', 'import'],
    ['타임라인에 가져오기', 'Mod+O'],
    ['저장 상태 확인', 'Mod+S'],
    ['내보내기', 'E', 'export MP4 WAV'],
    ['렌더 대기열', 'Shift+E', 'render queue'],
  ],
}
const items = Object.entries(map).flatMap(([group, rows]) =>
  rows.map(([label, key, tags]) => ({ group, label, keys: key.split('|'), tags: tags || '' })),
)
function normal(v: string) {
  return v
    .toLowerCase()
    .replace(/command|control|ctrl|cmd|⌘/g, 'mod')
    .replace(/option|⌥/g, 'alt')
    .replace(/⇧/g, 'shift')
    .replace(/^\+$/, '=')
    .replace(/\s/g, '')
}
const names: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowRight: '→',
  ArrowLeft: '←',
  Slash: '/',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Equal: '=',
  Minus: '-',
}
function chord(e: KeyboardEvent) {
  const main =
    names[e.code] ||
    (/^(Key[A-Z]|Digit[0-9])$/.test(e.code)
      ? e.code.replace(/^(Key|Digit)/, '')
      : ['Home', 'End', 'Space', 'Delete', 'Backspace'].includes(e.code)
        ? e.code
        : '')
  if (!main) return ''
  return [e.metaKey || e.ctrlKey ? 'Mod' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', main]
    .filter(Boolean)
    .join('+')
}
export function Shortcuts({ close }: { close: () => void }) {
  const [text, search] = useState('')
  const [group, choose] = useState('전체')
  const [record, listen] = useState(false)
  const [pressed, capture] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const mac = /mac|iphone|ipad/i.test(navigator.platform)
  const show = (s: string) => s.replace(/Mod/g, mac ? '⌘' : 'Ctrl').replace(/Alt/g, mac ? '⌥' : 'Alt')
  useEffect(() => {
    input.current?.focus()
  }, [])
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [text, group, pressed])
  const query = normal(text)
  const found = items.filter(
    (item) =>
      (group === '전체' || item.group === group) &&
      (pressed
        ? item.keys.includes(pressed)
        : !query ||
          (!/^[a-z0-9]$/.test(query) &&
            normal(item.label + ' ' + item.tags + ' ' + item.group).includes(query)) ||
          item.keys.some(
            (key) =>
              normal(key).replaceAll('+', '') === query.replaceAll('+', '') || normal(show(key)) === query,
          )),
  )
  function reset() {
    listen(false)
    search('')
    capture('')
    input.current?.focus()
  }
  function onKey(e: KeyboardEvent) {
    if (!record || e.nativeEvent.isComposing || e.key === 'Tab' || e.key === 'Escape') return
    e.stopPropagation()
    e.preventDefault()
    const k = chord(e)
    if (k) capture(k === 'Shift+=' ? '=' : k)
  }
  return (
    <Modal title="키보드 단축키" close={close}>
      <div className="key-help">
        <div className="key-search">
          <label>
            <Search size={16} />
            <input
              ref={input}
              aria-label="단축키 검색"
              value={record ? show(pressed) : text}
              readOnly={record}
              autoComplete="off"
              spellCheck={false}
              placeholder={record ? '확인할 키 조합을 누르세요' : '기능 또는 키 검색'}
              onChange={(e) => search(e.target.value)}
              onKeyDown={onKey}
            />
          </label>
          {(record || text) && (
            <button className="icon" aria-label="단축키 검색 지우기" onClick={reset}>
              <Delete size={16} />
            </button>
          )}
          <button
            aria-pressed={record}
            className="secondary"
            onClick={() => {
              if (record) reset()
              else {
                choose('전체')
                search('')
                capture('')
                listen(true)
                input.current?.focus()
              }
            }}
          >
            <Keyboard size={16} />
            키로 찾기
          </button>
        </div>
        <div className="key-tabs">
          {['전체', ...Object.keys(map)].map((g) => (
            <button
              key={g}
              aria-pressed={group === g}
              onClick={() => {
                choose(g)
                input.current?.focus()
              }}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="key-results" ref={list} tabIndex={0} aria-label="단축키 목록">
          {found.map(({ group: g, label, keys }) => (
            <div key={g + label}>
              <span>{g}</span>
              <strong>{label}</strong>
              <div>
                {keys.map((k) => (
                  <kbd key={k}>{show(k)}</kbd>
                ))}
              </div>
            </div>
          ))}
          {!found.length && <p>일치하는 단축키가 없습니다. 다른 기능 이름이나 키를 입력하세요.</p>}
        </div>
        <footer>
          <span role="status">{found.length}개</span>
          <span>{record ? '이 창에서 누른 키로 검색합니다.' : '⌘ 또는 Ctrl · ⌥ 또는 Alt'}</span>
          <span>Esc 닫기</span>
        </footer>
      </div>
    </Modal>
  )
}
