import { spawn } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'

// The endpoint accepts only bare, 16 kHz mono PCM from this editor on loopback.
// The browser never supplies command lines, paths, arbitrary audio containers or model URLs.
const local = '127.0.0.1:5180'
const model =
  process.env.FRAMECUT_WHISPER_MODEL || join(homedir(), '.cache', 'whisper-cpp', 'ggml-large-v3-turbo.bin')
const executable = process.env.FRAMECUT_WHISPER_CLI || 'whisper-cli'
let running = false
function header(size) {
  const b = Buffer.alloc(44)
  b.write('RIFF', 0)
  b.writeUInt32LE(size + 36, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24)
  b.writeUInt32LE(32000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(size, 40)
  return b
}
function install(server) {
  server.middlewares.use('/__framecut/speech', async (req, res) => {
    const reply = (status, result) => {
      if (res.destroyed) return
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(result))
    }
    const lang = req.headers['x-framecut-voice']
    if (
      req.socket.remoteAddress !== '127.0.0.1' ||
      req.method !== 'POST' ||
      req.headers.host !== local ||
      req.headers.origin !== 'http://' + local ||
      !['ko', 'en', 'ja', 'zh', 'auto'].includes(lang) ||
      req.headers['content-type'] !== 'application/octet-stream'
    )
      return reply(403, { error: '로컬 편집 화면에서 요청하세요.' })
    if (running) return reply(429, { error: '다른 음성을 인식하고 있습니다.' })
    const n = Number(req.headers['content-length'])
    if (!Number.isSafeInteger(n) || n < 3200 || n > 32000 * 1200 || n % 2)
      return reply(400, { error: '0.1초~20분까지 분석할 수 있습니다.' })
    let dir, child
    running = true
    const abort = () => {
      if (child && child.exitCode === null) child.kill('SIGKILL')
    }
    res.once('close', abort)
    const timeout = setTimeout(
      () => {
        abort()
        req.destroy()
      },
      15 * 60 * 1000,
    )
    try {
      try {
        await access(model)
      } catch {
        return reply(503, {
          error: '로컬 Whisper 모델을 찾지 못했습니다. FRAMECUT_WHISPER_MODEL 경로를 확인하세요.',
        })
      }
      const pcm = Buffer.alloc(n + 44)
      header(n).copy(pcm)
      let pos = 44
      for await (const chunk of req) {
        pos += chunk.copy(pcm, pos)
      }
      if (pos !== n + 44 || res.destroyed) return reply(400, { error: '음성 전송이 중단되었습니다.' })
      dir = await mkdtemp(join(tmpdir(), 'framecut-voice-'))
      const file = join(dir, 'voice.wav'),
        out = join(dir, 'lines')
      await writeFile(file, pcm, { mode: 0o600 })
      if (res.destroyed) return
      child = spawn(
        executable,
        ['-m', model, '-l', lang, '-ml', '26', '-sow', '-osrt', '-of', out, '-f', file],
        { stdio: 'ignore', shell: false },
      )
      const [status] = await once(child, 'exit')
      if (status !== 0) throw Error('recognition failed')
      const text = await readFile(out + '.srt', 'utf8')
      return reply(200, { text })
    } catch (e) {
      return reply(500, {
        error:
          e.code === 'ENOENT'
            ? 'whisper-cli를 찾지 못했습니다. 설치 경로를 확인하세요.'
            : '음성 인식에 실패했습니다. 모델과 음성을 확인하세요.',
      })
    } finally {
      clearTimeout(timeout)
      res.removeListener('close', abort)
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
      running = false
    }
  })
}
export const voicePlugin = () => ({
  name: 'framecut-local-voice',
  configureServer: install,
  configurePreviewServer: install,
})
