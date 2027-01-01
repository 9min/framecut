type Thumb = OffscreenCanvas | HTMLCanvasElement

export function thumbnail(width: number, height: number): Thumb {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export async function encodeThumb(canvas: Thumb, type: string, quality: number) {
  if ('toDataURL' in canvas) return canvas.toDataURL(type, quality)
  const encoded = await canvas.convertToBlob({ type, quality })
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? Error('미리보기를 만들 수 없습니다.'))
    reader.readAsDataURL(encoded)
  })
}
