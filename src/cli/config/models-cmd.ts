import type { Command } from 'commander'
import { listModels, DEFAULT_MODEL_ID, getApiKeyForModel } from '../../core/agent/llm'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function attachModelsCommands(program: Command): void {
  program
    .command('models')
    .description('列出可用模型')
    .argument('[action]', '只支持 list')
    .action(async (action: string | undefined) => {
      if (action && action !== 'list') {
        printStderrLine(c.err(`未知操作: ${action}（仅支持 list）`))
        return
      }
      for (const m of listModels()) {
        const def = m.id === DEFAULT_MODEL_ID ? c.accent(' (默认)') : ''
        const key = getApiKeyForModel(m.id) ? '' : c.warn(' [key 缺失]')
        printStderrLine(`  ${c.tool(m.id.padEnd(18))} ${m.name}${key}${def}  ${c.dim(`${m.maxContextTokens} tokens`)}`)
      }
    })
}
