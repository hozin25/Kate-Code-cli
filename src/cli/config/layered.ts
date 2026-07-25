import type { SkillConfigStore } from '../../core/agent/skills'
import type { RoleConfigStore } from '../../core/agent/roles'
import type { McpConfigStore } from '../../core/mcp/config-store'

type WriteTarget = 'global' | 'project'

// Merge two store layers: project entries override global ones on key collision.
function mergeByKey<T>(globalItems: T[], projectItems: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set(projectItems.map(keyOf))
  return [...projectItems, ...globalItems.filter(item => !seen.has(keyOf(item)))]
}

// `writeTarget` only affects add() (where brand-new ids land); update/remove
// always follow the id to whichever layer holds it. list() always merges.
export function createLayeredSkillStore(
  globalStore: SkillConfigStore,
  projectStore: SkillConfigStore | undefined,
  writeTarget: WriteTarget = 'global'
): SkillConfigStore {
  const target = writeTarget === 'project' ? (projectStore ?? globalStore) : globalStore
  return {
    async list() {
      const [g, p] = await Promise.all([globalStore.list(), projectStore?.list() ?? []])
      return mergeByKey(g, p, s => s.name)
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
    async remove(id) {
      if (projectStore && (await projectStore.list()).some(s => s.id === id)) {
        return projectStore.remove(id)
      }
      return globalStore.remove(id)
    }
  }
}

export function createLayeredRoleStore(
  globalStore: RoleConfigStore,
  projectStore: RoleConfigStore | undefined,
  writeTarget: WriteTarget = 'global'
): RoleConfigStore {
  const target = writeTarget === 'project' ? (projectStore ?? globalStore) : globalStore
  return {
    async list() {
      const [g, p] = await Promise.all([globalStore.list(), projectStore?.list() ?? []])
      return mergeByKey(g, p, r => r.id)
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
      return mergeByKey(g, p, s => s.id)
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
