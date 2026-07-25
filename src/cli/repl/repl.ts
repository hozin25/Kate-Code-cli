import * as readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import type { SessionContext } from '../context'
import { runTurn, type TurnInput } from '../run'
import { shutdownMcp } from '../util/cleanup'
import { dispatchSlash, type SlashContext } from './slash-commands'
import { printBanner } from './banner'
import { printStderrLine } from '../util/out'
import { c, poorUnicode } from '../render/colors'
import picocolors from 'picocolors'

// Claude-Code-style bordered input prompt. The top border is emitted as the
// readline prompt so the cursor lands inside the box; the bottom border +
// model·mode footer is drawn after the user submits, closing the box.
//
// readline can't grow the box when input wraps, so the box is fixed-height —
// the right border is intentionally not drawn inline (it would misalign on
// wrap). Falls back to ASCII on legacy Windows consoles (poorUnicode).

const TOP_L = poorUnicode ? '+' : '╭'
const TOP_R = poorUnicode ? '+' : '╮'
const BOT_L = poorUnicode ? '+' : '╰'
const BOT_R = poorUnicode ? '+' : '╯'
const H = poorUnicode ? '-' : '─'
const V = poorUnicode ? '|' : '│'

function termWidth(): number {
  return Math.max(20, process.stdout.columns || 80)
}

// Build the readline prompt: model·mode header + top border + left border + ❯.
// Everything is "before the cursor" so readline redraws it on every prompt
// (including the fresh empty box at startup). The bottom border is drawn
// separately on submit — readline can't render content below the cursor.
function buildPrompt(ctx: SessionContext): string {
  const w = termWidth()
  const top = `${TOP_L}${H.repeat(w - 2)}${TOP_R}`
  // mode goes red in bypass so the no-confirm state is visible on every prompt,
  // not just the startup banner.
  const modeText = ctx.mode === 'bypass' ? c.err(ctx.mode) : c.accent(ctx.mode)
  const header = `  ${picocolors.bold(`${c.accent(ctx.modelId)} · ${modeText}`)}`
  return `${header}\n${c.dim(top)}\n${c.dim(V)} ❯ `
}

// Close the bordered box after the user submits input.
function drawPromptFooter(ctx: SessionContext): void {
  const w = termWidth()
  const bottom = `${BOT_L}${H.repeat(w - 2)}${BOT_R}`
  printStderrLine(c.dim(bottom))
}

// Draw the bottom border on the line BELOW the input cursor, then move the
// cursor back up to the input line so readline keeps writing the user's input
// on the correct line. readline can't render content below the cursor itself,
// so without this the box looks missing its bottom edge while typing. The
// border sits on the line readline will scroll onto when input wraps, so a
// long enough line will overwrite it — accepted trade-off (same limitation as
// the deliberately-omitted right border).
const INPUT_COL = 5 // 1-indexed: column right after "│ ❯ " (4 visible cols)

function emitBottomBorder(): void {
  const w = termWidth()
  const bottom = `${BOT_L}${H.repeat(w - 2)}${BOT_R}`
  process.stderr.write(`\n${c.dim(bottom)}\x1b[1A\x1b[${INPUT_COL}G`)
}

function refreshPrompt(rl: { setPrompt: (p: string) => void }, ctx: SessionContext): void {
  rl.setPrompt(buildPrompt(ctx))
}

// Redraw the full prompt (header + top border + input line) and pre-draw the
// bottom border so the box reads as complete while the user is typing.
function presentPrompt(rl: readline.Interface, ctx: SessionContext): void {
  refreshPrompt(rl, ctx)
  rl.prompt()
  emitBottomBorder()
}

