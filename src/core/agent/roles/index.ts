import { createRoleConfigStore, type RoleConfigStore } from './config-store'

// Stateless factory (not singleton): project-level .kate needs its own instance.
export function getRoleStore(userDataDir: string): RoleConfigStore {
  return createRoleConfigStore(userDataDir)
}

export type { RoleConfigStore }
