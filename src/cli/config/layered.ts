import type { SkillConfigStore } from '../../core/agent/skills'
import type { RoleConfigStore } from '../../core/agent/roles'
import type { McpConfigStore } from '../../core/mcp/config-store'
import type { AgentRole, SkillConfig } from '../../core/shared/types'
import { scanKateDir, fileSkillToConfig, fileAgentToRole } from '../../core/agent/skills/scanner'

type WriteTarget = 'global' | 'project'

// Merge multiple sources, keeping the first occurrence of each key. Sources are
// ordered highest-priority first — pass [projectFiles, projectJSON, globalFiles,
// globalJSON] to get file > JSON > builtin precedence.
function mergeByPriority<T>(sources: T[][], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const src of sources) {
    for (const item of src) {
      const k = keyOf(item)
      if (!seen.has(k)) {
        seen.add(k)
        result.push(item)
      }
    }
  }
  return result
}

// File-backed skill id prefix — update/remove refuse these so users edit the
// .md file instead of trying to mutate a non-persisted entry through the store.
const FILE_ID_PREFIX = 'file:'

// `writeTarget` only affects add() (where brand-new ids land); update/remove
// always follow the id to whichever layer holds it. list() always merges, and
// additionally injects file-backed skills scanned from .kate/skills/*.md.
// (Commands scanned from .kate/commands/*.md are NOT exposed here — they stay
// agent-invisible and only answer to the /name slash trigger in the REPL.)
export function createLayeredSkillStore(
  globalStore: SkillConfigStore,
  projectStore: SkillConfigStore | undefined,
  globalScanDir: string,
  projectScanDir: string | undefined,
  writeTarget: WriteTarget = 'global'
): SkillConfigStore {
  const target = writeTarget === 'project' ? (projectStore ?? globalStore) : globalStore
  return {
    async list() {
      const [g, p, gf, pf] = await Promise.all([
        globalStore.list(),
        projectStore?.list() ?? [],
        scanKateDir(globalScanDir),
        scanKateDir(projectScanDir)
      ])
      const fileSkills: SkillConfig[] = [...pf.skills, ...gf.skills].map(fileSkillToConfig)
      // Precedence: project files > project JSON > global files > global JSON.
      return mergeByPriority([fileSkills, p, g], s => s.name)
    },
    async add(config) {
      return target.add(config)
    },
    async update(config) {
      if (config.id.startsWith(FILE_ID_PREFIX)) {
        throw new Error(`Skill "${config.id}" is file-backed; edit the .md in .kate/skills/ instead.`)
      }
      if (projectStore && (await projectStore.list()).some(s => s.id === config.id)) {
        return projectStore.update(config)
      }
      return globalStore.update(config)
    },
    async remove(id) {
      if (id.startsWith(FILE_ID_PREFIX)) {
        return { ok: false }
      }
      if (projectStore && (await projectStore.list()).some(s => s.id === id)) {
        return projectStore.remove(id)
      }
      return globalStore.remove(id)
    }
  }
}

// Like the skill store, but list() also injects file-backed agents scanned from
// .kate/agents/*.md (converted to AgentRole). Those become delegatable via the
// existing delegate tool — no other wiring needed.
export function createLayeredRoleStore(
  globalStore: RoleConfigStore,
  projectStore: RoleConfigStore | undefined,
  globalScanDir: string,
  projectScanDir: string | undefined,
  writeTarget: WriteTarget = 'global'
): RoleConfigStore {
  const target = writeTarget === 'project' ? (projectStore ?? globalStore) : globalStore
  return {
    async list() {
      const [g, p, gf, pf] = await Promise.all([
        globalStore.list(),
        projectStore?.list() ?? [],
        scanKateDir(globalScanDir),
        scanKateDir(projectScanDir)
      ])
      const fileRoles: AgentRole[] = [...pf.agents, ...gf.agents]
        .map(fileAgentToRole)
        .filter((r): r is AgentRole => r !== null)
      // Precedence: project files > project JSON > global files > global JSON.
      // global JSON already includes DEFAULT_ROLES via mergeRoles in the store.
      return mergeByPriority([fileRoles, p, g], r => r.id)
    },
    async add(config) {
      return target.add(config)
    },
    async update(config) {
      if (projectStore && (await projectStore.list()).some(r => r.id === config.id)) {
        return projectStore.update(config)
      }
      return globalStore.update(config)
    },
    async remove(id) {
      if (projectStore && (await projectStore.list()).some(r => r.id === id)) {
        return projectStore.remove(id)
      }
      return globalStore.remove(id)
    },
    async resetBuiltin() {
      const g = await globalStore.resetBuiltin()
      if (projectStore) await projectStore.resetBuiltin()
      return g
    }
  }
}

export function createLayeredMcpStore(
  globalStore: McpConfigStore,
  projectStore: McpConfigStore | undefined,
  writeTarget: WriteTarget = 'global'
): McpConfigStore {
  const target = writeTarget === 'project' ? (projectStore ?? globalStore) : globalStore
  return {
    async list() {
      const [g, p] = await Promise.all([globalStore.list(), projectStore?.list() ?? []])
      return mergeByPriority([p, g], s => s.id)
    },
    async add(config) {
      return target.add(config)
    },
    async update(config) {
      if (projectStore && (await projectStore.list()).some(s => s.id === config.id)) {
        return projectStore.update(config)
      }
      return globalStore.update(config)
    },
    async delete(id) {
      if (projectStore && (await projectStore.list()).some(s => s.id === id)) {
        return projectStore.delete(id)
      }
      return globalStore.delete(id)
    }
  }
}
