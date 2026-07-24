import type { SessionContext } from '../context'
import { getMcpManager } from '../../core/mcp/manager'
import { getApiKeyForModel } from '../../core/agent/llm'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

export function printBanner(ctx: SessionContext): void {
  const keyOk = !!getApiKeyForModel(ctx.modelId)
  const mcpCount = getMcpManager()
    .getStatus()
    .filter(s => s.status === 'connected').length

  printStderrLine(c.bold(`Kate-Code (${ctx.modelId} · ${ctx.mode} 模式)`))
  printStderrLine(
    c.dim(
      `workspace: ${ctx.workspace}    model: ${ctx.modelId}    mode: ${ctx.mode}    mcp: ${mcpCount} 已连接    key: ${keyOk ? c.ok('ok') : c.err('缺失')}`
    )
  )
  printStderrLine(
    c.dim('输入消息开始；/help 查看命令；Ctrl+C 中断当前任务（再按一次退出）。')
  )
  if (!keyOk) {
    printStderrLine(c.warn(`⚠ 未配置 ${ctx.modelId} 的 API key，请在 .env 设置后重启。运行 /doctor 查看详情。`))
  }
}
