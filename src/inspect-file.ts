// Regular imports are inspected in the worker. Keep its main-thread fallback
// and archive probes off the initial editor path.
export async function inspect(file: File) {
  const reader = await import('./inspect.ts').catch(() => {
    throw Error('원본 검사 도구를 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.')
  })
  return reader.inspect(file)
}
