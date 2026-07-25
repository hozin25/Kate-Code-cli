import { homedir } from 'node:os'
import { join } from 'node:path'

// Config directory for the CLI. Order: KATE_CONFIG_DIR env var > ~/.kate.
// Mirrors the desktop app's userData dir layout (conversations/, mcp-config.json,
// roles-config.json, skills-config.json, memory.json, config.json) so a user
// could even symlink it to share config between the two.
export function resolveConfigDir(override?: string): string {
  if (override && override.trim().length > 0) return override.trim()
  const fromEnv = process.env['KATE_CONFIG_DIR']
  if (fromEnv && fromEnv.trim().length > 0) return fromEnv.trim()
  return join(homedir(), '.kate')
}

// Project-level config dir: <workspace>/.kate. Created lazily on first write.
export function resolveProjectDir(workspace: string): string {
  return join(workspace, '.kate')
}
