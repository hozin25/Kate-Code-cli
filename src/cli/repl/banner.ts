import type { SessionContext } from '../context'
import { getApiKeyForModel } from '../../core/agent/llm'
import { c } from '../render/colors'
import { printStderrLine } from '../util/out'

// Only surfaces a warning when the selected model has no API key. Everything
// else (model/mode) lives in the bordered input prompt below, Claude-Code style.
export function printBanner(ctx: SessionContext): void {
  const keyOk = !!getApiKeyForModel(ctx.modelId)
  if (!keyOk) {
    printStderrLine(c.warn(`⚠ 未配置 ${ctx.modelId} 的 API key，请在 .env 设置后重启。运行 /doctor 查看详情。`))
  }
  if (ctx.mode === 'bypass') printBypassBanner()
}

// Bypass mode strips the per-action confirmation gate, so flag it loudly on
// startup — the only entry point to this mode. Multi-line + red so it can't be
// mistaken for ordinary output.
function printBypassBanner(): void {
  printStderrLine('')
  printStderrLine(c.err('──────────────────────── ⚠ BYPASS 模式 ────────────────────────'))
  printStderrLine(c.err('所有工具操作（删除文件、运行 shell 等）将不再弹出确认框，直接执行。'))
  printStderrLine(c.err('请确保你信任当前任务与工作区环境。此模式不持久化，重启即失效。'))
  printStderrLine(c.err('──────────────────────────────────────────────────────────────'))
  printStderrLine('')
}
