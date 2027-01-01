import { X } from 'lucide-react'
import { tc } from './model.ts'
import { proxyRate } from './proxy-format.ts'
import type { HealthProps, playbackReport } from './playback-health.tsx'

export function PlaybackDetail({
  close,
  reading,
  compare,
  comparison,
  showColor,
  changeColor,
  playing,
  rate,
  changeRate,
  quality,
  total,
  resize,
  seek,
  proxies,
  manageProxies,
  hasRange,
  prepare,
  cache,
}: Omit<HealthProps, 'id' | 'engine'> & {
  cache?: import('./preview-cache.ts').RangeReport
  close: () => void
  reading: ReturnType<typeof playbackReport>
}) {
  const lower = [720, 540, 360].find((n) => n < quality)
  return (
    <section id="playback-report" aria-label="재생 통계">
      <div className="playback-heading">
        <strong>{playing ? '재생 중' : reading ? '마지막 재생' : '재생 상태'}</strong>
        <span>
          {reading?.resolution || quality}p · {reading?.rate ?? rate} fps
        </span>
        <button className="icon" aria-label="재생 상태 닫기" onClick={close}>
          <X size={15} />
        </button>
      </div>
      <div className="preview-rate" role="group" aria-label="미리보기 프레임 속도">
        <span>미리보기</span>
        {([30, 60] as const).map((n) => (
          <button
            key={n}
            aria-label={'미리보기 ' + n + 'fps'}
            aria-pressed={n === rate}
            onClick={() => changeRate(n)}
          >
            {n} fps
          </button>
        ))}
      </div>
      <p>
        변경하면 재생이 멈춥니다. 편집은 30fps로 유지됩니다.
        {rate === 60 &&
          proxies.enabled &&
          proxies.assets.some((a) => proxies.ready[a.id] && proxyRate(proxies.ready[a.id]) === 30) &&
          ' 30fps 프록시가 있습니다. 원본으로 전환하면 더 많은 화면을 볼 수 있습니다.'}
      </p>
      <div className="range-preview">
        <div>
          <strong>구간 미리 렌더</strong>
          <kbd>Alt+Enter</kbd>
        </div>
        {cache ? (
          <div className="range-preview-meta">
            {tc(cache.a)} – {tc(cache.b)} · {cache.size}p · {cache.fps} fps
          </div>
        ) : null}
        {cache?.state === 'rendering' ? (
          <>
            <progress aria-label="구간 렌더 진행률" max={1} value={cache.progress} />
            <span>
              {cache.held ? '재생 중 대기' : '화면 준비 중'} · {Math.floor(cache.progress * 100)}%
            </span>
          </>
        ) : cache?.state === 'ready' ? (
          <span role="status">
            {showColor ? '재생 준비 완료' : '색 보정 꺼짐 · 원본 재생'} · {(cache.bytes / 1048576).toFixed(1)}{' '}
            MiB
          </span>
        ) : cache?.state === 'failed' ? (
          <span role="alert">{cache.error}</span>
        ) : null}
        <p>
          {hasRange ? '선택한 구간의 화면만 준비합니다. ' : 'I와 O로 구간을 지정하세요. '}소리는 현재 믹스를
          사용합니다. 최대 2분 · 128 MiB
        </p>
        <div>
          {cache?.state !== 'rendering' && (
            <button
              disabled={!hasRange || !showColor}
              className="playback-action"
              onClick={() => prepare(false)}
            >
              {cache?.state === 'ready' ? '구간 다시 렌더' : '구간 미리 렌더'}
            </button>
          )}
          {cache && (
            <button className="playback-action" onClick={() => prepare(true)}>
              {cache.state === 'rendering' ? '구간 렌더 취소' : '미리 렌더 지우기'}
            </button>
          )}
        </div>
      </div>
      {reading ? (
        <>
          <dl>
            <dt>캔버스에 그린 프레임</dt>
            <dd data-stat="drawn">{reading.drawn.toLocaleString('ko-KR')}</dd>
            <dt>누락 프레임</dt>
            <dd data-stat="missed" className={reading.missed ? 'warning' : ''}>
              {reading.missed.toLocaleString('ko-KR')}
            </dd>
            <dt>가장 긴 프레임 간격</dt>
            <dd data-stat="maxGap">{reading.drawn < 2 ? '—' : reading.maxGap.toFixed(1) + ' ms'}</dd>
            <dt>영상 대기열 고갈</dt>
            <dd data-stat="starved">{reading.starved}회</dd>
            <dt>오디오 예약 지연</dt>
            <dd data-stat="underruns" className={reading.underruns ? 'warning' : ''}>
              {reading.underruns}회
            </dd>
          </dl>
          <p>재생을 시작할 때마다 새로 집계합니다. 실제 화면과 스피커의 출력 지연은 포함하지 않습니다.</p>
          {reading.firstMissed !== null && reading.firstMissed < total && (
            <button
              className="playback-action"
              onClick={() => {
                close()
                seek(reading.firstMissed!)
              }}
            >
              첫 누락 위치로 이동 · {tc(reading.firstMissed)}
            </button>
          )}
          {lower && (
            <button
              className="playback-action"
              onClick={() => {
                close()
                resize(lower)
              }}
            >
              미리보기만 {lower}p로 낮추기
            </button>
          )}
        </>
      ) : (
        <p>재생하면 프레임 누락과 오디오 예약 지연을 여기에서 확인할 수 있습니다.</p>
      )}
      {!!total && (
        <button
          className="playback-action"
          onClick={() => {
            close()
            compare()
          }}
        >
          {comparison ? '화면 비교 닫기' : '현재 화면 고정하고 비교'} · Shift+B
        </button>
      )}
      {!!total && (
        <button
          className="playback-action"
          onClick={() => {
            close()
            changeColor(!showColor)
          }}
        >
          미리보기 색 보정 {showColor ? '끄기' : '켜기'} · Shift+G
        </button>
      )}
      {!showColor && <p>색상과 LUT만 잠시 껐습니다. 내보낼 때는 보정이 적용됩니다.</p>}
      {!!proxies.assets.length && (
        <button
          className="playback-action"
          onClick={() => {
            close()
            manageProxies()
          }}
        >
          프록시 관리 · {proxies.assets.filter((a) => proxies.ready[a.id]).length} / {proxies.assets.length}{' '}
          준비됨
        </button>
      )}
    </section>
  )
}
