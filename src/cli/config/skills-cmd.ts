import type { Command } from 'commander'
import { resolve } from 'node:path'
import { isAbsolute } from 'node:path'
import { existsSync } from 'node:fs'
import { resolveConfigDir } from '../paths'
import { createStores } from './stores'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function attachSkillsCommands(program: Command): void {
  const skills = program.command('skills').description('管理技能（Markdown 文件引用）')

  skills
    .command('list')
    .action(async () => {
      const list = await createStores(resolveConfigDir()).skillStore.list()
      if (list.length === 0) {
        printStderrLine(c.dim('未配置技能。'))
        return
      }
      for (const s of list) {
        const mark = s.enabled ? c.ok('on') : c.dim('off')
        printStderrLine(`  ${mark} ${c.tool(s.name.padEnd(20))} ${c.dim(s.description)}`)
      }
    })

  skills
    .command('add <name> <path>')
    .description('注册一个技能（指向 .md 文件）')
    .option('--desc <text>', '描述')
    .option('--disabled', '默认禁用')
    .action(async (name: string, filePath: string, opts: { desc?: string; disabled?: boolean }) => {
      const abs = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath)
      if (!existsSync(abs)) return printStderrLine(c.err(`文件不存在: ${abs}`))
      const entry = await createStores(resolveConfigDir()).skillStore.add({
        name,
        description: opts.desc ?? '',
        filePath: abs,
        enabled: !opts.disabled
      })
      printStderrLine(c.ok(`已添加技能: ${entry.name} -> ${abs}`))
    })

  async function findByNameOrId(key: string) {
    const list = await createStores(resolveConfigDir()).skillStore.list()
    return list.find(s => s.id === key || s.name === key)
  }

  skills
    .command('enable <id|name>')
    .action(async (key: string) => {
      const s = await findByNameOrId(key)
      if (!s) return printStderrLine(c.err(`未找到: ${key}`))
      await createStores(resolveConfigDir()).skillStore.update({ ...s, enabled: true })
      printStderrLine(c.ok(`已启用: ${s.name}`))
    })

  skills
    .command('disable <id|name>')
    .action(async (key: string) => {
      const s = await findByNameOrId(key)
      if (!s) return printStderrLine(c.err(`未找到: ${key}`))
      await createStores(resolveConfigDir()).skillStore.update({ ...s, enabled: false })
      printStderrLine(c.ok(`已禁用: ${s.name}`))
    })

  skills
    .command('remove <id|name>')
    .action(async (key: string) => {
      const s = await findByNameOrId(key)
      if (!s) return printStderrLine(c.err(`未找到: ${key}`))
      await createStores(resolveConfigDir()).skillStore.remove(s.id)
      printStderrLine(c.ok(`已删除: ${s.name}`))
    })
}
