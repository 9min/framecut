import type { Vertex } from './polygon.ts'
import { outlineBox, insideOutline } from './track-outline.ts'
import type { MaskRegion, MaskPath, TrackingResult, Shape } from './mask-path.ts'
import type { Clip } from './model.ts'

type Position = { x: number; y: number }
type Sample = Position & { frame: number; score: number }
type Target = {
  offsets: Int32Array
  pixels: Float32Array
  width: number
  height: number
  cx: number
  cy: number
  radius: number
  rx: number
  ry: number
}

// Match a fixed reference in a small velocity-predicted window. Normalized
// correlation is insensitive to a uniform exposure change. Never extrapolate
// through a cut or a lost target.
export function reference(
  picture: Uint8Array,
  width: number,
  height: number,
  box: MaskRegion,
  outline?: Vertex[],
): Target {
  const cx = Math.round((box.x * width) / 100),
    cy = Math.round((box.y * height) / 100)
  const rx = Math.round((box.width * width) / 205),
    ry = Math.round((box.height * height) / 205)
  if (
    rx < 4 ||
    ry < 4 ||
    box.width > 80 ||
    box.height > 80 ||
    cx - rx < 0 ||
    cy - ry < 0 ||
    cx + rx >= width ||
    cy + ry >= height
  )
    throw Error(
      '화면 안쪽에서 무늬가 뚜렷한 부분만 둘러싸세요. 가로와 세로는 각각 화면의 80% 이내여야 합니다.',
    )
  const indices = []
  let solid = !outline
  const dx = 10000 / (box.width * width),
    dy = 10000 / (box.height * height)
  for (let j = -ry; j <= ry; j += Math.ceil(ry / 14))
    for (let i = -rx; i <= rx; i += Math.ceil(rx / 14)) {
      if (outline) {
        const x = 50 + i * dx,
          y = 50 + j * dy
        if (!insideOutline(outline, x, y)) continue
        // A thin diagonal can intersect a whole row of lattice points yet
        // contain no usable pixel footprint.
        if (!solid)
          solid =
            insideOutline(outline, x - dx / 2, y) &&
            insideOutline(outline, x + dx / 2, y) &&
            insideOutline(outline, x, y - dy / 2) &&
            insideOutline(outline, x, y + dy / 2)
      }
      indices.push(j * width + i)
    }
  if (!solid || indices.length < 16)
    throw Error('다각형 안에 비교 가능한 점이 부족합니다. 영역을 넓혀 주세요.')
  const offsets = Int32Array.from(indices)
  const pixels = Float32Array.from(indices, (i) => picture[cy * width + cx + i])
  const mean = pixels.reduce((sum, v) => sum + v, 0) / pixels.length
  let energy = 0
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] -= mean
    energy += pixels[i] ** 2
  }
  if (Math.sqrt(energy / pixels.length) < 8)
    throw Error('영역 안에 명암 차이가 부족합니다. 윤곽과 무늬가 있는 위치를 선택하세요.')
  const scale = 1 / Math.sqrt(energy)
  for (let i = 0; i < pixels.length; i++) pixels[i] *= scale
  return {
    offsets,
    rx,
    ry,
    pixels,
    width,
    height,
    cx,
    cy,
    radius: Math.max(8, Math.min(20, Math.round(Math.min(rx, ry) * 0.5))),
  }
}
function correlate(target: Target, frame: Uint8Array, x: number, y: number) {
  const { offsets, pixels, width } = target
  const pos = y * width + x
  let sum = 0,
    square = 0,
    dot = 0
  for (let i = 0; i < pixels.length; i++) {
    const v = frame[pos + offsets[i]]
    sum += v
    square += v * v
    dot += pixels[i] * v
  }
  const variance = square - (sum * sum) / pixels.length
  return variance > pixels.length * 16 ? dot / Math.sqrt(variance) : -1
}

export function follower(target: Target) {
  const { width, height, cx, cy, radius, rx: left, ry: top } = target
  let x = cx,
    y = cy,
    dx = 0,
    dy = 0
  return (data: Uint8Array, index: number): Sample | undefined => {
    const px = x + dx,
      py = y + dy
    let best = -2,
      bx = px,
      by = py
    const candidates: number[] = []
    for (let v = Math.max(top, py - radius); v <= Math.min(height - 1 - top, py + radius); v++)
      for (let u = Math.max(left, px - radius); u <= Math.min(width - 1 - left, px + radius); u++) {
        const score = correlate(target, data, u, v)
        if (score > best) {
          best = score
          bx = u
          by = v
        }
        if (score > 0.46) candidates.push(u, v, score)
      }
    if (best < 0.52) return
    for (let k = 0; k < candidates.length; k += 3) {
      if (
        candidates[k + 2] > best - 0.028 &&
        Math.abs(candidates[k] - bx) + Math.abs(candidates[k + 1] - by) > 5
      )
        return
    }
    dx = bx - x
    dy = by - y
    x = bx
    y = by
    return { x, y, frame: index, score: Math.min(1, best) }
  }
}

