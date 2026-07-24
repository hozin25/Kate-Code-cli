import * as readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import type { SessionContext } from '../context'
import { runTurn, type TurnInput } from '../run'
import { shutdownMcp } from '../util/cleanup'
import { dispatchSlash, type SlashContext } from './slash-commands'
import { printBanner } from './banner'
import { printStderrLine } from '../util/out'
import { c } from '../render/colors'

const PROMPT = c.dim('❯ ')

export async function startRepl(ctx: SessionContext): Promise<void> {
  printBanner(ctx)

  const isTTY = process.stdin.isTTY === true && process.stdout.isTTY === true
  const rl = readline.createInterface({
    input: stdin,
    output: stdout,
    prompt: PROMPT,
    terminal: isTTY
  })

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
    rl.prompt()
  }
  process.on('SIGINT', onSigint)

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
      rl.prompt()
    }
  }

  const retry = async (): Promise<void> => {
    if (!sctx.lastFailedTurn) {
      printStderrLine(c.dim('没有可重试的上一轮。'))
      rl.prompt()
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

  rl.prompt()

  for await (const line of rl) {
    const input = line.trim()
    if (input === '') {
      idleSigints = 0
      rl.prompt()
      continue
    }
    idleSigints = 0

    if (input.startsWith('/')) {
      const result = await dispatchSlash(input, sctx)
      if (result === null) {
        printStderrLine(c.err(`未知命令: ${input}（/help 查看可用命令）`))
        rl.prompt()
        continue
      }
      const res = await result
      if (res.kind === 'exit') break
      if (res.kind === 'retry') {
        await retry()
        continue
      }
      rl.prompt()
      continue
    }

    await sendTurn(input)
  }

  process.removeListener('SIGINT', onSigint)
  await shutdownMcp()
}
