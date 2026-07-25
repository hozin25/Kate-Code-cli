import { isAbsolute, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import type { SessionContext } from '../context'
import { listModels, DEFAULT_MODEL_ID, getApiKeyForModel } from '../../core/agent/llm'
import { getMcpManager } from '../../core/mcp/manager'
import { c } from '../render/colors'
import { selectOption } from '../render/select'
import { printStderrLine, writeStderr } from '../util/out'
import { shutdownMcp } from '../util/cleanup'
import { setVerbose } from '../util/logger'
import { readFile } from 'node:fs/promises'
import { resolveFileCommand, applyArguments } from '../../core/agent/skills/scanner'
import { parseFrontmatter } from '../../core/agent/skills/frontmatter'

export interface SlashResult {
  // 'exit' = leave the REPL entirely; 'handled' = command done, show prompt;
  // 'retry' = re-run the last failed turn (returned by /retry only);
  // 'inject' = send res.text as a fresh user turn (file-backed /name trigger).
  kind: 'exit' | 'handled' | 'retry' | 'inject'
  text?: string
}

export interface SlashContext {
  ctx: SessionContext
  lastFailedTurn: { text: string; attachments?: import('../../core/shared/types').FileAttachment[] } | null
}

export type SlashHandler = (
  args: string[],
  sctx: SlashContext,
  read?: () => Promise<string>
) => Promise<SlashResult>

interface SlashCommand {
  name: string
  aliases?: string[]
  description: string
  run: SlashHandler
}

const COMMANDS: SlashCommand[] = [
  {
    name: '/help',
    description: '显示所有命令',
    run: async () => {
      for (const cmd of COMMANDS) {
        const names = [cmd.name, ...(cmd.aliases ?? [])].join(', ')
        printStderrLine(`  ${c.tool(names.padEnd(14))} ${c.dim(cmd.description)}`)
      }
      return { kind: 'handled' }
    }
  },
  {
    name: '/exit',
    aliases: ['/quit'],
    description: '退出（断开 MCP）',
    run: async () => {
      await shutdownMcp()
      return { kind: 'exit' }
    }
  },
  {
    name: '/clear',
    description: '清空当前对话历史（不删磁盘）',
    run: async (_a, sctx) => {
      sctx.ctx.history = []
      sctx.ctx.todos = []
      sctx.ctx.conversationId = undefined
      printStderrLine(c.dim('已清空当前对话历史。'))
      return { kind: 'handled' }
    }
  },
  {
    name: '/model',
    description: '查看或切换模型，如 /model glm-4.5（无参数弹出选择菜单）',
    run: async (args, sctx, read) => {
      if (args.length === 0) {
        const models = listModels()
        const current = sctx.ctx.modelId
        if (!read) {
          for (const m of models) {
            const mark = m.id === current ? c.ok('← 当前') : ''
            const key = getApiKeyForModel(m.id) ? '' : c.warn(' (key 缺失)')
            printStderrLine(`  ${c.tool(m.id.padEnd(18))} ${m.name}${key} ${mark}`)
          }
          return { kind: 'handled' }
        }
        const idx = await selectOption(
          '选择模型',
          models.map(m => ({
            label: m.id,
            hint: `${m.name}${getApiKeyForModel(m.id) ? '' : ' (key 缺失)'}`
          })),
          read,
          current
        )
        if (idx === null) {
          printStderrLine(c.dim('已取消。'))
          return { kind: 'handled' }
        }
        const id = models[idx]!.id
        if (id === current) {
          printStderrLine(c.dim(`当前已是 ${id}`))
          return { kind: 'handled' }
        }
        sctx.ctx.modelId = id
        await sctx.ctx.conversationStore.setLastModel(id)
        printStderrLine(c.dim(`已切换到 ${id}`))
        return { kind: 'handled' }
      }
      const id = args[0]!
      if (!listModels().some(m => m.id === id)) {
        printStderrLine(c.err(`未知模型: ${id}`))
        return { kind: 'handled' }
      }
      if (id === sctx.ctx.modelId) {
        printStderrLine(c.dim(`当前已是 ${id}`))
        return { kind: 'handled' }
      }
      sctx.ctx.modelId = id
      await sctx.ctx.conversationStore.setLastModel(id)
      printStderrLine(c.dim(`已切换到 ${id}`))
      return { kind: 'handled' }
    }
  },
  {
    name: '/mode',
    description: '切换 plan/act 模式（无参数时弹出选择菜单）',
    run: async (args, sctx, read) => {
      const currentLabel = `${sctx.ctx.mode} 模式`
      let mode: 'plan' | 'act' | undefined
      if (args.length > 0) {
        if (args[0] === 'bypass') {
          printStderrLine(
            c.err('bypass 模式只能通过 kate --bypass-permissions 启动时开启，运行中不可切换。')
          )
          return { kind: 'handled' }
        }
        mode = args[0] as 'plan' | 'act'
        if (mode !== 'plan' && mode !== 'act') {
          printStderrLine(c.err('用法: /mode plan|act（或直接 /mode 选择）'))
          return { kind: 'handled' }
        }
      } else {
        if (!read) {
          printStderrLine(c.err('当前环境不支持交互选择，请用 /mode plan|act'))
          return { kind: 'handled' }
        }
        const idx = await selectOption(
          '选择模式',
          [
            { label: 'plan', hint: '只读探索，产出可审阅的计划后停止' },
            { label: 'act', hint: '正常执行，可读写与运行命令' }
          ],
          read,
          currentLabel
        )
        if (idx === null) {
          printStderrLine(c.dim('已取消。'))
          return { kind: 'handled' }
        }
        mode = idx === 0 ? 'plan' : 'act'
      }
      if (mode === sctx.ctx.mode) {
        printStderrLine(c.dim(`当前已是 ${mode} 模式`))
        return { kind: 'handled' }
      }
      sctx.ctx.mode = mode
      await sctx.ctx.conversationStore.setLastMode(mode)
      printStderrLine(c.dim(`已切换到 ${mode} 模式`))
      return { kind: 'handled' }
    }
  },
  {
    name: '/retry',
    description: '重跑上一轮（失败或中断后）',
    run: async (_a, sctx) => {
      if (!sctx.lastFailedTurn) {
        printStderrLine(c.dim('没有可重试的上一轮。'))
        return { kind: 'handled' }
      }
      return { kind: 'retry' }
    }
  },
  {
    name: '/mcp',
    description: '查看 MCP 服务器状态',
    run: async (_a, _sctx) => {
      const statuses = getMcpManager().getStatus()
      if (statuses.length === 0) {
        printStderrLine(c.dim('未配置 MCP 服务器（用 kate mcp add 添加）'))
        return { kind: 'handled' }
      }
      for (const s of statuses) {
        const mark =
          s.status === 'connected' ? c.ok(s.status) : s.status === 'error' ? c.err(s.status) : c.warn(s.status)
        printStderrLine(`  ${c.tool(s.name.padEnd(20))} ${mark}  ${c.dim(`${s.toolCount} tools`)}${s.error ? ' ' + c.dim(s.error) : ''}`)
      }
      return { kind: 'handled' }
    }
  },
  {
    name: '/roles',
    description: '查看子代理角色',
    run: async (_a, sctx) => {
      const roles = await sctx.ctx.roleStore.list()
      for (const r of roles) {
        const tag = r.builtin ? c.dim('[内置]') : c.accent('[自定义]')
        printStderrLine(`  ${tag} ${c.tool(r.id.padEnd(14))} ${r.name} ${c.dim(`(${r.allowedTools.length} tools)`)}`)
      }
      return { kind: 'handled' }
    }
  },
  {
    name: '/skills',
    description: '查看已注册技能',
    run: async (_a, sctx) => {
      const skills = await sctx.ctx.skillStore.list()
      if (skills.length === 0) {
        printStderrLine(c.dim('未配置技能（用 kate skills add 添加）'))
        return { kind: 'handled' }
      }
      for (const s of skills) {
        const mark = s.enabled ? c.ok('on') : c.dim('off')
        printStderrLine(`  ${mark} ${c.tool(s.name.padEnd(20))} ${c.dim(s.description)}`)
      }
      return { kind: 'handled' }
    }
  },
  {
    name: '/attach',
    description: '追加附件路径，如 /attach ./README.md',
    run: async (args, sctx) => {
      if (args.length === 0) {
        if (sctx.ctx.attachments.length === 0) {
          printStderrLine(c.dim('当前无附件。'))
        } else {
          for (const a of sctx.ctx.attachments) printStderrLine(`  ${a.name} ${c.dim(a.path)}`)
        }
        return { kind: 'handled' }
      }
      const p = args[0]!
      const abs = isAbsolute(p) ? p : resolve(process.cwd(), p)
      if (!existsSync(abs)) {
        printStderrLine(c.err(`文件不存在: ${abs}`))
        return { kind: 'handled' }
      }
      const name = p.split(/[\\/]/).pop() ?? p
      sctx.ctx.attachments = [...sctx.ctx.attachments, { name, path: abs }]
      printStderrLine(c.dim(`已附加 ${name}（下次发送生效；发送后清空）`))
      return { kind: 'handled' }
    }
  },
  {
    name: '/cd',
    description: '切换工作区，如 /cd ../other-project',
    run: async (args, sctx) => {
      if (args.length === 0) {
        printStderrLine(c.dim(`当前工作区: ${sctx.ctx.workspace}`))
        return { kind: 'handled' }
      }
      const abs = isAbsolute(args[0]!) ? args[0]! : resolve(process.cwd(), args[0]!)
      if (!existsSync(abs)) {
        printStderrLine(c.err(`目录不存在: ${abs}`))
        return { kind: 'handled' }
      }
      sctx.ctx.workspace = abs
      sctx.ctx.history = []
      sctx.ctx.todos = []
      sctx.ctx.conversationId = undefined
      await sctx.ctx.conversationStore.setLastWorkspace(abs)
      printStderrLine(c.dim(`已切换工作区到 ${abs}（历史已清空）`))
      return { kind: 'handled' }
    }
  },
  {
    name: '/verbose',
    description: '切换元信息显示 /verbose on|off',
    run: async (args, sctx) => {
      if (args.length > 0) {
        sctx.ctx.verbose = args[0] === 'on'
      } else {
        sctx.ctx.verbose = !sctx.ctx.verbose
      }
      setVerbose(sctx.ctx.verbose)
      printStderrLine(c.dim(`verbose: ${sctx.ctx.verbose ? 'on' : 'off'}`))
      return { kind: 'handled' }
    }
  },
  {
    name: '/status',
    description: '显示当前会话状态',
    run: async (_a, sctx) => {
      const mcpCount = getMcpManager().getStatus().filter(s => s.status === 'connected').length
      writeStderr(
        c.dim(
          `workspace: ${sctx.ctx.workspace}\nmodel: ${sctx.ctx.modelId}  mode: ${sctx.ctx.mode}  mcp: ${mcpCount}\nhistory: ${sctx.ctx.history.length} 条  todos: ${sctx.ctx.todos.length} 条\n`
        )
      )
      return { kind: 'handled' }
    }
  }
]

export async function dispatchSlash(
  input: string,
  sctx: SlashContext,
  read?: () => Promise<string>
): Promise<SlashResult | null> {
  const parts = input.trim().split(/\s+/)
  const raw = parts[0]!.toLowerCase()
  const args = parts.slice(1)
  const cmd = COMMANDS.find(c => c.name === raw || c.aliases?.includes(raw))
  if (cmd) return cmd.run(args, sctx, read)
  // Fallback: file-backed skill or command from .kate/skills|commands/<key>.md.
  // Reads the .md body, strips frontmatter, substitutes $ARGUMENTS/$1/$2..., and
  // hands the result to the REPL as an injected user turn.
  const key = raw.replace(/^\//, '')
  if (!key) return null
  const entry = await resolveFileCommand(key, [sctx.ctx.projectDir, sctx.ctx.configDir])
  if (!entry) return null
  const fileRaw = await readFile(entry.filePath, 'utf8')
  const { parsed } = parseFrontmatter(fileRaw)
  const body = parsed ? parsed.body : fileRaw
  return { kind: 'inject', text: applyArguments(body, args) }
}

export const slashCommandList = COMMANDS
