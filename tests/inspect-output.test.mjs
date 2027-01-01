import test from 'node:test'
import assert from 'node:assert/strict'
import { viewRequest, describeView } from '../src/view-commands.ts'
import { blank } from '../src/model.ts'
test('identify one-based export pictures inside a range, independent of 30 fps editor positions', () => {
  const request = viewRequest('구간 23.976fps MP4 출력 19번째 프레임 확인')
  assert.deepEqual(request, {
    type: 'prepare_export',
    size: 1080,
    useRange: true,
    fps: 23.976,
    format: 'mp4',
    inspectFrame: 19,
  })
  assert.match(describeView(request, blank(), 0), /19번째 프레임 확인/)
  assert.equal(viewRequest('출력 0번 프레임 확인'), undefined)
  assert.equal(viewRequest('26fps 출력 3번 프레임 확인'), undefined)
  assert.equal(viewRequest('출력 1번 프레임 확인').fps, 30)
})
