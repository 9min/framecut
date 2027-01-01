import assert from 'node:assert/strict'
import test from 'node:test'
import { blank, clip, demo, validate } from '../src/model.ts'
import { recipe, readRecipe } from '../src/queue-recipe.ts'
import { RenderQueue } from '../src/render-queue.ts'
const file = new File(['PCM'], 'test.wav', { lastModified: 143 })
const media = { id: 'a', kind: 'audio', name: 'test.wav', frames: 50, hasSound: true }
const info = { name: 'test.wav', estimate: 480044, summary: 'PCM', mime: 'audio/wav', revision: 20 }
const input = {
  p: validate({ ...blank(), assets: [media], clips: [clip(media, 0, 'A1')] }),
  files: { a: file },
  size: 1080,
  fps: 30,
  checkAudio: true,
  format: 'wav',
  span: { a: 0, b: 50 },
}
const get = async (id) => (id === 'a' ? file : undefined)
test('render recovery stores the edit and source references without copying originals', async () => {
  const saved = structuredClone(recipe(input, info))
  assert.deepEqual(saved.media, [{ id: 'a', size: 3, modified: 143 }])
  assert.ok(!('files' in saved.input))
  const restored = await readRecipe(saved, get)
  assert.deepEqual(restored.input, input)
  assert.equal(restored.input.files.a, file)
  assert.deepEqual(restored.info, info)
  for (const replacement of [
    undefined,
    new File(['PCM'], 'test.wav', { lastModified: 144 }),
    new File(['PC'], 'test.wav', { lastModified: 143 }),
  ]) {
    await assert.rejects(
      readRecipe(saved, async () => replacement),
      /원본/,
    )
  }
})
test('recovery checks render options and original intervals before starting a worker', async () => {
  for (const patch of [
    { size: 8192 },
    { fps: 2 },
    { bitrateMbps: 700 },
    { span: { a: 40, b: 51 } },
    { span: { a: 5, b: 5 } },
    { format: 'png' },
    { format: 'invalid' },
    { editions: ['T3'] },
  ]) {
    await assert.rejects(readRecipe(recipe({ ...input, ...patch }, info), get))
  }
  await assert.rejects(readRecipe(null, get))
  const p = demo([])
  const local = recipe({ ...input, p, files: {} }, info)
  const replay = await readRecipe(local, async () => {
    throw Error('demo should not need local media')
  })
  assert.equal(replay.input.p.id, p.id)
  const target = p.assets.find((a) => p.clips.some((c) => c.asset === a.id))
  target.url = 'https://example.org/remote.mp4'
  await assert.rejects(readRecipe(local, get))
})
test('a recovered render enters the queue paused without starting downloads or changing the active project', async () => {
  const requests = []
  const q = new RenderQueue(() => ({ postMessage: (r) => requests.push(r), terminate() {} }))
  const { input: request } = await readRecipe(recipe(input, info), get)
  const id = q.add(request, info, true)
  assert.equal(q.get().paused, true)
  assert.equal(q.get().jobs[0].status, 'waiting')
  assert.deepEqual(requests, [])
  assert.equal(q.status('different'), undefined)
  q.pause(false)
  assert.equal(requests[0], request)
  q.cancel(id)
  q.remove(id)
  assert.equal(q.request(id), undefined)
})
