import { getMcpManager } from '../../core/mcp/manager'

let registered = false

// MCP servers are spawned as stdio child processes. If we exit without
// disconnecting, they can be orphaned. Register once; every exit path
// (process.exit, SIGTERM, normal EOF) routes through disconnectAll.
export function registerCleanup(): void {
  if (registered) return
  registered = true

  // 'exit' is synchronous — disconnectAll is async, so do best-effort there.
  process.on('exit', () => {
    void getMcpManager().disconnectAll()
  })

  const graceful = (signal: NodeJS.Signals): void => {
    void getMcpManager()
      .disconnectAll()
      .finally(() => {
        process.exit(0)
      })
  }
  process.on('SIGTERM', graceful)
  // uncaughtException/unhandledRejection: don't strand MCP children.
  process.on('uncaughtException', err => {
    process.stderr.write(`\n✖ 未捕获的异常: ${err instanceof Error ? err.message : String(err)}\n`)
    void getMcpManager()
      .disconnectAll()
      .finally(() => process.exit(1))
  })
}

export async function shutdownMcp(): Promise<void> {
  await getMcpManager().disconnectAll()
}
