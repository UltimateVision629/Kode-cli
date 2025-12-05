import { Box, Text } from 'ink'
import * as React from 'react'
import { z } from 'zod'
import { writeFileSync } from 'fs'
import { dirname } from 'path'
import { mkdirSync } from 'fs'
import type { Tool } from '@tool'
import { getCwd } from '@utils/state'
import { getContext } from '@context'
import { PROMPT } from './prompt'

const inputSchema = z.strictObject({
  file_path: z
    .string()
    .describe('The absolute path to save context to (must be absolute, not relative)'),
})

export const ContextExportTool = {
  name: 'ContextExport',
  async description() {
    return 'Export current conversation context to a file.'
  },
  async prompt() {
    return PROMPT
  },
  inputSchema,
  userFacingName: () => 'ContextExport',
  isReadOnly: () => false,
  isConcurrencySafe: () => true,
  needsPermissions: () => true,
  async isEnabled() {
    return true
  },
  renderResultForAssistant(output: { success: boolean; savedPath?: string; error?: string }) {
    if (output.success) {
      return `Context exported to ${output.savedPath}`
    } else {
      return `Failed to export context: ${output.error}`
    }
  },
  renderToolUseMessage(input: z.infer<typeof inputSchema>, { verbose }: { verbose: boolean }) {
    return `Exporting context to: ${input.file_path}`
  },
  renderToolResultMessage(output: { success: boolean; savedPath?: string; error?: string }) {
    if (output.success) {
      return (
        <Box flexDirection="column">
          <Text color="green">✓ Context exported successfully</Text>
          <Text>Saved to: {output.savedPath}</Text>
        </Box>
      )
    } else {
      return (
        <Box flexDirection="column">
          <Text color="red">✗ Failed to export context</Text>
          <Text>{output.error}</Text>
        </Box>
      )
    }
  },
  async *call(input: z.infer<typeof inputSchema>, context: any) {
    try {
      const { file_path } = input
      const cwd = getCwd()
      
      // Ensure directory exists
      const dir = dirname(file_path)
      if (!dir) {
        throw new Error('Invalid file path')
      }
      
      mkdirSync(dir, { recursive: true })
      
      // Get current context
      const contextData = await getContext()
      
      // Format context as markdown
      const content = `# Conversation Context Export
Generated: ${new Date().toISOString()}

## Directory Structure
${contextData.directoryStructure || 'No directory structure'}

## Git Status
${contextData.gitStatus || 'No git status'}

## Code Style
${contextData.codeStyle || 'No code style info'}

## Session Memory
${contextData.sessionMemory || 'No session memory'}

## Top Experiences
${contextData.topExperiences || 'No experiences'}

## README
${contextData.readme || 'No README'}

## Project Docs
${contextData.projectDocs || 'No project docs'}`

      // Write to file
      writeFileSync(file_path, content, 'utf8')
      
      yield {
        type: 'result' as const,
        data: {
          success: true,
          savedPath: file_path,
          message: 'Context exported successfully'
        },
        resultForAssistant: `Context exported to ${file_path}`
      }
    } catch (error) {
      yield {
        type: 'result' as const,
        data: {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        },
        resultForAssistant: `Failed to export context: ${error}`
      }
    }
  },
} satisfies Tool<typeof inputSchema, { success: boolean; savedPath?: string; error?: string }>