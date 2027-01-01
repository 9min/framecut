import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { audioReview, reviewStyle, reviewScript } from './audio-review.mjs'
import { compare, summarize } from './compare.mjs'
const run = process.env.RUN || '020'
const benchRun = process.env.BENCH_RUN || run
const fullFile = benchRun === run ? 'full.json' : '../' + benchRun + '/full.json'
const folder = '.loop/evidence/' + run + '/'
const read = (file) => JSON.parse(readFileSync(folder + file + '.json', 'utf-8'))
const proxy = read('proxy'),
  suite = read('suite'),
  check = read('verify'),
  bench = JSON.parse(readFileSync(folder + fullFile, 'utf-8'))
const music = suite.some((s) => s.name === 'montage-preview' && s.status === 0)
  ? read('montage-preview').summary
  : undefined
const studio = suite.some((s) => s.name === 'studio' && s.status === 0) ? read('studio') : undefined
const live = existsSync(folder + 'live.json') ? read('live') : null
const large = read('large'),
  gestures = read('gestures')
const n = (x) => Number(x).toFixed(1)
const esc = (x) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const results = bench.results
const total = (key) => results.reduce((s, r) => s + r[key], 0)
const pairs = proxy.before.samples.map((ms, i) => [ms, proxy.after.samples[i]])
const max = Math.ceil(Math.max(...pairs.flat()) / 50) * 50
const labels = {
  'preview-cache': '구간 렌더를 이용한 타임라인 재생과 반복, 60fps 경계 대조',
  'movie-proof': '완성된 MP4 확인과 편집 위치 이동',
  'sequence-bin': '시퀀스 3,000개 검색과 복원, 가상 목록 탐색 및 마지막 항목 열기',
  'sequence-catalog': '시퀀스 관리, 이름 변경과 독립 복제, 미사용 제거·복구와 영상 240장',
  'fit-sequence': '중첩 길이 맞춤, 충돌과 뒤 컷 이동, 취소·복구와 출력 210장',
  'sequence-source': '중첩 시퀀스 원본 모니터와 구간 배치, 영상 180장 대조',
  'camera-crossfade': '멀티캠 파워 교차 페이드 구간 14곳과 240장, 보정 싱크·복원',
  'gradient-handles': '화면에서 두 점과 선 이동, 조정 레이어 취소, 회전과 위치 키 확인',
  'mask-rate': '페더와 그라데이션 합성 192장, 27개 화면 알파 대조',
  'gradient-keys': '그라데이션 키프레임, 분할 후 중첩하고 60fps 출력 120장 대조',
  gradient: '선형과 방사형 마스크, 반전·다각형과 결합, 상위 영상과 자막 유지',
  'live-equalizer': 'EQ 미리 듣기와 취소, 디코더 유지, 재생 중 출력 신호 7곳',
  equalizer: '클립 EQ, 원음 비교와 구간 필터, WAV와 MP4의 대역 확인',
  'dense-selection': '9,000컷 선택 경계 30회 변경, 연결된 두 트랙의 2,800컷 확인',
  'track-select': '이전·이후 트랙 선택, 잠금과 선택 이동',
  'sequence-uses': '중첩 사용 위치와 내부 프레임 검색, 메인 배치로 이동·취소와 MCP',
  'path-preview': '중첩 시퀀스와 상위 화면의 색상·시간 대조, 경계 보정과 이동 취소',
  'sequence-nav': '중첩 경로와 메인 이동, 트림 보정, 채팅과 MCP의 선택·프레임 복원',
  'pin-camera': '멀티캠 보조 마이크 고정, MP4 240장과 음향 8구간, 일반 컷 변환 후 WAV 비교',
  'inspect-cache': '최근 여섯 프레임 반복 확인, 새 합성 요청 수와 비트맵 해제 검사',
  'inspect-output': '8가지 출력 속도의 화면 번호와 MP4 대조, 다국어 자막 선택',
  'mask-keys': '마스크 경로 수동 편집과 키 복원, 출력 세 지점 비교',
  'track-polygon': '다각형 내부만 추적, MCP 경로와 MP4 120프레임의 안팎 확인',
  polygon: '다각형 그리기, 꼭짓점 편집, 반전과 페더, 복원 후 MP4 60프레임 비교',
  'late-audio': '오디오 준비를 늦춘 뒤 전환점 조정과 출력 신호, 재시도 및 누락 확인',
  'live-fader': '믹서 드래그 중 출력, Esc 복원과 적용한 값의 취소·다시 실행 및 재시작',
  'camera-listen': '멀티캠 마이크 비교와 6회 전환, 오디오 출력 및 연속 재생',
  'live-mix': '재생 중 음소거, 영상 디코더 유지와 소리 전환 시간, 실행 취소',
  'follow-camera': '멀티캠 마이크 전환, 240프레임과 WAV·AAC, 일반 컷으로 변환한 음향 비교',
  'split-stereo': '인터뷰 마이크를 두 트랙으로 분리, 좌우 음량 대조, 채팅과 MCP 미리보기',
  'audio-channels': '마이크 채널 선택과 교환, 파형, 분리 후 복원과 WAV·MP4의 주파수 대조',
  'queue-recovery': '탭을 닫은 뒤 대기열의 컷과 출력 설정 복구, 탭 간 중복과 자동 다운로드 방지',
  'fade-handles': '파형 위에서 페이드 조절, 마커 스냅, 키보드, 취소와 복원, 잠금 보호',
  'audio-levels': '48kHz 음량 키 230만 샘플의 직접 계산과 블록 처리 대조',
  crossfade: '두 트랙의 교차 페이드 · WAV, MP4의 좌우 레벨과 전력 합, 선택과 취소, 채팅',
  'fade-shapes': '오디오 페이드 곡선 선택과 복원, 분할 후 WAV의 타이밍과 레벨 비교',
  'mcp-pages': '9,000컷과 135,000마커를 MCP로 나눠 읽고 미리보기와 승인, 오래된 페이지 거절 확인',
  'agent-context': '9,000컷과 135,000개 마커를 가진 프로젝트의 AI 전송 범위와 최종 승인 검증',
  'marker-list': '마커 목록의 범위 선택, 이동과 간격 정리, 삭제, 되돌리기와 상세 탐색',
  'promote-color': '색 보정과 LUT를 원본으로 이동하고 기존 화면과 마스크, 취소 결과 확인',
  'dense-markers': '5시간 135,000개 마커 표시와 줌, 키보드 탐색, 최대 배율 자석 맞춤',
  'runtime-cache': '편집기 빌드 갱신 뒤 React와 스케줄러의 브라우저 캐시 재사용',
  tempo: 'BPM 배치, 탭 템포와 기존 마커 유지, 구간 선택과 취소',
  'montage-preview': '내장 음악과 6개 영상의 8컷 조립, 확정 전 재생·복원과 32초 MP4 대조',
  montage: '강세 마커에 순서대로 자동 배치하고 MP4 전체 프레임과 WAV를 대조',
  beats: '선택한 소리의 강세 위치, 마커 보존과 선택 적용, 실행 취소와 채팅',
  stepping: '방향키로 두 트랙의 컷을 왕복해 원본 번호, 연속 읽기 수와 정지 확인',
  shuttle: 'J·K·L 앞뒤 탐색, 컷 경계와 음소거, IN·OUT 반복 및 정지',
  'source-monitor-color': '소스 모니터에서 원본 색 보정 전후 비교, 구간 보존과 새 배치',
  'source-color': '한 원본의 색 보정을 멀티캠과 중첩에서 공유하고 백업, 출력 대조',
  blends: '영상과 조정 레이어 혼합 16종, 중첩과 60fps 전환 합성',
  paused: '두 영상의 정지 보정 변경과 디코딩 재사용, 탐색 후 결과 대조',
  gaps: '빈 구간 닫기와 영상 및 음향, 실행 취소와 복원',
  navigation: '편집점과 마커로 이동, 현재 컷과 선택 클립의 구간 지정',
  presets: '색상 프리셋 저장, LUT와 여러 컷 적용, 프로젝트 간 이동과 실행 취소',
  'match-build': '색 맞춤 도구와 워커의 통신 실패, 복구, 취소 후 재사용',
  'match-color': '장면별 색과 노출 추천, 밝은 영역 보호와 기준 장면·적용 결과 비교',
  'nested-transition': '중첩 양 끝의 전환 5종, 30·60fps 디졸브와 내부 레이어 및 오디오 대조',
  'flatten-camera': '멀티캠 일반 컷 변환과 음향 보존, 두 지점 싱크와 60fps 원본 대조',
  connection: 'MCP 도구 첫 요청 실패와 취소, 프로젝트 전환 후 연결 정리',
  'replace-source': '원본 촬영본 교체 후 300장 전체와 오디오 주파수·기존 효과 확인',
  shortcuts: '77개 단축키 검색·키 조합 대조, 3개 도구의 요청 실패와 복구',
  'dense-timeline': '5트랙·9,000컷 확대와 다중 선택, 포커스 복원과 드래그 취소',
  'stretch-edge': '양쪽 끝 배속 조절 도구와 연결 트랙 경계, MP4 전체 600프레임 대조',
  'paired-rate': '두 트랙 동시 속도 조절과 잠금, 실행 취소 및 재결합 전후 WAV 대조',
  'fine-speed': '소수점 속도·목표 길이와 역방향·가속 램프 원본 번호 대조',
  'fit-source': '3점·4점 구간 편집 · 120프레임을 90프레임으로 맞추고 분리 음향과 동기 확인',
  balance: '화이트 밸런스 표본, 비교, 레이어, 채팅과 좁은 화면',
  tone: '색온도·노출·명암과 중첩·조정 레이어 및 MP4 150장 대조',
  'preview-color': '색 보정만 우회한 중첩·조정 레이어와 MP4 원본 보정 대조',
  reference: '장면 고정, 세 비교 보기의 표시 픽셀과 MP4 원본 대조',
  scopes: '영상 스코프 네 종류, 작업 종료와 배포용 스레드 복구',
  'inspector-bundle': '속성 다섯 종류의 지연 로딩과 전송 실패·선택 변경 중 복구',
  'media-info': '원본 속도 추정과 코덱·샘플 레이트, 가변 간격 구분',
  'proxy-rate': '30·60fps 프록시의 원본 번호 450장과 복원·삭제',
  'preview-rate': '60fps 미리보기와 짧은 원본 및 중첩 반복',
  'camera-audio': '카메라별 독립 음향 · 주 음원과 두 지점 보정 및 WAV·AAC 시점 검증',
  'soft-mask': '페더와 반전 · 영상과 조정 레이어 경계 및 60프레임 대조',
  replies: '검토 메모 답글 작성·검색·복원과 공유 범위',
  'nested-otio': 'OTIO 중첩 스택과 공유 배치의 원본·음향 비교',
  'track-mask': '양방향 영역 추적 · 경로 보정과 120프레임 원본·MCP 대조',
  mosaic: '부분 모자이크 · 조정 레이어 안팎 120장 검증',
  'render-playback': '렌더링 도중 재생 우선 처리 · MP4 1,200장 보존',
  queue: '렌더 대기열 · 편집 중 여러 버전 출력',
  'sync-drift': '자동 멀티캠 싱크 변화 분석·검증과 채팅·MCP',
  'camera-time': '멀티캠 두 지점 보정과 기준 오디오·출력 프레임 대조',
  'frame-index': '1시간 9,000클립에서 탐색과 전환·중첩 프레임 대조',
  notes: '검토 메모의 시점 고정·해결·CSV·복원과 좁은 화면',
  unpack: '중첩 시퀀스를 원래 트랙으로 펼치고 MP4·공유 사본 대조',
  'sequence-volume': '중첩 배치의 음량 곡선, 분할 후 WAV·AAC와 공유 사본 검사',
  'multicam-dense': '매 프레임 전환하는 240컷 멀티캠 편집 창',
  'multicam-trim': '멀티캠 롤 편집, 컷 교체와 MP4 전환 위치',
  bitrate: 'MP4·언어별 ZIP의 H.264 목표 비트레이트와 실제 용량',
  'live-uhd': '두 UHD 프록시의 트랙 전환·화면 번호와 클릭음',
  'proxy-multicam': '멀티캠 재생 중 프록시 교체와 자원 정리',
  'proxy-batch': '4K 프록시 일괄 생성·중지와 복원',
  inspector: '접힌 속성 패널과 키보드 입력 유지',
  'duck-captions': '대사 자막 기준 덕킹·WAV 검증',
  'agent-stream': 'AI 점진 응답과 요청 중지·승인',
  'rate-export': 'MP4 프레임 속도 8종과 역재생·자막별 ZIP 및 오디오 비교',
  'archive-scope': '타임라인만 백업하고 중첩·멀티캠 복원',
  relink: '누락된 원본 찾기와 다른 탭 충돌 복구',
  'live-repeat': '재생 중 IN·OUT과 반복 변경 신호',
  projects: '프로젝트 검색·사본·이전 저장본',
  'proxy-warm': '복원 직후 원본 디코딩과 프록시 전환',
  'caption-review': '자막 가독성 검사·줄바꿈',
  editions: '언어별 MP4·SRT·VTT 일괄 출력',
  m1: '기본 편집과 백업',
  'view-commands': '채팅 화면 조작과 구간 WAV 저장',
  commands: '한국어 편집 명령',
  mcp: 'MCP 편집 승인',
  host: '외부 MCP 도구',
  agent: 'AI 모의 통신',
  takes: 'A/B 채택',
  recording: '외부 녹음 자동 정렬과 음량 보존',
  'sync-audio': '카메라 음량 변화 비교와 프레임 자동 정렬',
  'multicam-grid': '네 카메라의 프레임 동기화',
  probe: '원본 검사 취소와 파일 순서 보존',
  ingest: '미디어에만 추가하고 복원해 카메라 전환',
  multicam: '멀티캠 전환과 싱크·원음 보존',
  captions: 'SRT · VTT',
  languages: '다국어 자막 · 표시와 파일 분리',
  'many-captions': '5천 개 자막 검색·키보드 탐색',
  gestures: '타임라인 조작',
  group: '그룹 편집',
  tracks: '트랙 순서·영상 합성',
  sync: '삽입과 리플의 트랙별 동기화',
  'track-move': '수직 이동·시각 유지',
  zone: '트랙별 들어내기·리플 삭제',
  match: '원본 프레임 양방향 찾기',
  detach: '연결 오디오 분리',
  pair: '영상과 오디오 싱크·재결합',
  normalize: '피크 정규화',
  volume: '음량 키프레임',
  duck: '기준 트랙 덕킹',
  attributes: '속성 붙여넣기',
  patch: '영상과 녹음의 대상 트랙 분리·연결',
  source: '원본 구간과 리플 트림',
  retime: '속도·역재생·정지',
  pitch: '음높이 유지·램프·분할',
  'audio-plan': '오디오 클립 검색과 믹싱 순서',
  loudness: '마스터 통합 음량과 트루 피크',
  postflight: '출력 후 MP4·WAV 음량과 피크 검수',
  transition: '컷 전환',
  analysis: '장면·무음 분석',
  mixer: '믹서·WAV·PNG',
  overlay: '화면 변형·자막',
  exchange: 'OTIO·EDL',
  'color-engine': 'WebGL2·CPU 합성',
  independent: '하위 시퀀스 독립 복사와 백업 복원',
  sequence: '중첩 시퀀스 복원과 공유 편집',
  'sequence-layers': '중첩 내부 보정과 외부 영상 분리',
  'sequence-perf': '중첩 3단계 합성과 캔버스 수',
  adjustment: '조정 레이어와 누적 색상 보정',
  grade: '색상·키·마스크',
  lifecycle: '프로젝트 10회 전환',
  voice: '한국어 음성 편집',
  large: '1,000컷',
  live: '재생 중 100회 선택',
  'live-cuts': '재생 중 분할·취소',
  'live-ingest': '재생 중 원본 수집과 필요한 파형만 생성',
  'live-edit': '재생 중 삭제·트림과 실제 음향',
  loop: '반복 경계의 프레임과 샘플 간격',
  health: '프레임 누락 경고와 첫 누락 위치 이동',
  layers: '4분할 화면과 원본 프레임',
  engine: '디스크 출력',
  proxy: '4K 프록시',
  motion: '키프레임',
  range: 'UHD 구간 출력',
  fades: '음향 페이드',
  stills: '투명 이미지',
  showcase: '가로·세로 버전',
  tour: '여행 필름 백업·복원·출력',
  studio: '멀티캠 실습 · 중첩과 자막·레이어',
  screens: '화면 크기',
  startup: '첫 프레임',
  panels: '배포 도구 로딩 중단·재시도',
  recovery: '저장 충돌·손상 복구',
  production: '배포 빌드 출력',
}
const longest = results.map((r) => Math.max(...r.gaps))
const optional = (name) => (existsSync(folder + name + '.json') ? read(name) : null)
const repeat = optional('loop')?.summary,
  revised = optional('live-edit')?.summary?.stats,
  cuts = optional('live-cuts'),
  layers = optional('layers')
