import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findProxy, proxyName, proxyRate, proxyBitrate } from '../src/proxy-format.ts'

test('30 fps cache hits still take one open and cannot collide with 60 fps names', async () => {
  const reads = []
  const store = new Map()
  const dir = {
    async getFileHandle(name) {
      reads.push(name)
      if (!store.has(name)) throw Error('not found')
      return { getFile: () => new File([store.get(name)], name) }
    },
  }
  const id = 'take.60'
  assert.equal(proxyName(id, 30), id + '.mp4')
  assert.notEqual(proxyName(id, 30), proxyName('take', 60))
  assert.equal(await findProxy(dir, id), undefined)
  store.set(proxyName(id, 30), '')
  store.set(proxyName(id, 60), 'high rate')
  assert.equal(proxyRate(await findProxy(dir, id)), 60)
  store.set(proxyName(id, 30), 'legacy')
  reads.length = 0
  const file = await findProxy(dir, id)
  assert.deepEqual(reads, [id + '.mp4'])
  assert.equal(proxyRate(file), 30)
  assert.equal(await file.text(), 'legacy')
  assert.ok(proxyBitrate(60) > proxyBitrate(30))
})
