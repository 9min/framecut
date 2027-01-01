import { scopeNames, type ScopeMode } from './scope-types.ts'
import { isOutputRate, isBitrateMbps } from './output-rates.ts'
import type { Transport } from './commands.ts'
import { tc, FPS, type Project } from './model.ts'
import { sequenceUsagePage } from './sequence-uses.ts'
import { trackSelection } from './selection.ts'
import { sourceUses } from './match.ts'

const panels = {
  project: '프로젝트',
  keys: '키보드 단축키',
  mixer: '오디오 믹서',
  exchange: '컷 목록 교환',
  tracks: '트랙 관리',
  normalize: '피크 정규화',
  duck: '오디오 덕킹',
  proxy: '프록시 관리',
  queue: '렌더 대기열',
  gaps: '빈 구간 닫기',
  montage: '마커에 자동 배치',
  markerList: '마커 목록',
  mask: '마스크 추적',
  polygon: '다각형 마스크',
  sequencePath: '시퀀스 경로',
  sequenceUses: '시퀀스 사용 위치',
  sequenceCatalog: '시퀀스 관리',
  colorPresets: '색상 프리셋',
  matchColor: '색 맞추기',
  whiteBalance: '화이트 밸런스',
  cameraAudio: '멀티캠 오디오',
}

