import { createSkillConfigStore, type SkillConfigStore } from './config-store'

// Stateless factory (not singleton): project-level .kate needs its own instance.
export function getSkillStore(userDataDir: string): SkillConfigStore {
  return createSkillConfigStore(userDataDir)
}

export type { SkillConfigStore }