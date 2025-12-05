import { Command } from '@commands'
import { COMPACT_MODE } from '@constants/config'
import { mkdirSync, writeFileSync, openSync, fsyncSync, closeSync } from 'fs'
import { join } from 'path'
import { MEMORY_DIR } from '@utils/env'
import { resolveAgentId } from '@utils/agentStorage'
import { getExperienceManager } from '@utils/experience'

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
    
    // Extract and save experiences from the session
    await extractAndSaveExperiences(memoryContent, agentId)
    
    console.log('Memory rewritten and experiences saved successfully')
  } catch (error) {
    console.error('Failed to rewrite memory:', error)
  }
}

/**
 * 从会话记忆中提取经验并保存
 */
async function extractAndSaveExperiences(memoryContent: string, agentId: string): Promise<void> {
  try {
    const experienceManager = getExperienceManager(agentId)
    
    console.log('正在从会话记忆中提取经验...')
    
    // 从会话记忆中提取经验（异步调用大模型）
    const extractedExperiences = await experienceManager.extractExperiencesFromSession(memoryContent)
    
    // 合并所有经验
    const allExperiences = [...extractedExperiences]
    
    // 保存经验到数据库
    if (allExperiences.length > 0) {
      experienceManager.addExperiences(allExperiences)
      console.log(`✅ 已添加 ${allExperiences.length} 条经验`)
      
      // 显示统计信息
      const stats = experienceManager.getStats()
      console.log(`📊 经验数据库: ${stats.totalExperiences} 条经验, 平均价值: ${stats.averageValue}`)
      
      // 显示新增的经验摘要
      console.log('\n新增经验摘要:')
      extractedExperiences.forEach((exp, index) => {
        console.log(`${index + 1}. ${exp.content.substring(0, 60)}${exp.content.length > 60 ? '...' : ''}`)
      })
    }
  } catch (error) {
    console.error('提取和保存经验失败:', error)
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