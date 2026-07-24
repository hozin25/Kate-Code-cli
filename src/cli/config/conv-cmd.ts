import type { Command } from 'commander'
import { resolve } from 'node:path'
import { resolveConfigDir } from '../paths'
import { createStores } from './stores'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function attachConvCommands(program: Command): void {
  const conv = program.command('conv').description('管理对话历史')

  conv
    .command('list')
    .option('-w, --workspace <path>', '按工作区过滤（默认 cwd）')
    .action(async (opts: { workspace?: string }) => {
      const ws = resolve(opts.workspace ?? process.cwd())
      const metas = await createStores(resolveConfigDir()).conversationStore.listMetas(ws)
      if (metas.length === 0) {
        printStderrLine(c.dim('该工作区没有对话。'))
        return
      }
      for (const m of metas) {
        printStderrLine(`  ${c.tool(m.id.slice(0, 8).padEnd(10))} ${m.title} ${c.dim(new Date(m.updatedAt).toLocaleString())}`)
      }
    })

  conv
    .command('show <id>')
    .action(async (id: string) => {
      const conv0 = await createStores(resolveConfigDir()).conversationStore.loadConversation(id)
      if (!conv0) return printStderrLine(c.err(`未找到对话: ${id}`))
      for (const msg of conv0.messages) {
        const role = msg.role === 'user' ? c.accent('你') : msg.role === 'tool' ? c.tool(`[${msg.toolName}]`) : '助手'
        printStderrLine(`${role}: ${msg.content}`)
      }
    })

  conv
    .command('rm <id>')
    .action(async (id: string) => {
      const res = await createStores(resolveConfigDir()).conversationStore.deleteConversation(id)
      if (!res.ok) return printStderrLine(c.err(`未找到对话: ${id}`))
      printStderrLine(c.ok(`已删除对话: ${id}`))
    })
}
