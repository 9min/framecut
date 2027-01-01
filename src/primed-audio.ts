import { FPS, SPF } from './primitives.ts'
export type Packet = { samples: Float32Array; timestamp: number; cycle?: number }

// A decoded packet may still cover the next safe edit point. Leave three
// frames queued for the next read, and never shift a repeating audio buffer.
export function trimPreroll(packet: Packet, frame: number) {
  const position = Math.round(packet.timestamp * FPS)
  if (packet.cycle !== undefined || !Number.isSafeInteger(frame) || frame <= position) return
  const skip = (frame - position) * SPF * 2
  if (packet.samples.length - skip < 3 * SPF * 2) return
  return { timestamp: frame / FPS, samples: packet.samples.subarray(skip) }
}