export function viewRequest(text: string): Transport | undefined {
  if (text.trim().includes('\n')) return
  const project = text
    .trim()
    .match(/^(?:최근\s*)?(?:(.+?)\s+)?프로젝트\s*(찾기|검색|복제|사본\s*만들기)(?:\s*해줘)?$/)
  if (project)
    return {
      type: 'prepare_project',
      action: /찾기|검색/.test(project[2]) ? 'find' : 'duplicate',
      title: project[1]?.trim(),
    }
  const line = text.trim().replace(/\s+/g, '').replace(/해줘$/, '')
  const proofRequest = line.match(
    /^(?:출력|렌더)(?:결과)?(\d+)번(?:(\d+)번째(?:프레임|화면))?(?:보기|확인|열기)$/,
  )
  if (proofRequest)
    return {
      type: 'preview_render',
      job: Number(proofRequest[1]),
      ...(proofRequest[2] ? { frame: Number(proofRequest[2]) } : {}),
    }
  const track = line.match(/^([VAT][1-8])?(?:현재위치|재생헤드)?(이전|이후|앞쪽|뒤쪽)클립선택$/i)
  if (track)
    return {
      type: 'track_select',
      direction: track[2] === '이전' || track[2] === '앞쪽' ? 'backward' : 'forward',
      ...(track[1] ? { lane: track[1].toUpperCase() as import('./model.ts').Clip['lane'] } : {}),
    }
  if (/^(?:타임라인|사용한원본만|사용원본만|시퀀스)백업(?:준비)?$/.test(line))
    return { type: 'prepare_project', action: 'archive' }
  const point = line.match(/^(이전|다음)(컷|편집점|마커)(?:으로|로)?(?:이동)?$/)
  if (point)
    return {
      type: 'jump',
      to:
        point[2] === '마커'
          ? point[1] === '이전'
            ? 'previousMarker'
            : 'nextMarker'
          : point[1] === '이전'
            ? 'previousPoint'
            : 'nextPoint',
    }
  const edge = line.match(/^(?:구간)?(시작|끝|인|아웃|in|out)(?:지점)?(?:으로|로)?이동$/i)
  if (edge) return { type: 'jump', to: /^(시작|인|in)$/i.test(edge[1]) ? 'in' : 'out' }
  if (/^(?:현재|재생위치)(?:컷|클립)(?:으로|로)?구간(?:설정|지정)$/.test(line))
    return { type: 'mark_range', source: 'clip' }
  if (/^선택(?:한)?(?:컷|클립|항목|영역)?(?:으로|로)?구간(?:설정|지정)$/.test(line))
    return { type: 'mark_range', source: 'selection' }
  const seconds = '(\\d+(?:\\.\\d+)?)초'
  const head = line.match(new RegExp('^' + seconds + '(?:로|에)(?:이동|탐색)$'))
  if (head) return { type: 'seek', frame: Math.round(+head[1] * FPS) }
  const mark = line.match(new RegExp('^' + seconds + '부터' + seconds + '까지구간(?:설정|지정)$'))
  if (mark) return { type: 'range', a: Math.round(+mark[1] * FPS), b: Math.round(+mark[2] * FPS) }
  if (/^(?:영상)?스코프(?:끄기|닫기)$/.test(line)) return { type: 'scopes', mode: 'off' }
  const chart = line.match(
    /^(영상스코프|스코프|밝기파형|RGB퍼레이드|벡터스코프|히스토그램)(?:열기|보기|켜기)?$/i,
  )
  if (chart) {
    const modes: Record<string, ScopeMode> = {
      rgb퍼레이드: 'parade',
      벡터스코프: 'vectorscope',
      히스토그램: 'histogram',
    }
    return { type: 'scopes', mode: modes[chart[1].toLowerCase()] ?? 'waveform' }
  }
  if (/^(?:현재|기준)?화면(?:고정|비교시작|고정하고비교)$/.test(line))
    return { type: 'comparison', action: 'capture' }
  if (/^(?:화면)?비교(?:닫기|종료)$/.test(line)) return { type: 'comparison', action: 'close' }
  if (/^(?:화면)?나란히보기$/.test(line)) return { type: 'comparison', action: 'layout', layout: 'side' }
  const compare = line.match(/^(좌우|상하)분할(?:비교)?(?:(100|[1-9]?\d)%)?$/)
  if (compare)
    return {
      type: 'comparison',
      action: 'layout',
      layout: compare[1] === '좌우' ? 'vertical' : 'horizontal',
      position: compare[2] ? Number(compare[2]) : 50,
    }
  const color = line.match(/^미리보기색(?:상)?보정(끄기|켜기)$/)
  if (color) return { type: 'preview_color', on: color[1] === '켜기' }
  if (/^(?:구간|선택구간)(?:사전|미리)렌더(?:링)?(?:시작)?$/.test(line))
    return { type: 'preview_render_range', action: 'build' }
  if (/^(?:구간|선택구간)(?:사전|미리)렌더(?:링)?(?:취소|삭제|지우기)$/.test(line))
    return { type: 'preview_render_range', action: 'clear' }
  const preview = line.match(/^미리보기(?:재생)?(30|60)(?:fps|프레임)$/i)
  if (preview) return { type: 'preview_rate', fps: Number(preview[1]) as 30 | 60 }
  const quality = line.match(/^미리보기(?:해상도)?(360|540|720|1080)p?$/i)
  if (quality) return { type: 'quality', size: +quality[1] as 360 | 540 | 720 | 1080 }
  const toggle = line.match(/^(구간반복|반복|안전영역|스냅)(켜기|끄기)$/)
  if (toggle)
    return {
      type: toggle[1] === '스냅' ? 'snap' : toggle[1] === '안전영역' ? 'guides' : 'repeat',
      on: toggle[2] === '켜기',
    }
  if (/^(미디어(?:에만)?|원본|파일)가져오기$/.test(line))
    return { type: 'prepare_import', destination: 'media' }
  if (/^타임라인에?가져오기$/.test(line)) return { type: 'prepare_import', destination: 'timeline' }
  if (line === '구간해제') return { type: 'clear_range' }
  if (line === '재생') return { type: 'play' }
  const scan = line.match(/^(역방향|역|정방향)?(?:([124])배속?)?재생$/)
  if (scan) {
    const speed = (scan[1]?.startsWith('역') ? -1 : 1) * Number(scan[2] ?? 1)
    return { type: 'play', speed: speed as -4 | -2 | -1 | 1 | 2 | 4 }
  }
  if (line === '일시정지' || line === '재생정지') return { type: 'pause' }
  if (line === '원본프레임찾기') return { type: 'match_frame' }
  if (/^(?:멀티캠|멀티캠편집)(?:실습|샘플|예제)열기$/.test(line))
    return { type: 'prepare_sample', sample: 'studio' }
  if (line === '여행필름샘플열기') return { type: 'prepare_sample', sample: 'travel' }
  if (line === '세로버전비교') return { type: 'compare_vertical' }
  if (/^(?:구간)?(?:언어|자막트랙)별(?:MP4)?(?:일괄)?내보내기(?:준비)?$/i.test(line)) {
    return {
      type: 'prepare_export',
      format: 'mp4',
      size: 1080,
      useRange: line.startsWith('구간'),
      editions: 'all',
    }
  }
  const review = line.match(/^(T[1-8])?자막(?:가독성)?검사$/i)
  if (review)
    return {
      type: 'review_captions',
      lane: review[1]?.toUpperCase() as import('./tracks.ts').TextLane | undefined,
      show: true,
    }
  const inspect = line.match(
    /^(구간)?(?:(\d{2}(?:\.\d{1,3})?)fps)?(?:MP4)?출력(\d{1,9})(?:번|번째)?프레임확인$/i,
  )
  if (inspect) {
    const fps = Number(inspect[2] ?? 30)
    if (!isOutputRate(fps) || Number(inspect[3]) < 1) return
    return {
      type: 'prepare_export',
      format: 'mp4',
      size: 1080,
      useRange: !!inspect[1],
      fps,
      inspectFrame: Number(inspect[3]),
    }
  }
  const movie = line.match(
    /^(구간)?(?:(언어|자막트랙)별)?(?:(\d{2}(?:\.\d{1,3})?)(?:fps|프레임))?(?:(\d{1,3}(?:\.\d)?)Mbps)?(?:MP4)?(?:일괄)?내보내기(?:준비)?$/i,
  )
  if (movie && (movie[3] || movie[4])) {
    const rate = movie[3] ? Number(movie[3]) : undefined
    const bitrateMbps = movie[4] ? Number(movie[4]) : undefined
    if (rate !== undefined && !isOutputRate(rate)) return
    if (bitrateMbps !== undefined && !isBitrateMbps(bitrateMbps)) return
    return {
      type: 'prepare_export',
      size: 1080,
      format: 'mp4',
      useRange: !!movie[1],
      ...(rate ? { fps: rate } : {}),
      ...(bitrateMbps ? { bitrateMbps } : {}),
      ...(movie[2] ? { editions: 'all' as const } : {}),
    }
  }
  const out = line.match(/^(구간)?(MP4|WAV|PNG)내보내기(?:준비)?$/i)
  if (out)
    return {
      type: 'prepare_export',
      size: 1080,
      format: out[2].toLowerCase() as 'mp4' | 'wav' | 'png',
      useRange: !!out[1],
    }
  for (const [key, label] of Object.entries(panels)) {
    if (line === label.replaceAll(' ', '') + '열기')
      return { type: 'open_panel', name: key as keyof typeof panels }
  }
}

