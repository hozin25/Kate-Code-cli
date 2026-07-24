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
}
