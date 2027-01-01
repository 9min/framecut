import type { Asset } from './model.ts'

export function matchesOriginal(expected: Asset, found: Asset) {
  if (
    expected.kind !== found.kind ||
    expected.frames !== found.frames ||
    expected.width !== found.width ||
    expected.height !== found.height ||
    expected.hasSound !== found.hasSound
  )
    return false
  if (expected.sourceTag) return expected.sourceTag === found.sourceTag
  return expected.name.normalize('NFC') === found.name.normalize('NFC')
}

export type Matched = { file: File; preview: Asset }
// For old projects names can collide. Never pick the first of multiple
// equally plausible originals. The creator can point at a single file.
export function pairOriginals(
  missing: Asset[],
  candidates: Matched[],
  previous: Map<string, Matched>,
  target?: string,
) {
  const result = new Map(previous)
  let matched = 0,
    ambiguous = false
  for (const a of missing) {
    if (target ? target !== a.id : previous.has(a.id)) continue
    const found = candidates.filter((x) => matchesOriginal(a, x.preview))
    if (
      !target &&
      !a.sourceTag &&
      found.length === 1 &&
      missing.some((other) => other !== a && matchesOriginal(other, found[0].preview))
    ) {
      ambiguous = true
      continue
    }
    if (found.length === 1) {
      result.set(a.id, found[0])
      matched++
    } else if (found.length > 1) ambiguous = true
  }
  return { result, ambiguous, matched }
}
