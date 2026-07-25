import type { AgentEvent, ChatMessage, TodoItem } from '../../core/shared/types'

// Ported verbatim from the desktop app's src/renderer/src/stores/chatReducer.ts.
// It is a pure function (no React/Zustand dependency) that reduces the 14
// AgentEvent types into a flat ChatMessage[] history. The CLI uses it both to
// accumulate conversation history for the next turn's runAgent({ history }) and
// to persist the conversation to disk. Keeping the semantics identical means
// CLI history matches the desktop app (sub-agent agentId scoping, done empty
// -placeholder drop, root-only errors, etc.).

export interface ChatReducerState {
  messages: ChatMessage[]
  todos: TodoItem[]
  contextUsed: number
  contextMax: number
}

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return Math.random().toString(36).slice(2)
}

// Last assistant message still streaming for a given agent. agentId undefined
// means the root agent; a sub-agent's messages carry their own agentId, so the
// strict equality correctly separates the two streams.
function lastRunningAssistant(messages: ChatMessage[], agentId?: string): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.role === 'assistant' && m.status === 'running' && m.agentId === agentId) {
      return i
    }
  }
  return -1
}

function lastRunningTool(messages: ChatMessage[], agentId?: string): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.role === 'tool' && m.status === 'running' && m.agentId === agentId) {
      return i
    }
  }
  return -1
}

function appendOrCreateAssistant(
  messages: ChatMessage[],
  agentId: string | undefined,
  agentName: string | undefined,
  chunk: string
): ChatMessage[] {
  const idx = lastRunningAssistant(messages, agentId)
  // Only absorb text into an existing running placeholder while it is still the
  // LAST message. A tool-start pushes a tool card after the placeholder; any
  // text the model emits AFTER that tool must start a fresh bubble below it.
  if (idx >= 0 && idx === messages.length - 1) {
    const copy = messages.slice()
    const cur = copy[idx]!
    copy[idx] = { ...cur, content: cur.content + chunk }
    return copy
  }
  return [
    ...messages,
    {
      id: uid(),
      role: 'assistant',
      content: chunk,
      status: 'running' as const,
      agentId,
      agentName,
      createdAt: Date.now()
    }
  ]
}

export function reduceChatEvent(state: ChatReducerState, event: AgentEvent): ChatReducerState {
  switch (event.type) {
    case 'message':
      return {
        ...state,
        messages: appendOrCreateAssistant(state.messages, event.agentId, event.agentName, event.content)
      }

    case 'message-delta':
      return {
        ...state,
        messages: appendOrCreateAssistant(state.messages, event.agentId, event.agentName, event.delta)
      }

    case 'todo-update':
      // A sub-agent's todos must never overwrite the root plan.
      if (event.agentId !== undefined) return state
      return { ...state, todos: event.todos }

    case 'context-usage':
      if (event.agentId !== undefined) return state
      return { ...state, contextUsed: event.used, contextMax: event.max }

    case 'tool-start':
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: uid(),
            role: 'tool',
            toolName: event.tool,
            toolInput: event.input,
            content: JSON.stringify(event.input, null, 2),
            status: 'running' as const,
            agentId: event.agentId,
            agentName: event.agentName,
            createdAt: Date.now()
          }
        ]
      }

    case 'tool-end': {
      const idx = lastRunningTool(state.messages, event.agentId)
      if (idx < 0) return state
      const copy = state.messages.slice()
      const cur = copy[idx]!
      copy[idx] = {
        ...cur,
        content: event.output,
        status: 'done' as const,
        durationMs: event.durationMs
      }
      return { ...state, messages: copy }
    }

    case 'subagent-start': {
      const idx = lastRunningTool(state.messages, undefined)
      if (idx < 0) return state
      const cur = state.messages[idx]!
      if (cur.toolName !== 'delegate') return state
      const copy = state.messages.slice()
      copy[idx] = { ...cur, content: `委派给 ${event.roleName}：${event.task}` }
      return { ...state, messages: copy }
    }

    case 'subagent-end': {
      const idx = lastRunningTool(state.messages, undefined)
      if (idx < 0) return state
      const cur = state.messages[idx]!
      if (cur.toolName !== 'delegate' || cur.status !== 'running') return state
      const copy = state.messages.slice()
      copy[idx] = { ...cur, content: event.summary }
      return { ...state, messages: copy }
    }

    case 'error': {
      if (event.agentId !== undefined) return state
      const idx = lastRunningAssistant(state.messages, undefined)
      if (idx >= 0) {
        const copy = state.messages.slice()
        const cur = copy[idx]!
        copy[idx] = {
          ...cur,
          content: `⚠️ ${event.message}`,
          status: 'error' as const,
          errorKind: event.kind,
          guidance: event.guidance,
          retryable: event.retryable
        }
        return { ...state, messages: copy }
      }
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: uid(),
            role: 'assistant',
            content: `⚠️ ${event.message}`,
            status: 'error' as const,
            errorKind: event.kind,
            guidance: event.guidance,
            retryable: event.retryable,
            createdAt: Date.now()
          }
        ]
      }
    }

    case 'interrupted': {
      const msgs = state.messages
        .filter(
          m =>
            !(
              m.agentId === undefined &&
              m.status === 'running' &&
              m.role === 'assistant' &&
              m.content.length === 0
            )
        )
        .map(m =>
          m.agentId === undefined && m.status === 'running' ? { ...m, status: 'done' as const } : m
        )
      return {
        ...state,
        messages: [
          ...msgs,
          {
            id: uid(),
            role: 'assistant' as const,
            content: '⏹ 已停止生成',
            status: 'done' as const,
            createdAt: Date.now()
          }
        ]
      }
    }

    case 'done': {
      const hasContent = state.messages.some(m => m.role === 'assistant' && m.content.length > 0)
      const messages = state.messages
        .filter(
          m =>
            !(
              m.agentId === undefined &&
              m.role === 'assistant' &&
              m.status === 'running' &&
              m.content.length === 0 &&
              hasContent
            )
        )
        .map(m => {
          if (m.agentId !== undefined) return m
          if (m.status !== 'running') return m
          if (m.role === 'assistant' && m.content.length === 0) {
            return {
              ...m,
              content: '⚠️ 未收到响应，请检查网络与 API key 后用 /retry 重试。',
              status: 'error' as const
            }
          }
          return { ...m, status: 'done' as const }
        })
      return { ...state, messages }
    }

    default:
      // 'retry' and 'confirm-request' don't mutate persisted history.
      return state
  }
}
