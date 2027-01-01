import { preview } from 'vite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const srv = await preview({ preview: { host: '127.0.0.1', port: 5196, strictPort: true } })
try {
  const run = process.env.RUN || '021'
  const child = spawn(process.execPath, ['tests/m1.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, FRAMECUT_BUILD: '1', RUN: run + '/production' },
  })
  const [exit] = await once(child, 'exit')
  if (exit !== 0) throw Error('배포 빌드의 MP4 출력과 재복원 검사에 실패했습니다.')
} finally {
  await srv.close()
}
