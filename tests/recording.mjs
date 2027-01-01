import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { project } from './edit-kit.mjs'
import { sources } from './audio-sources.mjs'
const useSpeech = process.env.FRAMECUT_TEST_WHISPER === '1' && process.platform === 'darwin'
const master = useSpeech ? '.loop/media/rec-master.mp4' : sources[0]
if (useSpeech) {
  execFileSync('say', [
    '-v',
    'Yuna',
    '-o',
    '.loop/media/rec-master.aiff',
    '오늘은 작은 숲을 함께 걸어 봅니다. 잠깐 멈춰서 바람 소리를 들어 보세요. 다음으로 바다가 보이는 언덕을 오릅니다.',
  ])
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    '.loop/media/A.mp4',
    '-i',
    '.loop/media/rec-master.aiff',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-ar',
    '48000',
    '-c:a',
    'aac',
    '-shortest',
    master,
  ])
}
const audio = '.loop/media/recorder.wav'
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-i',
  master,
  '-af',
  'volume=0.4,adelay=1400:all=1',
  '-ar',
  '44100',
  '-ac',
  '1',
  audio,
])
await project(
  'recording',
  async ({ page, click, btn, key, input, shot, folder }) => {
    const v = page.locator('.V1 .clip'),
      a = page.locator('.A1 .clip')
    await v.click()
    await input('길이 초', 4)
    await a.click()
    await input('시작 초', 0.5)
    await v.click({ modifiers: ['Shift'] })
    await click('편집 명령')
    await page.getByPlaceholder('편집할 내용을 입력하세요').fill('외부 녹음 정렬')
    await click('변경 미리보기')
    await btn('한 번에 적용').waitFor()
    assert.match(await page.locator('.review').innerText(), /싱크 42f/)
    assert.equal(await a.getAttribute('data-start'), '15')
    await shot('-chat')
    await click('한 번에 적용')
    assert.equal(await a.getAttribute('data-start'), '0')
    await click('명령 닫기')
    await click('실행 취소')
    assert.equal(await a.getAttribute('data-start'), '15')
    await a.click()
    await v.click({ modifiers: ['Shift'] })
    await click('외부 녹음 정렬')
    const offset = page.getByLabel('녹음 싱크')
    await offset.waitFor()
    assert.equal(await offset.inputValue(), '42')
    await click('싱크 한 프레임 늘리기')
    assert.equal(await offset.inputValue(), '43')
    await click('자동 정렬 값으로')
    await page.getByLabel('영상 구간에 맞춰 앞뒤 자르기').check()
    await page.getByLabel('카메라 소리 끄기').check()
    await page.getByLabel('정렬한 두 클립을 그룹으로 연결').check()
    await shot()
    await click('정렬 적용')
    assert.equal(await a.getAttribute('data-start'), '0')
    await click('실행 취소')
    assert.equal(await a.getAttribute('data-start'), '15')
    await click('다시 실행')
    await page.locator('.saved[title="저장됨"]').waitFor()
    await page.reload()
    await a.waitFor()
    await a.click()
    assert.equal(await page.locator('.clip.selected').count(), 2)
    await click('내보내기')
    await click('WAV 오디오')
    const dl = page.waitForEvent('download')
    await click('WAV로 저장')
    const out = folder + '/recording.wav'
    await (await dl).saveAs(out)
    const pcm = (file) => {
      const b = execFileSync(
        'ffmpeg',
        ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'],
        { maxBuffer: 6e6 },
      )
      return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
    }
    const masterPcm = pcm(master),
      rendered = pcm(out)
    assert.equal(rendered.length, 4 * 48000)
    let xy = 0,
      xx = 0,
      yy = 0
    for (let i = 0; i < rendered.length; i++) {
      const x = masterPcm[i],
        y = rendered[i]
      xx += x * x
      xy += x * y
      yy += y * y
    }
    const correlation = xy / Math.sqrt(xx * yy)
    const gain = Math.sqrt(yy / xx)
    assert.ok(correlation > 0.97 && Math.abs(gain - 0.4) < 0.02, JSON.stringify({ correlation, gain }))
    await key('Escape')
    const client = new Client({ name: 'sync-test', version: '1' })
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: ['scripts/mcp.mjs'] }))
      async function invoke(name, args = {}) {
        const response = await client.callTool({ name, arguments: args })
        assert.ok(!response.isError, response.content[0].text)
        return JSON.parse(response.content[0].text)
      }
      const { code } = await invoke('editor_pair')
      await click('MCP 연결')
      await page.getByLabel('일회용 코드').fill(code)
      await click('이 프로젝트 연결')
      await page.locator('.connected').waitFor()
      const { projectId, revision, clips } = await invoke('editor_context')
      const id = clips.find((c) => c.lane === 'V1').id,
        audioId = clips.find((c) => c.lane === 'A1').id
      const opts = { audioId, fit: true, muteCamera: true, link: true }
      const proposal = await invoke('editor_analyze', {
        projectId,
        revision,
        clipId: id,
        analysis: { type: 'audioSync', ...opts },
      })
      assert.deepEqual(proposal.operations, [{ type: 'syncRecording', id, ...opts, delta: 42 }])
      assert.equal(proposal.alignment.trace, undefined)
      assert.equal((await invoke('editor_context')).revision, revision)
      await click('MCP 연결')
      await click('연결 해제')
    } finally {
      await client.close()
    }
    return { frames: 120, offset: 42, correlation, gain, useSpeech }
  },
  [master, audio],
)
