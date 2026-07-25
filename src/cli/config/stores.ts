import type { Command } from 'commander'
import { createConversationStore, type ConversationStore } from '../../core/conversations/store'
import { createMcpConfigStore, type McpConfigStore } from '../../core/mcp/config-store'
import { getMemoryStore, type MemoryStore } from '../../core/agent/memory'
import { getRoleStore, type RoleConfigStore } from '../../core/agent/roles'
import { getSkillStore, type SkillConfigStore } from '../../core/agent/skills'
import { createLayeredSkillStore, createLayeredRoleStore, createLayeredMcpStore } from './layered'
import { resolveConfigDir, resolveProjectDir } from '../paths'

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

// projectDir overlays a project-level <workspace>/.kate on the global ~/.kate:
// reads merge (project wins on key collision), writes land on `writeTarget`.
// conversation/memory stay global-only (not layered). File-backed skills/agents
// scanned from projectDir/.kate are visible on reads regardless of writeTarget.
export function createStores(
  configDir: string,
  projectDir?: string,
  writeTarget: 'global' | 'project' = 'global'
): Stores {
  return {
    configDir,
    conversationStore: createConversationStore(configDir),
    mcpConfigStore: createLayeredMcpStore(
      createMcpConfigStore(configDir),
      projectDir ? createMcpConfigStore(projectDir) : undefined,
      writeTarget
    ),
    memoryStore: getMemoryStore(configDir),
    roleStore: createLayeredRoleStore(
      getRoleStore(configDir),
      projectDir ? getRoleStore(projectDir) : undefined,
      configDir,
      projectDir,
      writeTarget
    ),
    skillStore: createLayeredSkillStore(
      getSkillStore(configDir),
      projectDir ? getSkillStore(projectDir) : undefined,
      configDir,
      projectDir,
      writeTarget
    )
  }
}

// Resolve stores from the CLI's global --local flag: when set, scope writes to
// <cwd>/.kate; reads always merge project over global, so file-backed skills /
// agents dropped into <cwd>/.kate are visible whether or not --local is set.
export function createStoresFromCli(program: Command): Stores {
  const local = (program.opts() as { local?: boolean }).local === true
  return createStores(
    resolveConfigDir(),
    resolveProjectDir(process.cwd()),
    local ? 'project' : 'global'
  )
}
