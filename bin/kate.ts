#!/usr/bin/env -S npx tsx
import { main } from '../src/cli/index'

void main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`✖ ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
