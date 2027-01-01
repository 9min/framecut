// The same 12 edits, second video, mixed audio and caption for both builds.
export function fillSequence(p, clip) {
  const [a, b] = p.assets.slice(-2)
  p.clips = []
  for (let i = 0; i < 12; i++) {
    const f = i * 150
    p.clips.push(
      { ...clip(i % 2 ? a : b, f), len: 150, offset: (i * 7) % 150 },
      { ...clip(i % 2 ? b : a, f, 'V2'), len: 150, scale: 30, x: 25, y: 25, gain: -9 },
    )
  }
  p.clips.push({ ...clip(undefined, 0), text: '브라우저 편집 시험', len: 1800 })
}
