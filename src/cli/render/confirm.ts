import * as readline from 'node:readline/promises'
import { stdin, stderr } from 'node:process'
import type { ConfirmManager } from '../../core/agent/confirm'
import { c, sym } from './colors'
import { printStderrLine } from '../util/out'

interface ConfirmEvent {
  id: string
  tool: string
  input: unknown
  agentId?: string
  agentName?: string
}

// Blocks on a dedicated readline interface until the user answers y/N/a. The
// agent's ConfirmManager.request() promise stays pending until respond().
//
// Uses an INDEPENDENT interface (input=stdin, output=stderr) and deliberately
// does NOT touch the REPL's main readline: the main rl is already paused for
// the whole turn by sendTurn, and pausing/resuming it from here would un-pause
// input mid-run. This independent interface owns stdin exclusively for the
// duration of the question (the paused main rl isn't consuming it), then
// .close() detaches so the main rl's listener is untouched.
export async function handleConfirm(evt: ConfirmEvent, manager: ConfirmManager): Promise<void> {
  const who = evt.agentName ? `${c.accent(`[${evt.agentName}] `)}` : ''
  printStderrLine(`\n${c.warn(`${sym.warn} 确认操作`)} ${who}${c.tool(evt.tool)}`)
  const inputPreview = safeStringify(evt.input).slice(0, 200)
  printStderrLine(c.dim(`  ${inputPreview}`))

  const rl = readline.createInterface({ input: stdin, output: stderr, terminal: false })
  let answer = ''
  try {
    answer = (await rl.question(c.dim('允许执行？ [y/N/a=允许且不再询问] '))).trim().toLowerCase()
  } finally {
    rl.close()
  }

  if (answer === 'a') {
    manager.respond(evt.id, true, true)
  } else {
    manager.respond(evt.id, answer === 'y' || answer === 'yes', false)
  }
}

function safeStringify(input: unknown): string {
  try {
    return JSON.stringify(input)
  } catch {
    return String(input)
  }
}