const postflight = optional('postflight')?.summary
const loudness = optional('loudness')?.summary,
  schedule = optional('audio-plan'),
  pitch = optional('pitch')?.summary,
  envelope = optional('volume')?.summary,
  duck = optional('duck')?.summary,
  norm = optional('normalize')?.summary,
  detach = optional('detach')?.summary
const audioSection =
  envelope && duck && norm && detach
    ? `<section id="audio-results">
<h2>음량 변화와 덕킹</h2>
<p>10초의 테스트 신호를 1초마다 측정했습니다. 선 위의 점은 각 시점에서 기준 신호와 비교한 음량입니다.</p>
<article>
<nav><button data-audio="0">음량 키프레임</button><button data-audio="1">덕킹 전</button><button data-audio="2">덕킹 후</button></nav>
<svg viewBox="0 0 800 152" class="chart" id="sound-plot" preserveAspectRatio="none" role="img" aria-label="시간별 음량 변화"></svg>
<p id="sound-label" aria-live="polite"></p>
<audio id="sample" aria-label="음량 변화 청취" controls preload="none" style="height:36px;width:100%"></audio>
<small>합성 신호입니다. 작은 볼륨에서 시작하세요. 덕킹 전후는 기준 트랙을 끄고 200Hz 신호만 비교했습니다.</small>
</article>
${loudness ? '<p>마스터 게인 ' + n(loudness.gain) + 'dB 적용 후 통합 음량 ' + n(loudness.after.integrated) + ' LUFS, 트루 피크 ' + n(loudness.after.peak) + ' dBTP를 확인했습니다. 출력 WAV를 FFmpeg로 측정한 값은 ' + n(loudness.output.integrated) + ' LUFS, ' + n(loudness.output.peak) + ' dBTP입니다.</p>' : ''}
${postflight ? '<p>출력 후 검수에서 같은 5초 구간을 비교했습니다. ' + postflight.results.map((r) => esc(r.format.toUpperCase()) + ' ' + n(r.integrated) + ' LUFS / ' + n(r.peak) + ' dBTP (FFmpeg ' + n(r.ff.integrated) + ' LUFS / ' + n(r.ff.peak) + ' dBTP)').join(' · ') + '</p>' : ''}
${schedule ? '<p>30분 · ' + schedule.tracks + '개 트랙 · ' + schedule.clips.toLocaleString('ko-KR') + '개 클립에서 오디오 처리 대상과 게인을 찾는 데 걸린 시간은 7회 중앙값 ' + n(schedule.before) + ' → ' + n(schedule.after) + 'ms였습니다. ' + schedule.hits.toLocaleString('ko-KR') + '개 항목의 순서와 좌우 게인이 일치합니다. 디코딩과 실제 믹싱 시간은 제외합니다.</p>' : ''}
${pitch ? '<p>' + pitch.input + 'Hz 신호를 2배속으로 재생하면 ' + n(pitch.normal.frequencies[0]) + 'Hz, 음높이를 유지한 2배속 역재생은 ' + n(pitch.result.frequencies[0]) + 'Hz입니다. 50~150% 램프의 AAC 신호는 ' + n(Math.min(...pitch.ramp.frequencies)) + '~' + n(Math.max(...pitch.ramp.frequencies)) + 'Hz입니다. ' + pitch.matchedSplit + '프레임에서 분할한 뒤에도 WAV가 일치했습니다.</p>' : ''}
<p>상대 음량 유지 결과는 ${norm.relative.map(n).join(' · ')} dBFS, 클립별 피크는 ${norm.individual.map(n).join(' · ')} dBFS입니다. 분리 전후 WAV의 ${detach.matchedWavBytes.toLocaleString('ko-KR')}바이트가 일치했습니다.</p>
</section>`
    : ''
