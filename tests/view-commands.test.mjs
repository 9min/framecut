import test from 'node:test'
import assert from 'node:assert/strict'
import { viewRequest, describeView } from '../src/view-commands.ts'
import { agentReply, transport } from '../src/commands.ts'
import { blank, clip, edit } from '../src/model.ts'

test('viewer preview covers every transport command with an explicit action', () => {
  const p = blank()
  p.assets = [{ id: 'a', name: '기준', kind: 'video', frames: 600 }]
  p.clips = [clip(p.assets[0], 0)]
  const nested = edit(p, { type: 'nest', ids: [p.clips[0].id], name: '인터뷰' })
  const samples = [
    '3.5초로 이동',
    '미디어에만 가져오기',
    '타임라인에 가져오기',
    '0.5초부터 2초까지 구간 설정',
    '구간 해제',
    '구간 반복 켜기',
    '미리보기 720p',
    '미리보기 60fps',
    '구간 미리 렌더',
    '구간 미리 렌더 지우기',
    '출력 결과 1번 12번째 프레임 확인',
    '미리보기 색 보정 끄기',
    '미리보기 색상 보정 켜기',
    '영상 스코프 열기',
    'RGB 퍼레이드 보기',
    '히스토그램 열기',
    '벡터스코프',
    '스코프 닫기',
    '기준 화면 고정',
    '좌우 분할 비교 40%',
    '나란히 보기',
    '화면 비교 닫기',
    '미리보기 30프레임',
    '안전 영역 끄기',
    '스냅 켜기',
    '오디오 믹서 열기',
    '화이트 밸런스 열기',
    '원본 프레임 찾기',
    '재생',
    '일시 정지',
    '세로 버전 비교',
    '멀티캠 실습 열기',
    '여행 필름 샘플 열기',
    '구간 WAV 내보내기',
    'PNG 내보내기',
    'T2 자막 가독성 검사',
    '프로젝트 사본 만들기',
    '타임라인 백업 준비',
    '60fps MP4 내보내기',
    '구간 언어별 60프레임 내보내기 준비',
    '여름 인터뷰 프로젝트 찾기',
    '다음 마커',
    '이전 편집점',
    '구간 시작으로 이동',
    '현재 컷으로 구간 지정',
    '선택한 클립으로 구간 설정',
    '이전 클립 선택',
    'V1 이후 클립 선택',
  ].map(viewRequest)
  assert.deepEqual(samples[0], { type: 'seek', frame: 105 })
  assert.deepEqual(samples[3], { type: 'range', a: 15, b: 60 })
  assert.equal(viewRequest('미디어 가져오기\n재생'), undefined)
  samples.push(
    { type: 'zoom', factor: 2 },
    { type: 'open_source', asset: 'a' },
    { type: 'find_source', asset: 'a', sourceFrame: 5 },
    { type: 'find_sequence', sequence: nested.clips[0].sequence, sourceFrame: 5 },
    { type: 'transcribe' },
  )
  for (const x of samples) {
    assert.ok(transport.safeParse(x).success, JSON.stringify(x))
    assert.ok(describeView(x, x.type === 'find_sequence' ? nested : p, 0).length)
  }
  assert.deepEqual(
    new Set(samples.map((x) => x.type)),
    new Set(transport.options.map((x) => x.shape.type.value)),
  )
})
test('model messages must isolate playback and editing, and cannot supply file locations', () => {
  const ask = { message: '화면', operations: [], control: { type: 'prepare_import', destination: 'media' } }
  assert.ok(agentReply.safeParse(ask).success)
  assert.ok(!agentReply.safeParse({ ...ask, operations: [{ type: 'marker', frame: 35 }] }).success)
  for (const key of ['path', 'url', 'code'])
    assert.ok(!agentReply.safeParse({ ...ask, control: { ...ask.control, [key]: 'unused' } }).success)
})
