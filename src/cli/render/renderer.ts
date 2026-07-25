import type { AgentEvent } from '../../core/shared/types'
import type { SessionContext } from '../context'
import { reduceChatEvent, type ChatReducerState } from './history-reducer'
import { c, sym } from './colors'
import { streamDelta, markStreamed, hasStreamedThisTurn, resetStreamFlag } from './stream'
import { writeStdout, writeStderr, printStderrLine } from '../util/out'
import { renderToolStart, renderToolEnd } from './tool'
import { renderTodos, resetTodoFrame } from './todo'
import { renderSubagentStart, renderSubagentEnd } from './subagent'
import { handleConfirm } from './confirm'
import { Spinner } from './spinner'

export interface RendererOptions {
  ctx: SessionContext
}

// Creates the onEvent callback passed to runAgent. Each event is BOTH rendered
// to the terminal AND fed to the reducer so history stays in sync for the next
// turn and for persistence.
export function createRenderer(opts: RendererOptions) {
  const { ctx } = opts
  const state: ChatReducerState = {
    messages: ctx.history,
    todos: ctx.todos,
    contextUsed: 0,
    contextMax: 0
  }

  // Track whether we moved off the prompt line this turn (avoid double newlines).
  let firstOutput = true

  // Spinner lives for the whole turn. Paused on any stderr event, resumed
  // after tool/subagent/todo events while no text has streamed yet. Once the
  // model starts emitting text we never resume — the answer owns stdout.
  const spinner = new Spinner()
  let textStarted = false

  function ensureOffPrompt(): void {
    if (firstOutput) {
      writeStdout('\n')
      firstOutput = false
    }
  }

  const onEvent = (event: AgentEvent): void => {
    // Reduce first (history/persistence), then render.
    const next = reduceChatEvent(state, event)
    Object.assign(state, next)

    switch (event.type) {
      case 'message-delta': {
        spinner.stop()
        textStarted = true
        ensureOffPrompt()
        // Sub-agent deltas share stdout (they're part of the answer) but get a
        // role tag so the user can tell who's talking.
        if (event.agentName && !hasStreamedThisTurn()) {
          writeStdout(c.accent(`[${event.agentName}] `))
        }
        streamDelta(event.delta)
        markStreamed()
        break
      }
      case 'message': {
        // Fallback for non-streaming models. If we already streamed this turn,
        // the content is already on screen — skip to avoid duplication.
        if (!hasStreamedThisTurn()) {
          spinner.stop()
          textStarted = true
          ensureOffPrompt()
          if (event.agentName) writeStdout(c.accent(`[${event.agentName}] `))
          if (event.content) {
            writeStdout(event.content)
            writeStdout('\n')
          }
        }
        break
      }
      case 'tool-start': {
        spinner.stop()
        renderToolStart(event.tool, event.input, event.agentName)
        break
      }
      case 'tool-end': {
        spinner.stop()
        renderToolEnd(event.tool, event.output, event.durationMs, event.agentName)
        if (!textStarted) spinner.start()
        break
      }
      case 'todo-update': {
        if (event.agentId === undefined) {
          spinner.stop()
          renderTodos(event.todos)
          if (!textStarted) spinner.start()
        }
        break
      }
      case 'context-usage': {
        if (ctx.verbose && event.agentId === undefined) {
          spinner.stop()
          const pct = event.max > 0 ? Math.round((event.used / event.max) * 100) : 0
          printStderrLine(c.dim(`ctx ${pct}% (${event.used}/${event.max} tokens)`))
          if (!textStarted) spinner.start()
        }
        break
      }
      case 'confirm-request': {
        spinner.stop()
        const manager = ctx.currentRun?.manager
        if (manager) {
          // Fire-and-forget; onEvent stays synchronous. The agent's
          // ConfirmManager.request() promise stays pending until respond().
          void handleConfirm(event, manager)
        }
        break
      }
      case 'subagent-start': {
        spinner.stop()
        renderSubagentStart(event.roleName, event.task)
        break
      }
      case 'subagent-end': {
        spinner.stop()
        renderSubagentEnd(event.roleName, event.summary, event.ok)
        if (!textStarted) spinner.start()
        break
      }
      case 'retry': {
        spinner.stop()
        printStderrLine(
          c.dim(`${sym.retry} 重试 ${event.attempt}/${event.maxAttempts}（${event.delayMs}ms 后）— ${event.reason}`)
        )
        if (!textStarted) spinner.start('重试中…')
        break
      }
      case 'error': {
        if (event.agentId === undefined) {
          spinner.stopFinal()
          writeStderr('\n')
          printStderrLine(c.err(`${sym.err} ${event.message}`))
          if (event.guidance) printStderrLine(c.dim(`  → ${event.guidance}`))
          if (event.retryable) printStderrLine(c.dim('  输入 /retry 重试'))
        }
        break
      }
      case 'interrupted': {
        spinner.stopFinal()
        printStderrLine(c.dim(`${sym.stop} 已停止`))
        break
      }
      case 'done': {
        spinner.stopFinal()
        // If any text streamed, terminate its line. Otherwise nothing to do.
        if (hasStreamedThisTurn()) {
          writeStdout('\n')
        }
        resetTodoFrame()
        break
      }
    }
  }

  return {
    onEvent,
    spinner,
    // Final reduced state — run.ts copies messages/todos back into ctx.
    getState: (): ChatReducerState => state
  }
}
