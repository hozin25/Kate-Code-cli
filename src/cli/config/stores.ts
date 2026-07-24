import { createConversationStore, type ConversationStore } from '../../core/conversations/store'
import { createMcpConfigStore, type McpConfigStore } from '../../core/mcp/config-store'
import { getMemoryStore, type MemoryStore } from '../../core/agent/memory'
import { getRoleStore, type RoleConfigStore } from '../../core/agent/roles'
import { getSkillStore, type SkillConfigStore } from '../../core/agent/skills'

// Lightweight store access for subcommands. Unlike createContext(), this does
// NOT spawn MCP child processes — most config commands (list/add/remove) only
// touch JSON. Callers that need live MCP state (status/tools) initialize the
// manager themselves.
export interface Stores {
  readonly configDir: string
  readonly conversationStore: ConversationStore
  readonly mcpConfigStore: McpConfigStore
  readonly memoryStore: MemoryStore
  readonly roleStore: RoleConfigStore
  readonly skillStore: SkillConfigStore
}

export function createStores(configDir: string): Stores {
  return {
    configDir,
    conversationStore: createConversationStore(configDir),
    mcpConfigStore: createMcpConfigStore(configDir),
    memoryStore: getMemoryStore(configDir),
    roleStore: getRoleStore(configDir),
    skillStore: getSkillStore(configDir)
  }
}
