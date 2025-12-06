import { Box, Text } from 'ink'
import * as React from 'react'
import { z } from 'zod'
import { writeFileSync } from 'fs'
import { dirname } from 'path'
import { mkdirSync } from 'fs'
import type { Tool } from '@tool'
import { getCwd } from '@utils/state'
import { getContext } from '@context'
import { getMessagesGetter } from '@messages'
import { normalizeMessages } from '@utils/messages'
import { PROMPT } from './prompt'

const inputSchema = z.strictObject({
  file_path: z
    .string()
    .describe('The absolute path to save context to (must be absolute, not relative)'),
  include_conversation: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether to include the full conversation history in the export'),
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
      const { file_path, include_conversation = false } = input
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
      let content = `# Conversation Context Export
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

      // Add conversation history if requested
      if (include_conversation) {
        try {
          const getMessages = getMessagesGetter()
          const rawMessages = getMessages()
          
          console.log('DEBUG: Raw messages retrieved:', {
            hasMessages: !!rawMessages,
            isArray: Array.isArray(rawMessages),
            length: rawMessages?.length || 0,
            firstMessage: rawMessages?.[0],
            allMessages: rawMessages
          })
          
          if (rawMessages && Array.isArray(rawMessages) && rawMessages.length > 0) {
            // Normalize messages to get proper structure
            const normalizedMessages = normalizeMessages(rawMessages)
            
            console.log('DEBUG: Normalized messages:', {
              normalizedLength: normalizedMessages.length,
              firstNormalized: normalizedMessages[0],
              types: normalizedMessages.map(m => m.type),
              firstMessageStructure: JSON.stringify(normalizedMessages[0], null, 2)
            })
            
            const conversationContent = formatConversationHistory(normalizedMessages)
            content += `\n\n## Conversation History\n\n${conversationContent}`
          } else {
            content += `\n\n## Conversation History\n\nNo conversation history available. Raw messages structure: ${JSON.stringify(rawMessages, null, 2)}`
          }
        } catch (error) {
          console.error('Failed to get conversation history:', error)
          content += `\n\n## Conversation History\n\nFailed to retrieve conversation history: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      }

      // Write to file
      writeFileSync(file_path, content, 'utf8')
      
      yield {
        type: 'result' as const,
        data: {
          success: true,
          savedPath: file_path,
          message: 'Context exported successfully' + (include_conversation ? ' (with conversation history)' : '')
        },
        resultForAssistant: `Context exported to ${file_path}` + (include_conversation ? ' (with conversation history)' : '')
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

// Helper function to format conversation history
function formatConversationHistory(messages: any[]): string {
  if (!messages || messages.length === 0) {
    return 'No conversation history available.'
  }

  const formattedMessages: string[] = []
  
  for (const message of messages) {
    if (!message || !message.type) continue
    
    console.log('DEBUG: Processing message:', {
      type: message.type,
      message: message,
      hasContent: !!message.content,
      hasMessage: !!message.message,
      messageContent: message.message?.content,
      messageContentType: typeof message.message?.content
    })
    
    let content = '(No content)'
    
    // Try to extract content from different message structures
    if (message.content) {
      // Direct content field
      content = message.content
    } else if (message.message?.content) {
      // Handle normalized message structure
      if (Array.isArray(message.message.content)) {
        // Extract text from content blocks
        const textBlocks = message.message.content.filter((block: any) => block.type === 'text')
        if (textBlocks.length > 0) {
          content = textBlocks.map((block: any) => block.text).join('\n')
        } else {
          // Try to extract from other block types
          const allText = message.message.content.map((block: any) => {
            if (block.type === 'text') return block.text
            if (block.type === 'tool_use') return `Tool use: ${block.name}`
            if (block.type === 'tool_result') return `Tool result: ${JSON.stringify(block.content || block.result, null, 2)}`
            return JSON.stringify(block, null, 2)
          }).join('\n')
          content = allText || JSON.stringify(message.message.content, null, 2)
        }
      } else if (typeof message.message.content === 'string') {
        content = message.message.content
      } else if (message.message.content && typeof message.message.content === 'object') {
        // Handle object content
        content = JSON.stringify(message.message.content, null, 2)
      }
    }
    
    switch (message.type) {
      case 'user':
        formattedMessages.push(`### 👤 User\n\n${content}`)
        break
      case 'assistant':
        formattedMessages.push(`### 🤖 Assistant\n\n${content}`)
        break
      case 'tool_use':
        formattedMessages.push(`### 🛠️ Tool Use: ${message.name || 'Unknown Tool'}\n\n${JSON.stringify(message.input || {}, null, 2)}`)
        break
      case 'tool_result':
        formattedMessages.push(`### 📋 Tool Result\n\n${formatToolResult(message.content || message.result)}`)
        break
      case 'system':
        formattedMessages.push(`### ⚙️ System\n\n${content}`)
        break
      default:
        formattedMessages.push(`### ❓ Unknown (${message.type})\n\n${JSON.stringify(message, null, 2)}`)
    }
    
    // Add timestamp if available
    if (message.timestamp) {
      const lastMessage = formattedMessages[formattedMessages.length - 1]
      formattedMessages[formattedMessages.length - 1] = lastMessage + `\n\n*Timestamp: ${new Date(message.timestamp).toISOString()}*`
    }
    
    formattedMessages.push('---') // Separator between messages
  }
  
  return formattedMessages.join('\n\n')
}

// Helper function to format tool results
function formatToolResult(result: any): string {
  if (typeof result === 'string') {
    return result
  } else if (result && typeof result === 'object') {
    try {
      // Try to format as JSON
      return JSON.stringify(result, null, 2)
    } catch {
      return String(result)
    }
  }
  return String(result)
}