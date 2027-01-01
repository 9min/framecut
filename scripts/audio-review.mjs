import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// Only synthetic 48 kHz 24-bit WAVs written by our fixture projects.
function samples(folder, file, seconds) {
  const data = readFileSync(folder + file)
  assert.equal(data.toString('ascii', 0, 4), 'RIFF')
  assert.equal(data.readUInt32LE(24), 48000)
  assert.equal(data.readUInt16LE(22), 2)
  assert.equal(data.readUInt16LE(34), 24)
  assert.equal(data.length, 44 + seconds * 48000 * 6)
  return (i) => data.readIntLE(44 + i * 6, 3) / 8388608
}
function waveform(folder, file, pitch) {
  const left = samples(folder, file, pitch ? 5 : 20)
  if (pitch) {
    // 25 ms starting 2 seconds into each 2x render.
    let line = ''
    for (let i = 0; i < 1200; i++) line += (i ? 'L' : 'M') + i + ' ' + (60 - left(i + 96000) * 340).toFixed(2)
    return line
  }
  let bars = ''
  for (let i = 0; i < 1200; i++) {
    let peak = 0
    for (let k = i * 800; k < (i + 1) * 800; k++) peak = Math.max(peak, Math.abs(left(k)))
    if (peak < 0.0001) continue
    bars += 'M' + i + ' ' + (60 - peak * 78).toFixed(2) + 'V' + (60 + peak * 78).toFixed(2)
  }
  return bars
}

function example(kind, folder, entries, description) {
  const controls = entries
    .map(
      ([file, title], i) =>
        '<button data-source="' + file + '" aria-pressed="' + (i === 0) + '">' + title + '</button>',
    )
    .join('')
  const layers = entries
    .map(
      ([file, , label], i) =>
        '<path data-label="' +
        label +
        '" stroke="' +
        (i ? '#65e2b8' : '#a6b9ff') +
        '" d="' +
        waveform(folder, file, kind === 'pitch') +
        '"/>',
    )
    .join('')
  return `<article class="listen" data-kind="${kind}">
  <nav>${controls}</nav>
  <svg role="img" aria-label="${description}" viewBox="0 0 1200 120" preserveAspectRatio="none">
  <line x1="0" y1="60" x2="1200" y2="60" stroke="#40434c"/>
  ${layers}</svg>
  <div><strong aria-live="polite"></strong><small>${description}</small></div>
  <audio controls preload="none" aria-label="${kind === 'pitch' ? '2배속 음높이 비교' : '마스터 음량 비교'}"></audio>
  </article>`
}

export function audioReview(folder, pitch, loudness) {
  if (!pitch || !loudness) return ''
  const level = (x) => x.integrated.toFixed(1) + ' LUFS / ' + x.peak.toFixed(1) + ' dBTP'
  return `<section id="listen">
  <h2>출력한 WAV 비교</h2>
  <p>먼저 볼륨을 낮추세요. 같은 줄의 버튼으로 소리를 전환해도 재생 위치가 유지됩니다. 첫 파형은 음높이를 구별하기 위해 25ms만 확대했습니다. 두 번째는 20초 전체의 피크입니다.</p>
  ${example(
    'pitch',
    folder,
    [
      ['pitch-normal.wav', '일반 2배속', pitch.normal.frequencies[0].toFixed(2) + ' Hz'],
      ['pitch-kept.wav', '음높이 유지 · 2배속 역재생', pitch.result.frequencies[0].toFixed(2) + ' Hz'],
    ],
    '217Hz 입력 · 2.000~2.025초 확대',
  )}
  ${example(
    'master',
    folder,
    [
      ['loudness-before.wav', '마스터 조정 전', level(loudness.before)],
      ['loudness-after.wav', '마스터 조정 후', level(loudness.after)],
    ],
    '트루 피크 상한 −9 dBTP · 20초',
  )}
  </section>`
}

export const reviewStyle = `.listen{margin-top:10px}
.listen>div{display:flex;align-items:baseline;justify-content:space-between;gap:5px;flex-wrap:wrap}
.listen audio{width:100%;height:36px;display:block}
.listen svg{height:94px;display:block;width:100%;margin:14px 0 8px;background:#13151a;border-radius:4px}
.listen path{stroke-width:2;fill:none;opacity:.19}
.listen path.front{opacity:1}
.listen nav button:first-child[aria-pressed=true]{color:#c8d2ff;border-color:#a6b9ff;background:#2d3250}`

// Embedded in an offline report. One player at a time, no network or autoplay.
export const reviewScript = `
document.querySelectorAll('.listen').forEach(card=>{
  const media=card.querySelector('audio')
  const paths=card.querySelectorAll('path')
  const buttons=card.querySelectorAll('button')
  media.volume=0.2
  media.onplay=()=>document.querySelectorAll('audio,video').forEach(other=>{if(media!==other)other.pause()})
  const choose=i=>{
    const button=buttons[i]
    if(media.getAttribute('src')===button.dataset.source)return
    const playing=!media.paused
    const t=media.ended?0:media.currentTime
    media.src=button.dataset.source
    media.preload='metadata'
    media.currentTime=t
    paths.forEach((path,k)=>path.classList.toggle('front',k===i))
    buttons.forEach((item,k)=>item.setAttribute('aria-pressed',String(k===i)))
    const label=card.querySelector('strong')
    label.textContent=paths[i].dataset.label
    label.style.color=paths[i].getAttribute('stroke')
    if(playing)media.play().catch(()=>{})
  }
  buttons.forEach((button,i)=>button.onclick=()=>choose(i))
  choose(0)
})`
