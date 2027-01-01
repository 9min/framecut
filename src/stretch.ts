import { SR, SPF, type Clip } from './model.ts'
import { sourceTime } from './retime.ts'

// WSOLA. All positions are stereo sample frames in the clip's virtual clock.
// Independent one-second intervals give seeks and later splits the same phase
// reference, without scanning all the way back to the start of a long recording.
const hop = SR / 50
const radius = SR / 100
const guard = hop + radius
const weights = Float32Array.from({ length: hop }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / hop))

export function stretchRange(c: Clip, start: number) {
  const clock = c.clock!
  const size = Math.min(SR, clock.duration * SPF - start)
  const centers = []
  for (let i = 0; i < size + hop; i += hop) {
    centers.push(Math.round(sourceTime(c, (start + Math.min(i, size)) / SPF) * SPF))
  }
  const first = centers[0],
    last = centers.at(-1)!
  const begin = Math.max(Math.ceil(clock.lo * SPF), Math.min(first, last) - guard)
  const end = Math.min(Math.ceil(clock.hi * SPF), Math.max(first, last) + guard)
  return { begin, end, size, centers, reverse: clock.reverse }
}

// Score the two channels together. Summing them first loses anti-phase signals.
// Search a sparse grid first, then refine the best shift down to one sample.
function align(pcm: Float32Array, left: number, nominal: number) {
  if (left === nominal) return nominal
  let best = nominal,
    score = 0
  function probe(right: number, stride: number) {
    let dot = 0,
      sum = 0
    for (let i = 0; i < hop * 2; i += stride * 2) {
      const a = pcm[left * 2 + i],
        b = pcm[right * 2 + i]
      const c = pcm[left * 2 + i + 1],
        d = pcm[right * 2 + i + 1]
      dot += a * b + c * d
      sum += a * a + b * b + c * c + d * d
    }
    if (sum < 1e-9) return
    const rank = (2 * dot) / sum - (0.045 * Math.abs(right - nominal)) / radius
    if (rank > score) {
      score = rank
      best = right
    }
  }
  probe(nominal, 8)
  if (score > 0.99995) return nominal
  for (let j = -radius; j <= radius; j += 6) if (j) probe(nominal + j, 8)
  const coarse = best
  score = 0
  best = nominal
  for (let j = Math.max(nominal - radius, coarse - 5); j <= Math.min(nominal + radius, coarse + 5); j++)
    probe(j, 2)
  return best
}

export function stretch(range: ReturnType<typeof stretchRange>, source: Float32Array) {
  const { begin, end, size, centers, reverse } = range
  const out = new Float32Array(size * 2),
    len = end - begin
  if (len <= 0) return out
  // Extend only inside the selected source interval, never from adjacent takes.
  const pcm = new Float32Array((len + guard * 2) * 2)
  if (!reverse) pcm.set(source, guard * 2)
  else
    for (let i = 0; i < len; i++) {
      pcm[(i + guard) * 2] = source[(len - 1 - i) * 2]
      pcm[(i + guard) * 2 + 1] = source[(len - 1 - i) * 2 + 1]
    }
  for (let j = 0; j < guard; j++) {
    for (let ch = 0; ch < 2; ch++) {
      pcm[(guard - j - 1) * 2 + ch] = pcm[(guard + (j % len)) * 2 + ch]
      pcm[(guard + len + j) * 2 + ch] = pcm[(guard + len - 1 - (j % len)) * 2 + ch]
    }
  }
  const center = (k: number) =>
    guard + Math.max(0, Math.min(len, reverse ? end - centers[k] : centers[k] - begin))
  let left = center(0)
  for (let i = 0, k = 1; i < size; i += hop, k++) {
    const n = Math.min(hop, size - i)
    const nominal = center(k) - n
    const right = k === centers.length - 1 ? nominal : align(pcm, left, nominal)
    for (let j = 0; j < n; j++) {
      const t = weights[n === hop ? j : Math.floor((j * hop) / n)]
      for (let ch = 0; ch < 2; ch++) {
        const a = pcm[(left + j) * 2 + ch],
          b = pcm[(right + j) * 2 + ch]
        out[(i + j) * 2 + ch] = a + (b - a) * t
      }
    }
    left = right + n
  }
  return out
}
