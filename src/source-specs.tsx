import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { codecLabel, frameLabel, readInfo } from './media-info.ts'
import type { Asset } from './model.ts'
import './source-specs.css'

// Older local projects and bundled examples do not have stored metadata.
// Only open these files when the creator explicitly expands this section.
async function lookup(asset: Asset, file?: Blob) {
  const { ALL_FORMATS, BlobSource, Input, UrlSource } = await import('./codecs.ts')
  const demo = asset.url?.startsWith('/demo/') && new URL(asset.url, location.origin)
  const source = file
    ? new BlobSource(file)
    : demo && demo.origin === location.origin
      ? new UrlSource(demo)
      : null
  if (!source) throw Error()
  const input = new Input({ source, formats: ALL_FORMATS })
  try {
    const [v, a, size] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      source.getSize(),
    ])
    const track = v || a
    if (!track) throw Error()
    const seconds = (await track.computeDuration()) - Math.max(0, await track.getFirstTimestamp())
    return await readInfo(size, seconds, v, a)
  } finally {
    input.dispose()
  }
}
const short = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
const bitrate = (n: number) => (n >= 1000000 ? short(n / 1000000) + ' Mbps' : short(n / 1000) + ' kbps')
export function SourceSpecs({ asset, file }: { asset: Asset; file?: Blob }) {
  const [info, set] = useState(asset.info)
  const [status, report] = useState('')
  const rate = frameLabel(info)
  const video = info?.videoCodec && codecLabel(info.videoCodec)
  const audio = [
    info?.audioCodec && codecLabel(info.audioCodec),
    info?.sampleRate && info.sampleRate / 1000 + ' kHz',
    info?.channels && info.channels + '채널',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <details
      className="source-specs"
      onToggle={(e) => {
        if (!e.currentTarget.open || info || status === '원본을 읽고 있습니다.') return
        report('원본을 읽고 있습니다.')
        void lookup(asset, file).then(set, () => report('원본 정보를 읽을 수 없습니다. 다시 열어 주세요.'))
      }}
    >
      <summary>
        <b>원본 정보</b>
        <span>{[video, rate, !video && audio].filter(Boolean).join(' · ')}</span>
        <ChevronDown size={14} />
      </summary>
      {info ? (
        <div>
          <dl>
            {video && (
              <div>
                <dt>영상 코덱</dt>
                <dd>{video}</dd>
              </div>
            )}
            {rate && (
              <div>
                <dt>프레임 속도</dt>
                <dd>{rate}</dd>
              </div>
            )}
            {audio && (
              <div>
                <dt>오디오</dt>
                <dd>{audio}</dd>
              </div>
            )}
            <div>
              <dt>파일 크기</dt>
              <dd>
                {info.bytes >= 1000000
                  ? short(info.bytes / 1000000) + ' MB'
                  : short(info.bytes / 1000) + ' kB'}
              </dd>
            </div>
            {info.containerBps && (
              <div>
                <dt>파일 평균 비트레이트</dt>
                <dd>약 {bitrate(info.containerBps)}</dd>
              </div>
            )}
          </dl>
          {rate && (
            <p>
              원본 앞부분 {info.sampledFrames}개 프레임의 시각을 조사했습니다.{' '}
              {info.unevenTiming ? '간격이 일정하지 않아 구간 평균을 표시합니다. ' : ''}편집 기준은
              30fps입니다.
              {(info.estimatedFps || 0) > 30.5 &&
                ' 움직임을 확인할 때 Shift+P로 미리보기를 60fps로 바꿀 수 있습니다.'}
            </p>
          )}
        </div>
      ) : (
        <p role="status">{status}</p>
      )}
    </details>
  )
}
