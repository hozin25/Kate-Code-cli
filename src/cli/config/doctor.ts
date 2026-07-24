import type { Command } from 'commander'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfigDir } from '../paths'
import { loadEnv } from '../env'
import { listModels, DEFAULT_MODEL_ID, getApiKeyForModel } from '../../core/agent/llm'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function attachDoctorCommands(program: Command): void {
  program
    .command('doctor')
    .description('诊断环境：.env / API key / 配置目录')
    .option('--env <path>', '要检查的 .env 路径')
    .action(async (opts: { env?: string }) => {
      const configDir = resolveConfigDir()
      const cwdEnv = join(process.cwd(), '.env')
      const cfgEnv = join(configDir, '.env')

      printStderrLine(c.bold('环境诊断'))
      printStderrLine(c.dim(`配置目录: ${configDir} ${existsSync(configDir) ? c.ok('(已存在)') : c.warn('(尚未创建，首次写入时自动生成)')}`))
      const envSrc = opts.env && existsSync(opts.env)
        ? opts.env
        : existsSync(cwdEnv)
          ? cwdEnv
          : existsSync(cfgEnv)
            ? cfgEnv
            : null
      printStderrLine(c.dim(`.env: ${envSrc ?? '未找到（请在 cwd 或配置目录创建 .env）'}`))

      // Load so the key check reflects what the agent would actually see.
      loadEnv({ envPath: opts.env, configDir })

      printStderrLine(`\n${c.bold('模型 / API key')}`)
      for (const m of listModels()) {
        const def = m.id === DEFAULT_MODEL_ID ? c.accent(' (默认)') : ''
        const keyOk = !!getApiKeyForModel(m.id)
        printStderrLine(`  ${c.tool(m.id.padEnd(18))}${def} ${keyOk ? c.ok('key 已配置') : c.warn('key 缺失')}`)
      }

      printStderrLine(`\n${c.bold('Node')}`)
      printStderrLine(c.dim(`版本: ${process.version}`))
      printStderrLine(c.dim(`平台: ${process.platform} ${process.arch}`))
    })

  const config = program.command('config').description('配置目录信息')
  config
    .command('path')
    .description('打印配置目录路径')
    .action(() => {
      printStderrLine(resolveConfigDir())
    })
}