// Reduce perfectly linear stretches while keeping the anchor and a sub-pixel
// bound on deviation from all measurements, not only the last accepted point.
export function reducePath(samples: Sample[], anchor: number) {
  const keep = new Set([0, anchor, samples.length - 1])
  const tasks = [
    [0, anchor],
    [anchor, samples.length - 1],
  ]
  while (tasks.length) {
    const [a, b] = tasks.pop()!
    if (b - a < 2) continue
    let worst = 0.8 * 0.8,
      cut = -1
    for (let i = a + 1; i < b; i++) {
      const fraction = (i - a) / (b - a)
      const dx = samples[i].x - (samples[a].x + (samples[b].x - samples[a].x) * fraction)
      const dy = samples[i].y - (samples[a].y + (samples[b].y - samples[a].y) * fraction)
      const error = dx * dx + dy * dy
      if (error > worst) {
        worst = error
        cut = i
      }
    }
    if (cut !== -1) {
      keep.add(cut)
      tasks.push([a, cut], [cut, b])
    }
  }
  return Array.from(keep)
    .sort((a, b) => a - b)
    .map((i) => samples[i])
}

export async function trackRegion(
  c: Clip,
  box: MaskRegion,
  shape: Shape,
  anchor: number,
  width: number,
  height: number,
  read: (a: number, b: number) => AsyncIterable<Uint8Array>,
  progress: (fraction: number) => void,
  replace?: boolean,
): Promise<{ ops: [MaskPath]; tracking: TrackingResult }> {
  const end = c.start + c.len
  if (c.len < 2 || c.len > 1800) throw Error('추적할 조정 레이어를 2프레임에서 60초 사이로 나누세요.')
  if (!Number.isInteger(anchor) || anchor < c.start || anchor >= end)
    throw Error('조정 레이어 안에서 기준 화면을 고르세요.')
  let target: Target | undefined
  let checked = 0
  let weakest = { frame: anchor, score: 1 }
  const samples: Sample[] = []
  const put = (s: Sample | undefined, f: number) => {
    if (!s)
      throw Error(
        '시퀀스 ' +
          f +
          '프레임에서 같은 무늬를 찾지 못했습니다. 이 지점에서 나누거나 영역을 다시 선택하세요.',
      )
    if (s.score < weakest.score) weakest = s
    samples[f - c.start] = s
    checked++
    if (checked % 8 === 0 || checked === c.len) progress(checked / c.len)
  }
  let n = anchor,
    next: ReturnType<typeof follower> | undefined
  for await (const image of read(anchor, end)) {
    if (!target) {
      target = reference(
        image,
        width,
        height,
        box,
        shape === 'polygon' ? outlineBox(c.grade?.polygon).shape : undefined,
      )
      next = follower(target)
      put({ x: target.cx, y: target.cy, score: 1, frame: n }, n)
    } else put(next!(image, n), n)
    n++
  }
  if (!target || n !== end) throw Error('끝까지 읽을 수 없는 영상입니다.')
  next = follower(target)
  // Decode short spans forwards, then match in reverse without caching the full take.
  for (let b = anchor; b > c.start;) {
    const a = Math.max(c.start, b - 60),
      batch: Uint8Array[] = []
    for await (const image of read(a, b)) batch.push(image)
    if (batch.length !== b - a) throw Error('이전 화면을 읽지 못했습니다.')
    for (let i = batch.length - 1; i >= 0; i--) put(next(batch[i], a + i), a + i)
    b = a
  }
  const { cx, cy } = target
  const percent = (v: number) => Math.round(v * 10000) / 10000
  const points = reducePath(samples, anchor - c.start).map(({ x, y, frame }) => ({
    x: percent(box.x + ((x - cx) * 100) / width),
    y: percent(box.y + ((y - cy) * 100) / height),
    frame,
  }))
  return {
    ops: [{ type: 'maskPath', id: c.id, width: box.width, height: box.height, shape, points, replace }],
    tracking: { anchor, checked, score: weakest.score, weakest: weakest.frame, keys: points.length },
  }
}