function productionTable(key, id, title, context) {
  const production = optional(key)
  if (!production) return ''
  const totals = summarize(production)
  const rows = production.results
    .map(
      (t, i) =>
        '<tr><td>' +
        (i + 1) +
        '회차</td><td>' +
        t.drawn +
        '장</td><td>' +
        t.missed +
        '장</td><td>' +
        n(t.maxGap) +
        'ms</td><td>' +
        t.underruns +
        '회</td><td>' +
        n(t.seek.p95) +
        'ms</td></tr>',
    )
    .join('')
  return `<section id="${id}">
  <h2>${title}</h2>
  <p>${context} 60초 분량의 1080p30 프로젝트에서 같은 50곳을 탐색한 뒤 재생 상태 창에서 결과를 읽었습니다.</p>
  <div class="table-wrap"><table><thead><tr><th>실행</th><th>제출</th><th>누락</th><th>최대 간격</th><th>오디오 지연</th><th>탐색 p95</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p>${esc(production.cpu)} · Chrome ${esc(production.chrome)} 헤드리스 · 탐색 p95 중앙값 ${n(totals.seek95)}ms · 영상 대기열 고갈 ${totals.starved}회</p>
  <a href="${key}.json">${title} 원자료</a></section>`
}

function denseTable() {
  const data = optional('dense-timeline')
  if (!data) return ''
  const rows = [
    ['전체 구간 확대', data.fits],
    ['키보드로 컷 선택', data.picks],
    ['인접 구간으로 확대', data.across],
  ]
    .map(
      ([label, sample]) =>
        `<tr><td>${label}</td><td>${sample.gaps.length}회</td><td>${n(sample.p50)}ms</td><td>${n(sample.p95)}ms</td><td>${n(sample.worst)}ms</td></tr>`,
    )
    .join('')
  return `<section id="dense-result">
  <h2>5트랙 · ${data.all.toLocaleString('ko-KR')}컷 편집 응답</h2>
  <p>개발 서버에서 2초짜리 컷을 채우고 동작별로 첫 회를 제외했습니다. 입력 직전부터 다음 애니메이션 프레임 콜백까지 측정했습니다. 모니터의 실제 표시 지연은 별도 측정이 필요합니다.</p>
  <div class="table-wrap"><table><thead><tr><th>동작</th><th>표본</th><th>중앙값</th><th>p95</th><th>최대</th></tr></thead><tbody>${rows}</tbody></table></div>
  <a href="dense-timeline.json">타임라인 입력 원자료</a></section>`
}
const faderColumns = [
  ['opens', '디코더 설정', '회'],
  ['p50', '전환 중앙값'],
  ['p95', '최대 전환'],
  ['maxGap', '최대 화면 간격'],
  ['missed', '누락', '장'],
  ['underruns', '오디오 부족', '회'],
]
const measurements = {
  'sequence-bin': {
    title: '시퀀스 3,000개에서 한 개 검색과 전체 목록 복원',
    description:
      'Chrome에서 3,000개가 있는 미디어 목록을 열고 단일 검색 결과와 전체 목록을 번갈아 표시했습니다. 두 번 준비한 뒤 22회 입력 이벤트부터 다음 애니메이션 프레임 콜백까지 측정했습니다. 중앙값, p95, 최대값은 각각 세 회차의 중앙값입니다.',
    columns: [
      ['nodes', '목록에 만든 행', '개'],
      ['p50', '입력 중앙값'],
      ['p95', '입력 p95'],
      ['worst', '가장 느린 입력'],
    ],
  },
  'mask-rate': {
    title: '페더와 고정 그라데이션을 겹쳐 그리기',
    description:
      '1920×1080에서 다각형과 반전 다각형에 각각 선형과 방사형을 겹쳤습니다. 준비 후 8장씩 24회 그려 표본을 읽었습니다. 디코딩과 모니터 표시 시간은 포함하지 않습니다. 회차 간 편차가 커서 개별 결과도 함께 확인하세요.',
    columns: [
      ['frames', '화면', '장'],
      ['calls', '그라데이션 생성', '회'],
      ['p50', '8장 중앙값'],
      ['p95', '8장 p95'],
      ['elapsed', '192장 합계'],
    ],
  },
  'dense-selection': {
    title: '9,000컷에서 이전 클립 선택 범위 바꾸기',
    description:
      '1시간짜리 5개 트랙에서 6,280~6,410개 클립을 번갈아 선택했습니다. 준비 동작은 제외하고 30회 입력부터 다음 화면 콜백까지 측정했습니다. 한 트랙만 지정했을 때 연결된 음향이 함께 선택되는지도 확인했습니다.',
    columns: [
      ['p50', '선택 중앙값'],
      ['p95', '선택 p95'],
      ['worst', '최대 지연'],
      ['linked', '연결 포함', '개'],
    ],
  },
  'inspect-cache': {
    title: '출력 전 여섯 프레임을 오가며 비교하기',
    description:
      '출력할 화면 여섯 장을 한 번 확인한 뒤 앞뒤로 30회 이동했습니다. 버튼 입력부터 다시 그릴 때까지와 그다음 화면 콜백까지의 지연을 측정했습니다. 작업 중 각 프레임의 번호를 확인했습니다.',
    columns: [
      ['visits', '이동', '회'],
      ['reads', '새 합성', '회'],
      ['p50', '그리기 중앙값'],
      ['p95', '그리기 p95'],
      ['display95', '화면 콜백 p95'],
    ],
  },
  'audio-wait': {
    title: '오디오 전환 준비 시간 줄이기',
    description:
      '준비가 늦어지면 이미 읽어 둔 소리를 다음 프레임으로 옮기는 변경 전후를 측정했습니다. 이 비교는 추가 지연을 넣지 않은 6회 음소거 시험입니다.',
    columns: faderColumns,
  },
  'live-mix': {
    title: '재생 중 음소거 여섯 번 전환',
    description:
      '영상 디코더를 설정한 횟수에는 첫 재생을 포함합니다. 전환 시간은 편집 요청부터 새 오디오로 넘어간 것을 확인한 화면 갱신까지 측정했습니다. 각 실행에서 여섯 번 전환한 시간의 중앙값과 가장 긴 시간, 재생 중 최대 화면 간격을 기록했습니다.',
    columns: faderColumns,
  },
  'mic-pacing': {
    title: '음향 전환 중 화면 갱신 간격 보정',
    description:
      '같은 재생 검사에서 영상 디코더를 유지한 채 화면 갱신 보정을 활성화하기 전과 후를 비교했습니다. 세 번의 측정만으로 장치 간 차이를 판단하기 어렵습니다.',
    columns: faderColumns,
  },
  'dense-markers': {
    title: '마커 12,000개가 있는 타임라인 확대',
    description:
      '1시간 시퀀스에 9프레임마다 마커를 추가하고 확대를 24회 측정했습니다. 개발 서버에서 입력부터 다음 애니메이션 프레임 콜백까지의 시간입니다.',
    columns: [
      ['groups', '표시 버튼', '개'],
      ['loadMs', '첫 프레임'],
      ['p50', '확대 중앙값'],
      ['p95', '확대 p95'],
    ],
  },
  startup: {
    title: '정적 빌드의 첫 화면과 전송량',
    description:
      '새 페이지를 다섯 개씩 열었습니다. 매번 첫 영상까지 받은 압축된 JS 응답 본문 크기도 비교했습니다. 네트워크 지연과 캐시 상태에 따라 결과가 달라집니다.',
    columns: [
      ['firstUI', '도구 표시'],
      ['firstFrame', '첫 프레임'],
      ['js', 'JS 응답 본문', 'B'],
    ],
  },
}
function navigationTable(task) {
  const data = optional(task + '-paired')
  if (!data) return ''
  const step = task === 'stepping'
  const { title, description, columns } = measurements[task] ?? {
    title: step ? '컷 경계를 한 프레임씩 왕복하기' : '정지 화면에서 연달아 색온도 바꾸기',
    description:
      (step
        ? '1080p 두 트랙에서 컷 경계를 넘어 오른쪽 48회, 왼쪽 48회 이동했습니다. 각 입력 뒤 그린 화면을 확인하고 다음 프레임으로 이동했습니다.'
        : '같은 위치의 1080p 두 트랙에서 색온도를 33회 바꿨습니다. 첫 회를 제외한 32회로 시간을 계산했습니다.') +
      ' 미리보기 요청부터 그리기까지 측정했습니다. 입력 응답은 입력 이벤트부터 그린 뒤 처음 실행한 화면 갱신 콜백까지입니다. 임의 위치 탐색과 실제 모니터 표시 지연은 포함하지 않습니다.',
    columns: [
      ['reads', '원본 요청 ' + (step ? '96' : '33') + '회 합계', '회'],
      ['p50', '그리기 중앙값'],
      ['p95', '그리기 p95'],
      ['input95', '입력 응답 p95'],
    ],
  }
  const rows = data.sha
    .map((sha, i) => {
      const values = columns
        .map(([key, , unit]) => {
          const row = data.medians.find((x) => x.key === key)
          const v = Number(i ? row.current : row.baseline)
          return '<td>' + (unit ? v + unit : n(v) + 'ms') + '</td>'
        })
        .join('')
      return '<tr><td>' + esc(sha.slice(0, 7)) + '</td>' + values + '</tr>'
    })
    .join('')
  return (
    '<section id="' +
    task +
    '-result"><h2>' +
    title +
    '</h2><p>' +
    description +
    ' 버전별 세 차례의 중앙값을 비교합니다.</p><div class="table-wrap"><table><thead><tr><th>커밋</th>' +
    columns.map(([, label]) => '<th>' + label + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows +
    '</tbody></table></div><a href="' +
    task +
    '-paired.json">' +
    title +
    ' 비교 원자료</a></section>'
  )
}
function retainedTable() {
  const data = optional('retained-paired')
  if (!data) return ''
  const rows = data.groups
    .map((group, i) => {
      const middle = (key) => group.map((t) => t[key]).sort((a, b) => a - b)[1]
      return (
        '<tr><td>' +
        esc(data.sha[i].slice(0, 7)) +
        '</td><td>' +
        n(middle('early') / 2 ** 20) +
        'MiB</td><td>' +
        n(middle('late') / 2 ** 20) +
        'MiB</td><td>' +
        middle('nodes') +
        '</td><td>' +
        middle('listeners') +
        '</td></tr>'
      )
    })
    .join('')
  return (
    '<section id="retained-result"><h2>메모리 정리 후 다시 확인</h2>' +
    '<p>개발 서버에서 같은 1080p 두 트랙을 열고 12곳 탐색, 짧은 재생, 처음으로 복귀를 여덟 차례 반복했습니다. 매번 메모리를 정리했습니다. 두 차례 예열한 뒤 앞 세 번과 뒤 세 번의 JS 힙 중앙값을 구하고, 버전별 세 실행의 중앙값을 표시합니다. 노드와 이벤트 리스너는 뒤 세 번을 사용합니다. GPU와 디코더의 메모리는 별도입니다.</p>' +
    '<div class="table-wrap"><table><thead><tr><th>버전</th><th>초반</th><th>후반</th><th>DOM 노드</th><th>리스너</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></div>' +
    '<a href="retained-paired.json">메모리 재검사 원자료</a></section>'
  )
}
const productionSection =
  productionTable(
    'preview',
    'static-result',
    '배포 빌드에서 재생',
    '두 영상과 음향, 자막을 복원하고 미리보기 해상도를 1080p로 설정했습니다.',
  ) +
  productionTable(
    'grade-30',
    'graded-result',
    '조정 레이어와 3D LUT 적용 후 재생',
    '두 영상 위에 V3 조정 레이어를 올려 색온도와 색조, 노출, 명암을 조절하고 17³ LUT를 적용했습니다.',
  ) +
  denseTable() +
  navigationTable('live-mix') +
  navigationTable('mic-pacing') +
  navigationTable('audio-wait') +
  navigationTable('inspect-cache') +
  navigationTable('dense-selection') +
  navigationTable('mask-rate') +
  navigationTable('sequence-bin') +
  navigationTable('dense-markers') +
  navigationTable('startup') +
  navigationTable('stepping') +
  navigationTable('paused') +
  retainedTable()
const baseline = process.env.BASE_RUN
let comparison = ''
if (baseline) {
  if (!/^[a-zA-Z0-9_-]+$/.test(baseline) || baseline === benchRun)
    throw Error('기준 성능 회차에는 다른 회차 이름을 지정하세요.')
  const first = read('../' + baseline + '/full')
  const change = compare(first, bench)
  writeFileSync(folder + 'comparison.json', JSON.stringify({ baseline, benchRun, ...change }, null, 2))
  const value = (number, unit) =>
    number === null
      ? '미측정'
      : number.toFixed(unit === '%' || unit === '%p' ? 3 : unit === '회' ? 0 : 1) + unit
  const rows = change.rows
    .map((row) => {
      const { label, unit, before, after, change, changeUnit, review, overBudget } = row
      return `<tr><td>${label}</td><td>${value(before, unit)}</td><td>${value(after, unit)}</td><td>${change === null ? '—' : (change > 0 ? '+' : '') + value(change, changeUnit)}</td><td class="${review ? 'alert' : ''}">${overBudget ? '기준 초과' : review ? '재측정' : change === null ? '비교 보류' : '—'}</td></tr>`
    })
    .join('')
  comparison = `<section id="comparison"><h2>연속 재생 변화 · ${esc(baseline)} → ${esc(benchRun)}</h2>
  ${
    change.comparable
      ? `<div class="table-wrap"><table><thead><tr><th>지표</th><th>이전</th><th>이번</th><th>변화</th><th>확인</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p>${first.commit && bench.commit ? '코드 ' + esc(first.commit.slice(0, 7)) + '와 ' + esc(bench.commit.slice(0, 7)) + '을 비교했습니다. ' : ''}같은 측정 환경에서 각 3회 실행했습니다. 지연이나 메모리가 10% 이상 늘거나 제출 누락률이 0.2%p 이상 오르면 재측정을 표시합니다. 오디오 예약 지연과 영상 대기열 고갈도 따로 확인합니다. JS 힙은 재생 직후의 표본이며 브라우저 전체 메모리는 별도입니다.</p>`
      : `<p class="alert">실행 조건이 달라 비교를 보류합니다. 다른 항목은 ${esc(change.mismatches.join(', '))}입니다.</p>`
  }
  <a href="comparison.json">비교 원자료</a></section>`
  console.log(
    '기준 회차',
    baseline,
    change.comparable ? ['재측정 항목', ...change.review] : ['환경 불일치', ...change.mismatches],
  )
}
const zone = optional('zone')?.summary
const location = optional('match')?.summary
const zoneSection =
  zone && suite.some((t) => t.status === 0 && t.name === 'zone')
    ? `<section id="zone-results">
<h2>같은 구간을 다르게 편집한 결과</h2>
<p>3초부터 5초 직전까지 V1만 편집했습니다. 들어내기는 ${zone.gap}장을 비우고, 리플 삭제는 뒤 영상을 당겨 끝이 빕니다. A1 음향은 끝까지 남아 두 결과 모두 ${zone.lift}프레임입니다.</p>
<article>
<nav><button data-zone="lift">들어내기</button><button data-zone="ripple">리플 삭제</button><button id="jump-zone">4초 지점 비교</button></nav>
<video id="zone" controls muted playsinline preload="metadata" aria-label="들어내기와 리플 삭제 영상 비교"></video>
<p id="zone-note" aria-live="polite"></p>
<small>출력 파일을 바꾸면 같은 시각으로 돌아갑니다. WAV ${zone.unchangedWavBytes.toLocaleString('ko-KR')}바이트가 편집 전후 일치했습니다.</small>
</article></section>`
    : ''
const passed = (name) => suite.some((t) => t.name === name && t.status === 0)
const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Framecut · 로컬 검증 결과</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1080px;background:#101114;color:#f3f5f9;font:15px/1.6 system-ui,sans-serif;padding:36px 4%;font-variant-numeric:tabular-nums}
h1{font-size:clamp(25px,4vw,42px);line-height:1.3;margin-bottom:7px;letter-spacing:-.04em}h2{font-size:21px;margin-bottom:8px}h3{font-size:15px}
a,em,header{font-style:normal;color:#71ebc4}p,small{color:#b2b6c1;margin:5px 0 12px}section{margin:28px 0;border-top:1px solid #35363d;padding-top:10px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:20px}.cards div,article{border:1px solid #2e3037;background:#1b1c22;padding:15px;border-radius:11px}.cards strong{font-size:26px;display:block}
figure{margin:16px 0}.bars{display:flex;gap:4px;height:175px;align-items:end;padding:0 6px;border-bottom:1px solid #464955;background:repeating-linear-gradient(0deg,#282932 0px,#282932 1px,transparent 1px,transparent 25%)}
.bars b{flex:1;height:100%;display:flex;align-items:end;gap:2px}.bars i{flex:1;background:#9ca9ce;border-radius:3px 3px 0 0}.bars i+i{background:#5ae0b9}.bars b:hover{background:#2a3137}
nav{display:flex;gap:8px;flex-wrap:wrap}button{cursor:pointer;background:#24262d;padding:8px 13px;border:1px solid #3c3f49;color:white;border-radius:6px}button[aria-pressed=true]{background:#18372e;border-color:#55cda5;color:#8bf2d4}
.chart{width:100%;height:150px;margin-top:16px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px;text-align:right;white-space:nowrap}td,th{padding:10px;border-bottom:1px solid #33363d}th{color:#b3b7c1}th:first-child,td:first-child{text-align:left}
.tests{display:flex;flex-wrap:wrap;gap:6px}.tests span{background:#1b2826;padding:5px 10px;border-radius:6px;color:#bde7d9;font-size:13px}.tests .bad{color:#ffbca3;background:#3a2324}
.alert{color:#ffbd83}#zone{width:100%;display:block;max-height:320px;background:#0b0d10;margin:14px auto;border-radius:6px}
${reviewStyle}
</style></head><body>
<header>FRAMECUT　 /　검증 기록 ${esc(run)}</header>
<h1>프레임과 소리로 확인한 편집 결과</h1>
<p>${esc(bench.cpu)} · 메모리 ${Math.round(bench.ram / 2 ** 30)}GB · Chrome ${esc(bench.chrome)} 헤드리스 · 1440 × 900</p>
<div class="cards">
<div>브라우저 과제 통과<strong>${suite.filter((t) => t.status === 0).length} / ${suite.length}</strong></div>
<div>원본 프레임 일치<strong>${check.framesChecked - check.badFrames} / ${check.framesChecked}</strong></div>
<div>재생 중 제출 누락<strong>${total('missed')} / ${total('drawn') + total('missed')}</strong></div>
<div>오디오 예약 지연<strong>${total('underruns')}회</strong></div>
</div>
<section><h2>4K 원본 탐색과 편집용 프록시</h2>
<p>3840 × 2160, 30fps, 키프레임 간격 120프레임의 합성 영상 6초에서 같은 25곳을 탐색했습니다. 미리보기 캔버스는 720p입니다.</p>
<article><strong style="color:#acb9df">원본 p95　${n(proxy.before.p95)}ms</strong>　<em>프록시 p95　${n(proxy.after.p95)}ms</em>
<figure><small>${max}ms</small><div class="bars">${pairs.map(([a, b], i) => '<b title="' + (i + 1) + '회　' + n(a) + 'ms → ' + n(b) + 'ms"><i style="height:' + (a / max) * 100 + '%"></i><i style="height:' + (b / max) * 100 + '%"></i></b>').join('')}</div><small>0ms　·　왼쪽부터 탐색 순서 1~25</small></figure>
<p>긴 변 960px 프록시를 만드는 데 ${n(proxy.generate)}ms가 걸렸습니다. 전환 전후 1080p 내보내기 파일의 디코딩 결과가 ${proxy.exportWithProxy === proxy.exportWithoutProxy ? '일치합니다.' : '다릅니다.'}</p></article></section>
<section><h2>개발 서버에서 두 영상 동시 재생</h2>
<p>1080p30 영상 두 개, 오디오 두 개, 자막, 12컷을 60초씩 세 번 재생했습니다. 탐색은 매회 재생 전에 50번 진행했습니다. 연속 재생 수치는 ${esc(benchRun)}회차에서 측정했습니다.</p>
<article><nav>${results.map((r, i) => '<button data-run="' + i + '">' + r.n + '회차</button>').join('')}</nav>
<svg class="chart" id="plot" viewBox="0 0 800 150" preserveAspectRatio="none" aria-label="재생 시간에 따른 캔버스 제출 간격"></svg>
<p id="summary"></p>
<div class="table-wrap"><table><thead><tr><th>실행</th><th>누락</th><th>최대 간격</th><th>탐색 p50</th><th>p95</th><th>p99</th></tr></thead>
${results.map((r) => '<tr><td>' + r.n + '회차</td><td>' + r.missed + '장</td><td>' + n(r.maxGap) + 'ms</td><td>' + n(r.seek.p50) + 'ms</td><td>' + n(r.seek.p95) + 'ms</td><td>' + n(r.seek.p99) + 'ms</td></tr>').join('')}</table></div></article>
<p>수치는 브라우저에서 캔버스에 그리기를 요청한 시점 기준입니다. 모니터에 실제 표시된 시각과 스피커로 들린 소리의 지연은 계측하지 않았습니다.</p></section>
${comparison}
${productionSection}
${zoneSection}
${audioSection}
${audioReview(folder, pitch, loudness)}
<section><h2>편집과 출력</h2>
${location?.locations ? '<p>원본 31번과 33번 프레임을 두 배 역재생한 시퀀스에서 ' + location.locations.join('번과 ') + '번으로 찾았습니다. 소스 IN·OUT을 유지한 채 원본 프레임 번호를 직접 확인했습니다.</p>' : ''}
${repeat ? '<p>15프레임 반복 구간에서 소리 간격은 ' + repeat.intervals.join(' · ') + ' 샘플입니다. 기준은 48kHz에서 24,000샘플입니다. 화면 번호 불일치 ' + repeat.wrong + '건, 한 프레임 반복 시 오디오 예약 지연 ' + repeat.tiny.underruns + '회입니다.</p>' : ''}
${revised ? '<p>재생 중 영상과 소리를 ' + revised.handoffs + '회 교체했습니다. 변경부터 화면 반영까지 최대 ' + n(Math.max(...revised.switchMs)) + 'ms, 제출 누락 ' + revised.missed + '장, 오디오 예약 지연 ' + revised.underruns + '회입니다. 출력 직전의 오디오 신호를 다섯 구간에서 확인했습니다.</p>' : ''}
${cuts ? '<p>재생 중 분할·취소 ' + cuts.steps + '회에 걸린 시간은 p95 ' + n(cuts.p95) + 'ms입니다. 캔버스 제출 누락 ' + cuts.missed + '장, 오디오 예약 지연 ' + cuts.underruns + '회입니다.</p>' : ''}
${layers ? '<p>1080p 영상 4개를 한 화면에 배치한 뒤 ' + layers.seeks + '회 탐색했습니다. p95 ' + n(layers.p95) + 'ms, 원본 프레임 번호 불일치 ' + layers.failures.length + '건입니다.</p>' : ''}
${live ? '<p>재생 중 클립을 ' + live.count + '회 선택했습니다. 마우스를 누른 시점부터 선택 상태를 다음 애니메이션 프레임에서 확인하기까지 p95 ' + n(live.p95) + 'ms, 제출 누락 ' + live.missed + '장, 오디오 예약 지연 ' + live.underruns + '회입니다.</p>' : ''}
<p>한 시간, 1,000개 클립에서 확대 조작 p95 ${n(large.p95)}ms. 재생을 멈춘 상태에서 분할과 실행 취소 100회 후 다음 화면 갱신까지 p95 ${n(gestures.p95)}ms.</p>
<p>18초 영상에서 자막은 ${check.caption[0]}~${check.caption[1]}프레임에 표시됐습니다. AAC를 독립 디코딩한 신호와 플래시의 최대 오차는 ${Math.max(...check.clickOffsetMs.map(Math.abs))}ms입니다.</p>
<div class="tests">${suite.map((t) => '<span class="' + (t.status === 0 ? 'ok' : 'bad') + '">' + (t.status === 0 ? '✓ ' : '× ') + esc(labels[t.name] || t.name) + '</span>').join('')}</div>
<p>AI 응답은 모의 모델을 사용했습니다. MCP는 실제 로컬 SDK끼리 통신했습니다. 실계정, 실사용자 평가와 장시간 실사 소스의 성능은 미검증입니다.</p>
${music ? `<p id="music-proof"><a href="Altitude.mp4">음악에 맞춘 여행 영상 32초</a>　<a href="Altitude.framecut" download>편집할 수 있는 백업</a>　<a href="montage-preview.json">검사 원자료</a><br>강세에 맞춘 ${Number(music.starts.length)}컷입니다. 원본과 출력의 ${Number(music.frames)}프레임을 64×36으로 축소한 뒤 프레임별 RGB 절대 오차 평균의 최댓값은 ${Number(music.worst).toFixed(3)}/255였습니다. 음악을 대조한 다섯 지점의 최소 상관계수는 ${Math.min(...music.windows.map((w) => Number(w.correlation))).toFixed(5)}입니다.</p>` : ''}
${studio ? `<p id="studio-proof"><a href="Studio.mp4">멀티캠 실습 결과 30초</a>　<a href="Studio.framecut" download>편집 가능한 실습 백업</a><br>백업에서 복원한 4개 시점의 영상입니다. 2초 9프레임에 4번 카메라로 전환합니다. 영어 자막을 넣고 미리보기와 출력의 ${studio.frames.length}개 지점, 음악의 ${studio.music.length}개 지점을 대조했습니다.</p>` : ''}
${passed('tour') ? '<a href="Dolomiti.mp4">편집 예제 30초</a>　<a href="Dolomiti.framecut" download>프로젝트 백업</a>　' : ''}${passed('showcase') ? '<a href="showcase.mp4">가로 30초</a>　<a href="portrait.mp4">세로 30초</a>　' : ''}${passed('m1') ? '<a href="m1.mp4">프레임 검사용 18초</a>　' : ''}<a href="${esc(fullFile)}">원자료</a></section>
<script>
const sets=${JSON.stringify(results.map((r) => r.gaps.map((n) => +n.toFixed(2))))},high=${Math.max(110, Math.ceil(Math.max(...longest)))}; 
const buttons=document.querySelectorAll('[data-run]')
function show(i){
buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
const v=sets[i],max=Math.max(...v),where=v.indexOf(max),at=v.slice(0,where).reduce((s,x)=>s+x,0)/1000
const y=x=>150-x/high*150
const points=v.map((x,j)=>(j*800/v.length).toFixed(1)+','+y(x).toFixed(1)).join(' ')
document.querySelector('#plot').innerHTML='<path stroke="#784746" d="M0 '+y(100)+'H800"/><polyline stroke="#60d6b2" stroke-width=".9" fill="none" points="'+points+'"/><circle fill="#ffd887" r="4" cx="'+where*800/v.length+'" cy="'+y(max)+'"/>'
document.querySelector('#summary').textContent='0~60초 동안의 프레임 제출 간격입니다. 붉은 선은 100ms 기준이며 가장 긴 간격은 약 '+at.toFixed(2)+'초 지점의 '+max.toFixed(1)+'ms입니다.'
}
buttons.forEach((b,i)=>b.onclick=()=>show(i));show(0)
if(document.querySelector('#zone-results')){
 const player=document.querySelector('#zone')
 const tabs=document.querySelectorAll('[data-zone]')
 function switchVideo(btn){
   if(btn.getAttribute('aria-pressed')==='true')return
   const t=player.getAttribute('src')?player.currentTime:2.5, playing=!player.paused
   tabs.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)))
   player.src='zone-'+btn.dataset.zone+'.mp4'
   player.currentTime=Math.min(t,9.99)
   document.getElementById('zone-note').textContent=btn.dataset.zone==='lift'?'4초에는 영상이 비어 있고 5초부터 원래 위치의 영상이 이어집니다.':'4초에 원본 6초의 장면이 보입니다. 8초부터 소리만 남습니다.'
   if(playing)player.play().catch(()=>{})
 }
 tabs.forEach(btn=>btn.onclick=()=>switchVideo(btn))
 document.getElementById('jump-zone').onclick=()=>{player.pause();player.currentTime=4}
 switchVideo(tabs[0])
}
if(document.querySelector('#audio-results')){
 const audio=document.querySelector('#sample')
 const choices=document.querySelectorAll('[data-audio]')
 const values=${JSON.stringify([envelope?.aacGain, duck?.levels.map(() => 0), duck?.levels])}
 const files=['volume.mp4','bed.wav','duck.wav']
 const notes=['AAC 디코딩 후 측정한 10개 신호','변화량 0dB의 입력 기준선','기준 트랙을 끄고 WAV로 측정한 10개 신호']
 let selected=-1
 function listen(i){
   if(i===selected)return
   selected=i
   const t=audio.currentTime,playing=!audio.paused
   choices.forEach((btn,k)=>btn.setAttribute('aria-pressed',String(k===i)))
   audio.src=files[i]
   audio.preload='metadata'
   audio.currentTime=Math.min(t,9.99)
   if(playing)audio.play().catch(()=>{})
   const y=v=>10-9*v
   const points=values[i].map((v,k)=>[40+80*k,y(v)])
   document.getElementById('sound-plot').innerHTML=[0,-6,-12].map(v=>'<path d="M32 '+y(v)+'H800" stroke="#3d454e"/><text x="2" y="'+(y(v)+5)+'" fill="#acb2be" font-size="13">'+v+'</text>').join('')+'<polyline points="'+points.map(p=>p.join(',')).join(' ')+'" stroke="#61d4b4" stroke-width="2" fill="none"/>'+points.map(([x,h],k)=>'<circle r="4" cx="'+x+'" cy="'+h+'" fill="#9ff3d8"><title>'+values[i][k].toFixed(2)+' dB</title></circle><text x="'+(x-10)+'" y="148" fill="#939fae" font-size="12">'+(k+.5)+'s</text>').join('')+'<path id="needle" stroke="#ff927c" d="M0 0V130"/>'
   document.getElementById('sound-label').textContent=notes[i]+' · 최저 '+Math.min(...values[i]).toFixed(2)+' dB'
   indicate()
 }
 function indicate(){document.querySelector('#needle')?.setAttribute('transform','translate('+Math.min(800,80*audio.currentTime)+' 0)')}
 audio.ontimeupdate=indicate
 choices.forEach((btn,i)=>btn.onclick=()=>listen(i))
 listen(0)
}
${reviewScript}
</script></body></html>`
writeFileSync(folder + 'performance.html', html)
console.log(folder + 'performance.html')
