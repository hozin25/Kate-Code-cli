import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { config as dotenvConfig } from 'dotenv'

// The core agent layer never loads .env (that was the Electron entry's job).
// The CLI must load it itself BEFORE any createLlm() call, or GLM_API_KEY is
// empty and every run emits an auth error. Search order: explicit --env flag >
// cwd/.env > config-dir/.env.
export function loadEnv(opts: { envPath?: string; configDir: string }): void {
  const candidates = [opts.envPath, join(process.cwd(), '.env'), join(opts.configDir, '.env')]
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
    .map(p => resolve(p))

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      // dotenv 17 prints an "injected env" tip to the console; quiet suppresses it.
      dotenvConfig({ path: candidate, quiet: true } as Record<string, unknown>)
      break
    }
  }

  // cc switch / Claude Code leave ANTHROPIC_AUTH_TOKEN=PROXY_MANAGED and
  // ANTHROPIC_BASE_URL pointing at a local proxy that swaps in the real token.
  // @anthropic-ai/sdk reads these as authToken/baseURL, injecting a bogus
  // `Authorization: Bearer PROXY_MANAGED` that bigmodel rejects with 401 even
  // though our x-api-key (GLM_API_KEY) is valid. Kate-Code talks to bigmodel
  // directly via GLM_* — strip these so ChatAnthropic only sends the x-api-key
  // we configure.
  delete process.env.ANTHROPIC_AUTH_TOKEN
  delete process.env.ANTHROPIC_BASE_URL
}
