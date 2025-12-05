import { Command } from '@commands'
import { COMPACT_MODE } from '@constants/config'
import { getMessagesGetter } from '@messages'
import { generateCompressedMemory } from '@utils/autoCompactCore'

async function rewriteMemory(context: any): Promise<void> {
  try {
    // Get current conversation messages
    const messages = getMessagesGetter()()
    
    if (messages.length === 0) {
      console.log('没有会话内容需要保存')
      return
    }
    
    console.log('正在使用AI生成压缩记忆...')
    console.log('（这可能需要一些时间，正在使用AI模型分析会话内容）')
    
    // 使用公共函数生成压缩记忆
    const result = await generateCompressedMemory(
      messages,
      context,
      {
        mode: 'exit',
        targetRatio: 0.1, // 压缩到10%长度
        includeExperiences: true
      }
    )
    
    console.log(`✅ 压缩记忆已保存到: ${result.memoryFilePath}`)
    console.log(`📊 压缩比例: 10% (目标长度: ${Math.floor(result.summary.length / 10)} 字符)`)
    
  } catch (error) {
    console.error('生成压缩记忆失败:', error)
    // 如果AI压缩失败，回退到原始方法
    await fallbackRewriteMemory(context)
  }
}

/**
 * 回退方法：如果AI压缩失败，使用原始方法保存记忆
 */
async function fallbackRewriteMemory(context: any): Promise<void> {
  try {
    const { mkdirSync, writeFileSync, openSync, fsyncSync, closeSync } = await import('fs')
    const { join } = await import('path')
    const { homedir } = await import('os')
    const { resolveAgentId } = await import('@utils/agentStorage')
    const { extractAndSaveExperiences } = await import('@utils/experience')
    
    // Get current conversation messages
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
    
    // 统一保存到 ~/.kode/memory/session_memory.md
    const memoryDir = join(homedir(), '.kode', 'memory')
    const memoryFilePath = join(memoryDir, 'session_memory.md')
    
    // Create directory if it doesn't exist
    mkdirSync(memoryDir, { recursive: true })
    
    // Write memory file with fsync to ensure data is flushed to disk
    writeFileSync(memoryFilePath, memoryContent, 'utf-8')
    
    // Force flush to disk to ensure data is written before exit
    const fd = openSync(memoryFilePath, 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    
    // Extract and save experiences from the session
    await extractAndSaveExperiences(memoryContent, agentId, 'session_exit')
    
    console.log('✅ 记忆保存和经验提取完成（回退模式）')
    console.log(`✅ 记忆已保存到: ${memoryFilePath}`)
  } catch (error) {
    console.error('回退记忆保存失败:', error)
  }
}

const exit = {
  type: 'local',
  name: 'exit',
  description: 'Exit the session. If COMPACT_MODE is "memory", rewrites memory and extracts experiences first.',
  isEnabled: true,
  isHidden: false,
  async call(_, context) {
    // Check if COMPACT_MODE is 'memory'
    if (COMPACT_MODE === 'memory') {
      console.log('正在保存会话记忆并提取经验...')
      console.log('（这可能需要一些时间，正在使用AI模型分析会话内容）')
      
      try {
        await rewriteMemory(context)
        console.log('✅ 记忆保存和经验提取完成')
      } catch (error) {
        console.error('❌ 保存失败:', error)
        console.log('继续退出...')
      }
      
      // 给用户一点时间查看结果
      await new Promise(resolve => setTimeout(resolve, 1000))
    } else {
      console.log('退出会话...')
    }
    
    // 优雅退出
    console.log('再见！👋')
    process.exit(0)
  },
  userFacingName() {
    return 'exit'
  },
} satisfies Command

export default exit