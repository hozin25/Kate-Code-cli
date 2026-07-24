import { ChatOpenAI, type ClientOptions } from '@langchain/openai'
import { ChatAnthropic } from '@langchain/anthropic'
import type { BaseChatModel } from '@langchain/core/language_models/chat_models'

const TEMPERATURE = 0
// Anthropic 协议强制要求 max_tokens（单次输出上限）；OpenAI 协议可省略由模型决定。
const MAX_TOKENS = 8192

export interface ModelOption {
  id: string
  name: string
  provider: 'glm' | 'deepseek'
  maxContextTokens: number
}

// GLM Pro 订阅只在 Anthropic 协议端点下有效；原 /api/paas/v4 (OpenAI 协议) 对
// Pro 订阅 key 返回 429 余额不足。
const GLM_ANTHROPIC_URL = 'https://open.bigmodel.cn/api/anthropic'
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com'

const MODELS: readonly ModelOption[] = [
  { id: 'glm-5.2', name: 'GLM-5.2', provider: 'glm', maxContextTokens: 1_048_576 },
  { id: 'glm-5.1', name: 'GLM-5.1', provider: 'glm', maxContextTokens: 204_800 },
  { id: 'glm-4.5', name: 'GLM-4.5', provider: 'glm', maxContextTokens: 131_072 },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek-V4-Pro',
    provider: 'deepseek',
    maxContextTokens: 1_048_576
  },
  {
    id: 'deepseek-v4-flash',
    name: 'DeepSeek-V4-Flash',
    provider: 'deepseek',
    maxContextTokens: 1_048_576
  }
]

export const DEFAULT_MODEL_ID = 'glm-5.2'

export function listModels(): ModelOption[] {
  return MODELS.map(m => ({ ...m }))
}

export function createLlm(modelId?: string): BaseChatModel {
  const id = modelId && MODELS.some(m => m.id === modelId) ? modelId : DEFAULT_MODEL_ID
  const cfg = MODELS.find(m => m.id === id)

  if (!cfg) {
    throw new Error(`Unknown model: ${id}`)
  }

  if (cfg.provider === 'glm') {
    // ChatAnthropic 默认用 x-api-key + anthropic-version 头，正好匹配智谱的
    // /api/anthropic 端点（已 curl 验证 glm-5.2/4.6/4.5 均 200）。
    return new ChatAnthropic({
      model: cfg.id,
      temperature: TEMPERATURE,
      maxTokens: MAX_TOKENS,
      streaming: true,
      maxRetries: LLM_MAX_RETRIES,
      apiKey: process.env['GLM_API_KEY'] ?? '',
      anthropicApiUrl: process.env['GLM_BASE_URL'] ?? GLM_ANTHROPIC_URL,
      clientOptions: { timeout: LLM_TIMEOUT_MS }
    })
  }

  if (cfg.provider !== 'deepseek') {
    throw new Error(`Provider not configured: ${cfg.provider}`)
  }

  const configuration: ClientOptions = {
    apiKey: process.env['DEEPSEEK_API_KEY'] ?? '',
    baseURL: process.env['DEEPSEEK_BASE_URL'] ?? DEEPSEEK_BASE_URL
  }
  // `streaming: true` is required for token-level streaming under LangGraph's
  // `streamMode: 'messages'`. Without it, ChatOpenAI.invoke returns the full
  // AIMessage in one shot and LangGraph emits a single chunk — no token stream.
  // `maxRetries`: @langchain/openai forces the SDK's maxRetries to 0 and routes
  // everything through LangChain core's AsyncCaller (p-retry), which retries
  // 408/409/429/5xx and network errors with backoff and stops on
  // insufficient_quota. 3 keeps waits bounded. `timeout` bounds a hung
  // connection so the caller sees feedback instead of hanging.
  return new ChatOpenAI({
    model: cfg.id,
    temperature: TEMPERATURE,
    streaming: true,
    maxRetries: LLM_MAX_RETRIES,
    timeout: LLM_TIMEOUT_MS,
    configuration
  })
}

export const LLM_MAX_RETRIES = 3
export const LLM_TIMEOUT_MS = 60_000

// Returns the configured API key for a model id (resolves DEFAULT_MODEL_ID when
// modelId is omitted). Empty/placeholder values from .env.example are treated as
// configured (same as createLlm) — a 401 from the provider is the source of
// truth there. Returns undefined when no env var maps to the provider.
export function getApiKeyForModel(modelId?: string): string | undefined {
  const id = modelId && MODELS.some(m => m.id === modelId) ? modelId : DEFAULT_MODEL_ID
  const cfg = MODELS.find(m => m.id === id)
  if (!cfg) return undefined
  const envVar =
    cfg.provider === 'glm' ? 'GLM_API_KEY' : cfg.provider === 'deepseek' ? 'DEEPSEEK_API_KEY' : null
  if (!envVar) return undefined
  const val = process.env[envVar]
  return val && val.length > 0 ? val : undefined
}
