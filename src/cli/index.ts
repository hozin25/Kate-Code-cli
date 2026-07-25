import { Command } from 'commander'
import { resolve } from 'node:path'
import { loadEnv } from './env'
import { resolveConfigDir } from './paths'
import { createContext, type SessionContext } from './context'
import { startRepl } from './repl/repl'
import { registerCleanup } from './util/cleanup'
import { installLogFilter } from './util/logger'
import { attachSubcommands } from './config/program'

export interface ReplOptions {
  workspace?: string
  model?: string
  mode?: 'plan' | 'act'
  attach?: string[]
  env?: string
  noMcp?: boolean
  local?: boolean
  // Maps to SessionContext mode='bypass'. Kept separate from `mode` so the
  // dangerous no-confirm path can't be reached via `--mode bypass` (typo/alias
  // surface) — only via this explicitly-named flag.
  bypassPermissions?: boolean
}

// Entry point invoked by bin/kate.ts. Steps mirror the desktop app's startup:
// load .env -> resolve config dir -> build SessionContext (which initializes
// MCP) -> enter the REPL. Subcommands (mcp/roles/...) short-circuit before the
// REPL via commander.
export async function main(argv: string[]): Promise<void> {
  registerCleanup()
  installLogFilter()

  const program = new Command()
  program
    .name('kate')
    .description('LangChain code agent — interactive REPL')
    .allowUnknownOption(false)
    .option('-w, --workspace <path>', 'workspace directory (default: cwd)')
    .option('-m, --model <id>', 'model id (default: last used or glm-5.2)')
    .option('--mode <plan|act>', 'start mode (default: last used or act)')
    .option('--bypass-permissions', '启动为 bypass 模式：跳过所有工具确认（危险，不持久化）')
    .option('-a, --attach <path...>', 'files to attach to the first message')
    .option('--env <path>', 'path to .env (default: cwd/.env or ~/.kate/.env)')
    .option('--no-mcp', 'skip MCP server initialization')
    .option('-L, --local', 'REPL 写入与子命令均作用于项目级 .kate（workspace 本地）')
    .action(async (opts: ReplOptions) => {
      await runRepl(opts)
    })

  attachSubcommands(program)

  await program.parseAsync(argv, { from: 'user' })
}

async function runRepl(opts: ReplOptions): Promise<void> {
  const configDir = resolveConfigDir()
  loadEnv({ envPath: opts.env, configDir })

  const ctx: SessionContext = await createContext({
    configDir,
    workspace: resolve(opts.workspace ?? process.cwd()),
    modelId: opts.model,
    // bypass takes precedence: it's 'act' behavior + no-confirm, so a stray
    // --mode value alongside --bypass-permissions doesn't weaken it.
    mode: opts.bypassPermissions
      ? 'bypass'
      : opts.mode === 'plan'
        ? 'plan'
        : opts.mode === 'act'
          ? 'act'
          : undefined,
    attachments: opts.attach?.map(p => ({ name: p.split(/[\\/]/).pop() ?? p, path: resolve(p) })),
    noMcp: opts.noMcp ?? false,
    writeTarget: opts.local ? 'project' : 'global'
  })

  await startRepl(ctx)
}