export async function startRepl(ctx: SessionContext): Promise<void> {
  printBanner(ctx)

  const isTTY = process.stdin.isTTY === true && process.stdout.isTTY === true
  const rl = readline.createInterface({
    input: stdin,
    output: stdout,
    prompt: buildPrompt(ctx),
    terminal: isTTY
  })
  const refresh = (): void => refreshPrompt(rl, ctx)
  const present = (): void => presentPrompt(rl, ctx)

  let isRunning = false
  const sctx: SlashContext = { ctx, lastFailedTurn: null }

  // SIGINT: running -> abort current run; idle -> second press exits.
  let idleSigints = 0
  const onSigint = (): void => {
    if (isRunning) {
      ctx.currentRun?.controller.abort('user')
      printStderrLine(c.dim('\n⏹ 正在停止当前任务…'))
      return
    }
    idleSigints += 1
    if (idleSigints >= 2) {
      void shutdownMcp().finally(() => process.exit(0))
      return
    }
    printStderrLine(c.dim('\n（再按一次 Ctrl+C 退出，或输入 /exit）'))
    present()
  }
  process.on('SIGINT', onSigint)

  // Reads one line from the main REPL interface for an interactive slash
  // command (e.g. /mode's menu). Must pull through the SAME async iterator
  // the for-await loop uses: rl's [Symbol.asyncIterator] is backed by an
  // internal 'line' listener (EventEmitter.on), so a separate once('line')
  // would race it and the answer would also land in the iterator's buffer,
  // re-entering the loop as a stray command.
  const lineIterator = rl[Symbol.asyncIterator]()
  const readSlashInput = async (): Promise<string> => {
    // Clear the pre-drawn bottom border so the › prompt sits flush.
    process.stderr.write('\x1b[2K\r')
    rl.setPrompt(c.dim('› '))
    rl.prompt()
    const r = await lineIterator.next()
    refresh()
    return r.done ? '' : r.value
  }

  const sendTurn = async (text: string): Promise<void> => {
    const attachments = ctx.attachments.length > 0 ? [...ctx.attachments] : undefined
    // One-shot attachments: consumed by this turn, then cleared.
    ctx.attachments = []
    sctx.lastFailedTurn = { text, attachments }

    isRunning = true
    rl.pause() // stop drawing the prompt / reading while streaming
    try {
      const input: TurnInput = { text, attachments }
      await runTurn(ctx, input)
      // A turn that produced an error/empty response stays retryable.
      const last = ctx.history[ctx.history.length - 1]
      if (last && last.role === 'assistant' && last.status === 'error') {
        sctx.lastFailedTurn = { text, attachments }
      } else {
        sctx.lastFailedTurn = null
      }
    } finally {
      isRunning = false
      rl.resume()
      present()
    }
  }

  const retry = async (): Promise<void> => {
    if (!sctx.lastFailedTurn) {
      printStderrLine(c.dim('没有可重试的上一轮。'))
      present()
      return
    }
    // Drop the failed assistant turn so the retry doesn't append to it.
    const last = ctx.history[ctx.history.length - 1]
    if (last && last.role === 'assistant' && last.status === 'error') {
      ctx.history = ctx.history.slice(0, -1)
    }
    const { text, attachments } = sctx.lastFailedTurn
    await sendTurn(text)
  }

  present()

  for await (const line of rl) {
    const input = line.trim()
    if (input === '') {
      idleSigints = 0
      present()
      continue
    }
    idleSigints = 0

    // Close the bordered box + emit model·mode footer before acting on input.
    drawPromptFooter(ctx)

    if (input.startsWith('/')) {
      // Pause the main rl so interactive slash commands (e.g. /mode's menu)
      // can own stdin via their own readline interface without the main rl
      // also capturing the typed input as a follow-up command.
      rl.pause()
      try {
        const res = await dispatchSlash(input, sctx, readSlashInput)
        if (res === null) {
          printStderrLine(c.err(`未知命令: ${input}（/help 查看可用命令）`))
          continue
        }
        if (res.kind === 'exit') break
        if (res.kind === 'retry') {
          await retry()
          continue
        }
        if (res.kind === 'inject' && res.text !== undefined) {
          await sendTurn(res.text)
          continue
        }
      } finally {
        rl.resume()
        present()
      }
      continue
    }

    await sendTurn(input)
  }

  process.removeListener('SIGINT', onSigint)
  await shutdownMcp()
}
