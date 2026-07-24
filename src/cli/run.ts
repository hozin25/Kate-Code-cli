import type { ChatMessage, FileAttachment } from '@shared/types'
import { runAgent } from '../core/agent'
import { ConfirmManager } from '../core/agent/confirm'
import { getMemoryStore } from '../core/agent/memory'
import { createRenderer } from './render/renderer'
import { resetStreamFlag } from './render/stream'
import { snapshotConversation, type SessionContext } from './context'

export interface TurnInput {
  text: string
  attachments?: FileAttachment[]
}

// Drives one turn of the conversation. Mirrors the desktop app's
// ipc/index.ts `agent:run` handler + renderer/stores/chat.ts runTurn:
//   1. snapshot history BEFORE this turn's user message
//   2. new AbortController + ConfirmManager(signal, onEvent)
//   3. snapshot roles/skills/memoryStore from the stores
//   4. getMcpManager().getTools() for mcpTools
//   5. runAgent({...})
//   6. copy reduced history/todos back into ctx, persist once on terminal event
export async function runTurn(ctx: SessionContext, input: TurnInput): Promise<void> {
  // History the agent sees = everything before this turn's user message.
  const historySnapshot = ctx.history.slice()

  // Seed the reducer with this turn's user message so the persisted history
  // includes it (the agent never emits a user event).
  const userMessage: ChatMessage = {
    id: crypto.randomUUID(),
    role: 'user',
    content: input.text,
    attachments: input.attachments?.map(a => ({ name: a.name })),
    createdAt: Date.now()
  }
  // ctx.history is temporarily set to [snapshot + userMsg] so the renderer's
  // reducer initial state contains the user message.
  const seededHistory = [...historySnapshot, userMessage]
  const prevHistory = ctx.history
  ctx.history = seededHistory

  resetStreamFlag()
  const renderer = createRenderer({ ctx })
  renderer.spinner.start('思考中…')

  const controller = new AbortController()
  const manager = new ConfirmManager(controller.signal, renderer.onEvent)
  ctx.currentRun = { controller, manager }

  try {
    const [roles, skills] = await Promise.all([
      ctx.roleStore.list(),
      ctx.skillStore.list()
    ])
    const memoryStore = getMemoryStore(ctx.configDir)

    await runAgent({
      message: input.text,
      workspace: ctx.workspace,
      modelId: ctx.modelId,
      attachments: input.attachments,
      history: historySnapshot,
      signal: controller.signal,
      onEvent: renderer.onEvent,
      confirm: manager.request.bind(manager),
      mcpTools: ctx.mcpTools(),
      roles,
      skills,
      mode: ctx.mode,
      memoryStore
    })

    // Copy reduced state back into ctx.
    const finalState = renderer.getState()
    ctx.history = finalState.messages
    ctx.todos = finalState.todos

    // Persist once per turn.
    const conv = snapshotConversation(ctx)
    ctx.conversationId = conv.id
    await ctx.conversationStore.saveConversation(conv)
  } catch (err) {
    // The agent layer normally emits an `error` event; if something escaped
    // that, surface it here and keep history stable (drop the partial turn).
    renderer.spinner.stopFinal()
    ctx.history = prevHistory
    const msg = err instanceof Error ? err.message : String(err)
    process.stderr.write(`✖ 运行失败: ${msg}\n`)
  } finally {
    ctx.currentRun = null
  }
}
