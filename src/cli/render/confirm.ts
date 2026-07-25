import * as readline from 'node:readline/promises'
import { stdin, stderr } from 'node:process'
import picocolors from 'picocolors'
import type { ConfirmManager } from '../../core/agent/confirm'
import { c, sym, poorUnicode } from './colors'
import { printStderrLine } from '../util/out'

interface ConfirmEvent {
  id: string
  tool: string
  input: unknown
  agentId?: string
  agentName?: string
}

// Claude-Code-style permission prompt. A closed pink rounded box frames the
// tool + its arguments; the y/N question is the readline prompt on the box's
// last line (open right border, same pattern as the REPL input box). The
// bottom border is drawn after the user answers, since readline can't render
// below the cursor.
//
// Uses an INDEPENDENT interface (input=stdin, output=stderr) and deliberately
// does NOT touch the REPL's main readline: the main rl is already paused for
// the whole turn by sendTurn, and pausing/resuming it from here would un-pause
// input mid-run. This independent interface owns stdin exclusively for the
// duration of the question (the paused main rl isn't consuming it), then
// .close() detaches so the main rl's listener is untouched.

const TOP_L = poorUnicode ? '+' : '╭'
const TOP_R = poorUnicode ? '+' : '╮'
const BOT_L = poorUnicode ? '+' : '╰'
const BOT_R = poorUnicode ? '+' : '╯'
const H = poorUnicode ? '-' : '─'
const V = poorUnicode ? '|' : '│'

const ANSI_RE = /\x1b\[[0-9;]*m/g

function termWidth(): number {
  const cols = process.stderr.columns || process.stdout.columns || 80
  return Math.max(28, Math.min(cols, 72))
}

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  )
}

// Visual width of mixed CJK/Latin text, ignoring ANSI color escapes, so the
// box's right border lines up under mixed-width content. Emoji width is
// unreliable across terminals and treated as 1.
function visualWidth(s: string): number {
  let w = 0
  for (const ch of s.replace(ANSI_RE, '')) {
    w += isWide(ch.codePointAt(0) ?? 0) ? 2 : 1
  }
  return w
}

function padRight(s: string, targetW: number): string {
  const w = visualWidth(s)
  return w >= targetW ? s : `${s}${' '.repeat(targetW - w)}`
}

// Truncate a plain (uncolored) string to a visual width budget, adding an
// ellipsis when cut. Whitespace is collapsed so JSON previews stay one line.
function clipPlain(s: string, maxW: number): string {
  const collapsed = s.replace(/\s+/g, ' ').trim()
  let w = 0
  let out = ''
  for (const ch of collapsed) {
    const cw = isWide(ch.codePointAt(0) ?? 0) ? 2 : 1
    if (w + cw > maxW - 1) return `${out}…`
    out += ch
    w += cw
  }
  return out
}

export async function handleConfirm(evt: ConfirmEvent, manager: ConfirmManager): Promise<void> {
  const border = picocolors.magentaBright
  const w = termWidth()
  const innerW = w - 4 // │ + space + content + space + │

  const top = border(`${TOP_L}${H.repeat(w - 2)}${TOP_R}`)
  const bottom = border(`${BOT_L}${H.repeat(w - 2)}${BOT_R}`)

  const who = evt.agentName ? ` ${picocolors.bold(c.accent(`[${evt.agentName}]`))}` : ''
  const title = `${picocolors.bold(border(`${sym.warn} 确认操作`))}${who} ${c.tool(evt.tool)}`
  const lines = [`${border(V)} ${padRight(title, innerW)} ${border(V)}`]

  const previewText = safeStringify(evt.input)
  if (previewText) {
    const clipped = clipPlain(previewText, innerW - 2)
    const preview = `  ${c.dim(clipped)}`
    lines.push(`${border(V)} ${padRight(preview, innerW)} ${border(V)}`)
  }

  // Box top + content rows are printed outright; the question lives on the
  // readline prompt so input echoes next to it. The bottom border closes the
  // box once the user has answered.
  printStderrLine('')
  printStderrLine(top)
  for (const line of lines) printStderrLine(line)

  const rl = readline.createInterface({ input: stdin, output: stderr, terminal: false })
  let answer = ''
  try {
    answer = (
      await rl.question(`${border(V)} ${c.dim('允许执行？ [y/N/a=允许且不再询问] ')}`)
    )
      .trim()
      .toLowerCase()
  } finally {
    rl.close()
    printStderrLine(bottom)
  }

  if (answer === 'a') {
    manager.respond(evt.id, true, true)
  } else {
    manager.respond(evt.id, answer === 'y' || answer === 'yes', false)
  }
}

function safeStringify(input: unknown): string {
  try {
    const s = JSON.stringify(input)
    return s === undefined ? '' : s
  } catch {
    return String(input)
  }
}
