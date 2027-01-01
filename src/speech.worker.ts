import { Bank, mix, type Sources } from './media.ts'
import { stop, SPF, type Project } from './model.ts'
self.onmessage = async ({ data }: { data: { project: Project; files: Sources; language: string } }) => {
  const bank = new Bank()
  try {
    const { project: p, files, language } = data
    bank.files = files
    const c = p.clips[0]
    if (c.len > 36000 || c.len < 3) throw Error('선택한 클립을 0.1초~20분으로 잘라 주세요.')
    const pcm = new Int16Array(Math.floor((c.len * SPF) / 3))
    let i = 0,
      peak = 0
    for await (const { samples, timestamp } of mix(p, bank, c.start, stop(c))) {
      for (let j = 0; j + 5 < samples.length; j += 6) {
        const v =
          (samples[j] + samples[j + 1] + samples[j + 2] + samples[j + 3] + samples[j + 4] + samples[j + 5]) /
          6
        peak = Math.max(peak, Math.abs(v))
        pcm[i++] = Math.min(32767, Math.max(-32768, Math.round(32768 * v)))
      }
      if (Math.round(timestamp * 30 - c.start) % 30 === 0) self.postMessage({ progress: i / pcm.length })
    }
    if (!i || peak < 0.001) throw Error('들리는 음성이 없습니다.')
    self.postMessage({ progress: 1 })
    const res = await fetch('/__framecut/speech', {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: { 'X-Framecut-Voice': language, 'Content-Type': 'application/octet-stream' },
      body: pcm,
    })
    if (!res.headers.get('Content-Type')?.includes('application/json'))
      throw Error('로컬 편집 서버에서 실행하세요.')
    const body = await res.json()
    if (!res.ok) throw Error(body.error || '음성 인식에 실패했습니다.')
    self.postMessage({ text: body.text })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '음성 인식 오류' })
  } finally {
    bank.dispose()
  }
}
