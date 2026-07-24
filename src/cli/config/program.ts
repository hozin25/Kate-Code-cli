import type { Command } from 'commander'
import { attachMcpCommands } from './mcp-cmd'
import { attachRolesCommands } from './roles-cmd'
import { attachSkillsCommands } from './skills-cmd'
import { attachModelsCommands } from './models-cmd'
import { attachConvCommands } from './conv-cmd'
import { attachDoctorCommands } from './doctor'

// Attach every `kate <subcommand>` group to the root program. Called once from
// main(); the default action (no subcommand) enters the REPL.
export function attachSubcommands(program: Command): void {
  attachModelsCommands(program)
  attachMcpCommands(program)
  attachRolesCommands(program)
  attachSkillsCommands(program)
  attachConvCommands(program)
  attachDoctorCommands(program)
}