export function describeView(c: Transport, p: Project, head: number): string {
  const span = (a: number, b: number) => tc(a) + ' → ' + tc(b)
  switch (c.type) {
    case 'jump':
      return (
        {
          previousPoint: '이전 편집점',
          nextPoint: '다음 편집점',
          previousMarker: '이전 마커',
          nextMarker: '다음 마커',
          in: '구간 시작',
          out: '구간 끝',
        }[c.to] + (c.to.endsWith('Marker') ? '로 이동' : '으로 이동')
      )
    case 'mark_range':
      return (c.source === 'clip' ? '재생 위치의 영상' : '선택 항목 전체') + '에 맞춰 구간 설정'
    case 'track_select': {
      const { keys, frame } = trackSelection(p, c, head)
      return (
        (c.lane ?? '전체 트랙') +
        ' · ' +
        tc(frame) +
        (c.direction === 'backward' ? ' 이전' : ' 이후') +
        ' 클립 ' +
        keys.length +
        '개 선택'
      )
    }
    case 'seek':
      return '재생 위치 · ' + tc(c.frame)
    case 'range':
      return '구간 설정 · ' + span(c.a, c.b)
    case 'clear_range':
      return '재생 구간 해제'
    case 'guides':
    case 'repeat':
    case 'snap':
      return { guides: '안전 영역', repeat: '반복 재생', snap: '스냅' }[c.type] + (c.on ? ' 켜기' : ' 끄기')
    case 'comparison': {
      if (c.action === 'close') return '화면 비교 닫기'
      const layout =
        c.layout && { vertical: '좌우 분할', horizontal: '상하 분할', side: '나란히 보기' }[c.layout]
      return [
        c.action === 'capture' ? '현재 화면 고정' : '화면 비교',
        layout,
        c.position !== undefined ? c.position + '%' : '',
        c.swap === undefined ? '' : c.swap ? '기준을 뒤로' : '기준을 앞으로',
      ]
        .filter(Boolean)
        .join(' · ')
    }
    case 'scopes':
      return c.mode === 'off' ? '영상 스코프 닫기' : scopeNames[c.mode] + ' 열기'
    case 'preview_color':
      return '미리보기 색 보정 ' + (c.on ? '켜기' : '끄기') + ' · 내보내기에는 보정 적용'
    case 'preview_render_range':
      return c.action === 'build' ? '지정 구간 미리 렌더' : '구간 미리 렌더 지우기'
    case 'preview_rate':
      return '미리보기 · ' + c.fps + 'fps로 전환하고 일시 정지'
    case 'quality':
      return '미리보기 해상도 · ' + c.size + 'p'
    case 'zoom':
      return '타임라인 확대 · ' + c.factor + '배'
    case 'open_panel':
      return panels[c.name] + ' 열기'
    case 'preview_render':
      return '출력 결과 ' + c.job + '번 열기 · ' + (c.frame ?? 1) + '번째 프레임'
    case 'find_sequence': {
      const page = sequenceUsagePage(p, c.sequence, c.sourceFrame, c.offset)
      return [
        page.name + ' · 메인 사용 구간 ' + page.total + '개',
        ...page.uses.map((x) => x.lane + ' ' + span(x.a, x.b) + (x.hidden ? ' · 숨김' : '')),
      ].join('\n')
    }
    case 'open_source':
    case 'find_source': {
      const asset = p.assets.find((a) => a.id === c.asset)
      if (!asset) throw Error('지정한 미디어를 찾을 수 없습니다.')
      if (c.type === 'open_source')
        return (
          '소스 모니터 · ' +
          asset.name +
          (c.colorFrame !== undefined ? ' · 원본 색 보정 ' + tc(c.colorFrame) : '') +
          (c.span ? '\n원본 구간 ' + span(c.span.a, c.span.b) : '')
        )
      const uses = sourceUses(p, c.asset, c.sourceFrame)
      const offset = c.offset ?? 0
      return [
        asset.name + ' ' + tc(c.sourceFrame) + ' · 사용 구간 ' + uses.length + '개',
        ...uses.slice(offset, offset + 100).map((u) => u.lane + ' ' + span(u.a, u.b)),
      ].join('\n')
    }
    case 'match_frame':
      return (
        '원본 프레임 열기 · ' +
        tc(c.frame ?? head) +
        (c.clipId ? ' · ' + (p.clips.find((x) => x.id === c.clipId)?.lane ?? '클립 없음') : '')
      )
    case 'play':
      return !c.speed || c.speed === 1
        ? '미리보기 재생'
        : (c.speed < 0 ? '역방향' : '정방향') + ' ' + Math.abs(c.speed) + '배속 · 음소거 재생'
    case 'pause':
      return '미리보기 일시 정지'
    case 'transcribe':
      return '음성으로 편집 창 열기'
    case 'compare_vertical':
      return '세로 버전 비교 열기'
    case 'review_captions':
      return (c.lane ?? p.tracks?.target ?? 'T1') + ' 자막 가독성 검사 열기'
    case 'prepare_project':
      if (c.action === 'archive') return '타임라인 백업 · 포함할 원본과 제외할 원본 확인'
      return (
        (c.action === 'duplicate' ? '프로젝트 사본 이름 확인' : '최근 프로젝트 찾기') +
        (c.title ? ' · ' + c.title : '')
      )
    case 'prepare_sample':
      return (c.sample === 'studio' ? '멀티캠 실습' : '여행 필름 샘플') + '을 새 프로젝트로 열기'
    case 'prepare_import':
      return c.destination === 'media'
        ? '직접 파일을 선택해 미디어에만 추가'
        : '직접 파일을 선택해 V1과 A1 끝에 추가'
    case 'prepare_export':
      if (c.format === 'png') return '저장 창 열기 · PNG · ' + c.size + 'p · 현재 프레임 ' + tc(head)
      return [
        '저장 창 열기',
        (c.format ?? 'mp4').toUpperCase(),
        c.format === 'wav' ? '오디오' : c.size + 'p',
        ...(c.fps ? [c.fps + ' fps'] : []),
        ...(c.inspectFrame ? [c.inspectFrame + '번째 프레임 확인'] : []),
        ...(c.bitrateMbps ? [c.bitrateMbps + ' Mbps'] : []),
        c.useRange ? '선택 구간' : '전체',
        ...(c.editions
          ? [
              'ZIP',
              c.editions === 'all'
                ? '숨긴 트랙 포함 · 언어별'
                : c.editions.map((v) => (v === 'clean' ? '현재 자막 제외' : v)).join(', '),
            ]
          : []),
        ...(c.checkAudio ? ['음량 검수'] : []),
      ].join(' · ')
  }
}
