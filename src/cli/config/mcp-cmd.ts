import type { Command } from 'commander'
import { resolveConfigDir } from '../paths'
import { loadEnv } from '../env'
import { createStoresFromCli } from './stores'
import { getMcpManager } from '../../core/mcp/manager'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

function parseCsv(value: string | undefined): string[] {
  if (!value) return []
  return value.split(',').map(s => s.trim()).filter(s => s.length > 0)
}

function parseEnv(value: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const pair of parseCsv(value)) {
    const eq = pair.indexOf('=')
    if (eq > 0) out[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim()
  }
  return out
}

async function ensureManagerInitialized(program: Command): Promise<void> {
  const configDir = resolveConfigDir()
  loadEnv({ configDir })
  const stores = createStoresFromCli(program)
  const configs = await stores.mcpConfigStore.list()
  await getMcpManager().initialize(configs)
}

export function attachMcpCommands(program: Command): void {
  const mcp = program.command('mcp').description('管理 MCP 服务器')

  mcp
    .command('list')
    .description('列出已配置的 MCP 服务器（配置，非连接状态）')
    .action(async () => {
      const stores = createStoresFromCli(program)
      const configs = await stores.mcpConfigStore.list()
      if (configs.length === 0) {
        printStderrLine(c.dim('未配置 MCP 服务器。'))
        return
      }
      for (const cfg of configs) {
        const mark = cfg.enabled ? c.ok('on') : c.dim('off')
        printStderrLine(`  ${mark} ${c.tool(cfg.name.padEnd(20))} ${cfg.command} ${c.dim(cfg.args.join(' '))}`)
      }
    })

  mcp
    .command('add <name> <command>')
    .description('添加一个 MCP 服务器')
    .option('--args <a,b,c>', '逗号分隔的参数')
    .option('--env <K=V,K=V>', '环境变量')
    .option('--disabled', '添加但默认禁用')
    .action(async (name: string, command: string, opts: { args?: string; env?: string; disabled?: boolean }) => {
      const stores = createStoresFromCli(program)
      const entry = await stores.mcpConfigStore.add({
        name,
        command,
        args: parseCsv(opts.args),
        env: parseEnv(opts.env),
        enabled: !opts.disabled
      })
      printStderrLine(c.ok(`已添加: ${entry.name} (${entry.id})`))
    })

  async function findByNameOrId(stores: ReturnType<typeof createStoresFromCli>, key: string) {
    const configs = await stores.mcpConfigStore.list()
    return configs.find(c0 => c0.id === key || c0.name === key)
  }

  mcp
    .command('enable <id|name>')
    .action(async (key: string) => {
      const stores = createStoresFromCli(program)
      const cfg = await findByNameOrId(stores, key)
      if (!cfg) return printStderrLine(c.err(`未找到: ${key}`))
      await stores.mcpConfigStore.update({ ...cfg, enabled: true })
      printStderrLine(c.ok(`已启用: ${cfg.name}`))
    })

  mcp
    .command('disable <id|name>')
    .action(async (key: string) => {
      const stores = createStoresFromCli(program)
      const cfg = await findByNameOrId(stores, key)
      if (!cfg) return printStderrLine(c.err(`未找到: ${key}`))
      await stores.mcpConfigStore.update({ ...cfg, enabled: false })
      printStderrLine(c.ok(`已禁用: ${cfg.name}`))
    })

  mcp
    .command('remove <id|name>')
    .action(async (key: string) => {
      const stores = createStoresFromCli(program)
      const cfg = await findByNameOrId(stores, key)
      if (!cfg) return printStderrLine(c.err(`未找到: ${key}`))
      await stores.mcpConfigStore.delete(cfg.id)
      printStderrLine(c.ok(`已删除: ${cfg.name}`))
    })

  mcp
    .command('status')
    .description('连接所有已启用服务器并显示实时状态')
    .action(async () => {
      await ensureManagerInitialized(program)
      const statuses = getMcpManager().getStatus()
      if (statuses.length === 0) {
        printStderrLine(c.dim('没有已启用的服务器。'))
        return
      }
      for (const s of statuses) {
        const mark =
          s.status === 'connected' ? c.ok(s.status) : s.status === 'error' ? c.err(s.status) : c.warn(s.status)
        printStderrLine(`  ${c.tool(s.name.padEnd(20))} ${mark}  ${c.dim(`${s.toolCount} tools`)}${s.error ? ' ' + c.dim(s.error) : ''}`)
      }
      await getMcpManager().disconnectAll()
    })

  mcp
    .command('tools')
    .description('列出当前已连接服务器暴露的工具')
    .action(async () => {
      await ensureManagerInitialized(program)
      const tools = getMcpManager().getTools()
      if (tools.length === 0) {
        printStderrLine(c.dim('没有可用工具（检查服务器是否已连接）。'))
        return
      }
      for (const t of tools) printStderrLine(`  ${c.tool(t.name)}`)
      await getMcpManager().disconnectAll()
    })
}
