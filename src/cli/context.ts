import { mkdir } from 'node:fs/promises'
import type { StructuredTool } from '@langchain/core/tools'
import type {
  AgentMode,
  ChatMessage,
  Conversation,
  FileAttachment,
  TodoItem
} from '../core/shared/types'
import { createConversationStore, type ConversationStore } from '../core/conversations/store'
import { getMcpManager } from '../core/mcp/manager'
import { createMcpConfigStore, type McpConfigStore } from '../core/mcp/config-store'
import { getMemoryStore, type MemoryStore } from '../core/agent/memory'
import { getRoleStore, type RoleConfigStore } from '../core/agent/roles'
import { getSkillStore, type SkillConfigStore } from '../core/agent/skills'
import {
  createLayeredSkillStore,
  createLayeredRoleStore,
  createLayeredMcpStore
} from './config/layered'
import { resolveProjectDir } from './paths'
import { DEFAULT_MODEL_ID, listModels } from '../core/agent/llm'
import type { ConfirmManager } from '../core/agent/confirm'

export interface SessionOptions {
  configDir: string
  workspace: string
  modelId?: string
  mode?: AgentMode
  attachments?: FileAttachment[]
  noMcp?: boolean
  // Where add() operations land in the REPL: 'global' (~/.kate, default) or
  // 'project' (<workspace>/.kate). Reads always merge project over global.
  writeTarget?: 'global' | 'project'
}

// One SessionContext per process. Holds every store + the MCP manager, the
// user's runtime choices (workspace/model/mode), and the live conversation
// state (history + todos). REPL slash commands and `kate <subcommand>` both
// resolve stores from here, so they always agree.
export interface SessionContext {
  readonly configDir: string
  readonly projectDir: string
  workspace: string
  modelId: string
  mode: AgentMode
  attachments: FileAttachment[]
  verbose: boolean
  markdown: boolean
  history: ChatMessage[]
  todos: TodoItem[]
  // The current in-flight run, if any. The renderer reads currentRun.manager
  // to resolve confirm-request events; repl reads currentRun.controller to
  // abort on Ctrl+C.
  currentRun: { controller: AbortController; manager: ConfirmManager } | null

  readonly conversationStore: ConversationStore
  readonly mcpConfigStore: McpConfigStore
  readonly memoryStore: MemoryStore
  readonly roleStore: RoleConfigStore
  readonly skillStore: SkillConfigStore

  // Active conversation id, so saveConversation updates in place instead of
  // creating a new file each turn. Undefined until the first turn lands.
  conversationId?: string

  mcpTools(): StructuredTool[]
}

export async function createContext(opts: SessionOptions): Promise<SessionContext> {
  const projectDir = resolveProjectDir(opts.workspace)
  // Bootstrap the project dir eagerly so <workspace>/.kate is visible on first
  // launch — layered stores read it regardless of writeTarget, and an empty dir
  // is harmless. Lazy creation (first write) would leave it invisible.
  await mkdir(projectDir, { recursive: true })
  const writeTarget = opts.writeTarget ?? 'global'
  const conversationStore = createConversationStore(opts.configDir)
  const memoryStore = getMemoryStore(opts.configDir)
  // Project layer points at <workspace>/.kate (created above); layered stores
  // merge project over global for reads and write to the configured target.
  const roleStore = createLayeredRoleStore(
    getRoleStore(opts.configDir),
    getRoleStore(projectDir),
    opts.configDir,
    projectDir,
    writeTarget
  )
  const skillStore = createLayeredSkillStore(
    getSkillStore(opts.configDir),
    getSkillStore(projectDir),
    opts.configDir,
    projectDir,
    writeTarget
  )
  const mcpConfigStore = createLayeredMcpStore(
    createMcpConfigStore(opts.configDir),
    createMcpConfigStore(projectDir),
    writeTarget
  )

  if (!opts.noMcp) {
    const configs = await mcpConfigStore.list()
    await getMcpManager().initialize(configs)
  }

  // Resolve model/mode: explicit CLI flag > last-used (persisted) > defaults.
  // `undefined` opts means "no flag passed" — fall through to the remembered
  // value so the REPL starts in the same model/mode the user left it in.
  const rememberedModel = opts.modelId === undefined ? await conversationStore.getLastModel() : null
  const rememberedMode = opts.mode === undefined ? await conversationStore.getLastMode() : null
  // Drop a remembered model that no longer exists in the registry (e.g. a
  // model removed in an update) — fall back to the default rather than 401.
  const modelId =
    opts.modelId ?? (rememberedModel && listModels().some(m => m.id === rememberedModel) ? rememberedModel : DEFAULT_MODEL_ID)
  const mode = opts.mode ?? rememberedMode ?? 'act'

  const ctx: SessionContext = {
    configDir: opts.configDir,
    projectDir,
    workspace: opts.workspace,
    modelId,
    mode,
    attachments: opts.attachments ?? [],
    verbose: false,
    markdown: false,
    history: [],
    todos: [],
    currentRun: null,
    conversationStore,
    mcpConfigStore,
    memoryStore,
    roleStore,
    skillStore,
    mcpTools: () => getMcpManager().getTools()
  }

  await conversationStore.setLastWorkspace(opts.workspace)
  await conversationStore.setLastModel(ctx.modelId)
  // bypass is a per-launch overlay (entered only via --bypass-permissions) and
  // must NOT be remembered — otherwise the next plain `kate` would resume in a
  // no-confirm state. Only persist the durable plan/act choice.
  if (ctx.mode !== 'bypass') await conversationStore.setLastMode(ctx.mode)
  return ctx
}

// Build a Conversation snapshot for persistence. Called at end of each turn.
export function snapshotConversation(ctx: SessionContext): Conversation {
  const now = Date.now()
  return {
    id: ctx.conversationId ?? crypto.randomUUID(),
    title: deriveTitle(ctx),
    workspace: ctx.workspace,
    createdAt: ctx.history[0]?.createdAt ?? now,
    updatedAt: now,
    messages: ctx.history,
    todos: ctx.todos
  }
}

function deriveTitle(ctx: SessionContext): string {
  const firstUser = ctx.history.find(m => m.role === 'user')
  if (firstUser) {
    return firstUser.content.slice(0, 60).replace(/\s+/g, ' ').trim()
  }
  return '新对话'
}
