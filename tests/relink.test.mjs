import test from 'node:test'
import assert from 'node:assert/strict'
import { sourceTag } from '../src/inspect.ts'
import { matchesOriginal, pairOriginals } from '../src/relink.ts'
const asset = {
  id: 'alpha',
  kind: 'video',
  name: '방송.mov',
  frames: 128,
  width: 1920,
  height: 1080,
  hasSound: true,
}
test('relink checks the size and sampled bytes without hashing the whole file', async () => {
  const make = (index = -1, length = 1024 * 1024) => {
    const bytes = new Uint8Array(length)
    if (index >= 0) bytes[index] = 1
    return new Blob([bytes])
  }
  const stamp = await sourceTag(make())
  for (const other of [make(0), make(2 ** 19), make(2 ** 20 - 1), make(-1, 2 ** 20 - 1)])
    assert.notEqual(await sourceTag(other), stamp)
  assert.equal(await sourceTag(make(65536)), stamp)
  assert.notEqual(await sourceTag(make(82, 200)), await sourceTag(make(-1, 200)))
})
test('renames require a matching tag and metadata even for a single selection', () => {
  const checked = { ...asset, sourceTag: 'one' }
  const renamed = { ...checked, name: 'cut.mp4' }
  assert.ok(matchesOriginal(checked, renamed))
  assert.ok(matchesOriginal(asset, { ...asset, name: asset.name.normalize('NFD') }))
  assert.ok(!matchesOriginal(asset, renamed))
  for (const patch of [
    { kind: 'image' },
    { height: 540 },
    { width: 720 },
    { frames: 129 },
    { hasSound: false },
    { sourceTag: 'two' },
    { sourceTag: undefined },
  ])
    assert.ok(!matchesOriginal(checked, { ...renamed, ...patch }))
})
test('ambiguous originals stay unselected and explicit picks are retained', () => {
  const a = { file: 'A', preview: asset },
    b = { file: 'B', preview: asset }
  const saved = new Map([['keep', a]])
  const candidates = [a, b]
  const match = pairOriginals([asset], candidates, saved)
  assert.ok(match.ambiguous)
  assert.deepEqual(match.result, saved)
  const sameName = pairOriginals([asset, { ...asset, id: 'beta' }], [a], saved)
  assert.ok(sameName.ambiguous)
  assert.deepEqual(sameName.result, saved)
  const explicit = pairOriginals([asset], [b], saved, asset.id)
  assert.equal(explicit.result.get(asset.id).file, 'B')
  assert.equal(explicit.result.get('keep'), a)
  assert.equal(saved.size, 1)
})
