// Only this dialog's single export configuration owns these resources.
// Account for decoded RGBA pixels, not the input file's compressed size.
export class OutputPictures<T extends Pick<ImageBitmap, 'width' | 'height' | 'close'>> {
  private readonly images = new Map<number, T>()
  private bytes = 0
  private readonly budget: number
  private readonly limit: number
  constructor(budget = 12 * 1024 * 1024, limit = 6) {
    this.budget = budget
    this.limit = limit
  }
  read(index: number) {
    const bitmap = this.images.get(index)
    if (bitmap) {
      this.images.delete(index)
      this.images.set(index, bitmap)
    }
    return bitmap
  }
  // Call only after drawing. A single oversized entry is immediately released.
  keep(index: number, bitmap: T) {
    this.drop(index)
    this.images.set(index, bitmap)
    this.bytes += bitmap.width * bitmap.height * 4
    while (this.images.size && (this.bytes > this.budget || this.images.size > this.limit))
      this.drop(this.images.keys().next().value!)
  }
  private drop(index: number) {
    const bitmap = this.images.get(index)
    if (!bitmap) return
    this.images.delete(index)
    this.bytes -= bitmap.width * bitmap.height * 4
    bitmap.close()
  }
  clear() {
    for (const item of this.images.values()) item.close()
    this.images.clear()
    this.bytes = 0
  }
}
