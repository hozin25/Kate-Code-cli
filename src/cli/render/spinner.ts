import { c, poorUnicode } from './colors'
import { writeStderr } from '../util/out'

const FRAMES_RICH = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const FRAMES_POOR = ['|', '/', '-', '\\']
const FRAMES = poorUnicode ? FRAMES_POOR : FRAMES_RICH
const INTERVAL_MS = 100

// Single-line stderr spinner shown while the agent is working but producing
// no visible output yet. start()/stop() may be called multiple times per turn:
// stop() clears the line but preserves turnStart, so restart after a tool-end
// resumes the elapsed clock from the turn's start (Claude Code style).
export class Spinner {
  private timer: NodeJS.Timeout | null = null
  private frameIdx = 0
  private turnStart = 0
  private label = '思考中…'
  private lastWidth = 0

  start(label = '思考中…'): void {
    if (this.timer) return
    if (this.turnStart === 0) this.turnStart = Date.now()
    this.label = label
    this.frameIdx = 0
    this.render()
    this.timer = setInterval(() => {
      this.frameIdx = (this.frameIdx + 1) % FRAMES.length
      this.render()
    }, INTERVAL_MS)
  }

  // Pause: clear line + stop interval, keep turnStart (续接计时).
  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    this.clearLine()
  }

  // Turn over: stop + reset turnStart so next turn restarts the clock.
  stopFinal(): void {
    this.stop()
    this.turnStart = 0
  }

  private render(): void {
    const elapsed = ((Date.now() - this.turnStart) / 1000).toFixed(1)
    const frame = FRAMES[this.frameIdx] ?? FRAMES[0]
    const line = `${c.dim(frame)} ${c.dim(`${this.label} ${elapsed}s`)}`
    const padded = line.padEnd(this.lastWidth)
    this.lastWidth = line.length
    writeStderr(`\r${padded}`)
  }

  private clearLine(): void {
    writeStderr(`\r${' '.repeat(this.lastWidth)}\r`)
    this.lastWidth = 0
  }
}