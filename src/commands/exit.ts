import { Command } from '@commands'
import { COMPACT_MODE } from '@constants/config'
import { mkdirSync, writeFileSync, openSync, fsyncSync, closeSync } from 'fs'
import { join } from 'path'
import { MEMORY_DIR } from '@utils/env'
import { resolveAgentId } from '@utils/agentStorage'

async function rewriteMemory(context: any): Promise<void> {
  try {
    // Get current conversation messages
    const { getMessagesGetter } = await import('@messages')
    const messages = getMessagesGetter()()
    
    // Create memory content from conversation
    const memoryContent = messages
      .map(msg => {
        if (msg.type === 'user') {
          return `User: ${typeof msg.message.content === 'string' ? msg.message.content : JSON.stringify(msg.message.content)}`
        } else if (msg.type === 'assistant') {
          return `Assistant: ${typeof msg.message.content === 'string' ? msg.message.content : JSON.stringify(msg.message.content)}`
        }
        return ''
      })
      .filter(Boolean)
      .join('\n\n')
    
    // Get agent ID
    const agentId = resolveAgentId(context?.agentId)
    const agentMemoryDir = join(MEMORY_DIR, 'agents', agentId)
    const memoryFilePath = join(agentMemoryDir, 'session_memory.txt')
    
    // Create directory if it doesn't exist
    mkdirSync(agentMemoryDir, { recursive: true })
    
    // Write memory file with fsync to ensure data is flushed to disk
    writeFileSync(memoryFilePath, memoryContent, 'utf-8')
    
    // Force flush to disk to ensure data is written before exit
    const fd = openSync(memoryFilePath, 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    
    console.log('Memory rewritten and flushed to disk successfully')
  } catch (error) {
    console.error('Failed to rewrite memory:', error)
  }
}

const exit = {
  type: 'local',
  name: 'exit',
  description: 'Exit the session. If COMPACT_MODE is "memory", rewrites memory first.',
  isEnabled: true,
  isHidden: false,
  async call(_, context) {
    // Check if COMPACT_MODE is 'memory'
    if (COMPACT_MODE === 'memory') {
      console.log('Rewriting memory before exit...')
      await rewriteMemory(context)
    }
    
    // Exit the process
    process.exit(0)
  },
  userFacingName() {
    return 'exit'
  },
} satisfies Command

export default exit