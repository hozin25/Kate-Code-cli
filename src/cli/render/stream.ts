import { writeStdout } from '../util/out'

// Token-level streaming. Writes the raw delta with NO newline and NO prefix so
// the model's own formatting controls layout. process.stdout.write writes whole
// UTF-8 strings (not byte buffers), so multi-byte Chinese isn't split at glyph
// boundaries. A trailing newline is emitted by the renderer on turn end.
export function streamDelta(delta: string): void {
  if (delta) writeStdout(delta)
}

let streamedThisTurn = false

export function markStreamed(): void {
  streamedThisTurn = true
}

export function hasStreamedThisTurn(): boolean {
  return streamedThisTurn
}

export function resetStreamFlag(): void {
  streamedThisTurn = false
}
