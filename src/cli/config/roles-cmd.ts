import type { Command } from 'commander'
import { resolveConfigDir } from '../paths'
import { createStores } from './stores'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function attachRolesCommands(program: Command): void {
  const roles = program.command('roles').description('管理子代理角色')

  roles
    .command('list')
    .action(async () => {
      const list = await createStores(resolveConfigDir()).roleStore.list()
      for (const r of list) {
        const tag = r.builtin ? c.dim('[内置]') : c.accent('[自定义]')
        printStderrLine(`  ${tag} ${c.tool(r.id.padEnd(14))} ${r.name}`)
        printStderrLine(c.dim(`      ${r.description}`))
      }
    })

  roles
    .command('show <id>')
    .action(async (id: string) => {
      const list = await createStores(resolveConfigDir()).roleStore.list()
      const r = list.find(x => x.id === id)
      if (!r) return printStderrLine(c.err(`未找到角色: ${id}`))
      printStderrLine(`${c.tool(r.name)} (${r.id}) ${r.builtin ? c.dim('[内置]') : ''}`)
      printStderrLine(c.dim(`描述: ${r.description}`))
      printStderrLine(c.dim(`工具: ${r.allowedTools.join(', ') || '(无)'}`))
      if (r.modelId) printStderrLine(c.dim(`模型: ${r.modelId}`))
      printStderrLine(`\n${r.systemPrompt}`)
    })

  roles
    .command('remove <id>')
    .action(async (id: string) => {
      const res = await createStores(resolveConfigDir()).roleStore.remove(id)
      if (!res.ok) return printStderrLine(c.err(`无法删除（内置角色或不存在）: ${id}`))
      printStderrLine(c.ok(`已删除角色: ${id}`))
    })

  roles
    .command('reset')
    .description('重置内置角色为默认值')
    .action(async () => {
      await createStores(resolveConfigDir()).roleStore.resetBuiltin()
      printStderrLine(c.ok('已重置内置角色。'))
    })
}
