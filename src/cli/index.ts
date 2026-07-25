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
    mode: opts.mode === 'plan' ? 'plan' : opts.mode === 'act' ? 'act' : undefined,
    attachments: opts.attach?.map(p => ({ name: p.split(/[\\/]/).pop() ?? p, path: resolve(p) })),
    noMcp: opts.noMcp ?? false,
    writeTarget: opts.local ? 'project' : 'global'
  })

  await startRepl(ctx)
}
