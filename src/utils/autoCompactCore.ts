import { Message } from '@query'
import { countTokens } from './tokens'
import { getMessagesGetter, getMessagesSetter } from '@messages'
import { getContext } from '@context'
import { getCodeStyle } from '@utils/style'
import { clearTerminal } from '@utils/terminal'
import { resetFileFreshnessSession } from '@services/fileFreshness'
import { createUserMessage, normalizeMessagesForAPI } from '@utils/messages'
import { queryLLM } from '@services/claude'
import { selectAndReadFiles } from './fileRecoveryCore'
import { addLineNumbers } from './file'
import { getModelManager } from './model'
import { existsSync, readFileSync, writeFileSync, mkdirSync, openSync, fsyncSync, closeSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { getExperienceManager, extractAndSaveExperiences } from './experience'
import { resolveAgentId } from './agentStorage'
import type { AssistantMessage } from '@query'

/**
 * Threshold ratio for triggering automatic context compression
 * When context usage exceeds 80% of the model's limit, auto-compact activates
 */
const AUTO_COMPACT_THRESHOLD_RATIO = 0.8

/**
 * Compression mode configuration
 * - compact: Use original compression method (default)
 * - memory: Compress context to 10% of max context length, save to file, restart session
 */
export type CompressionMode = 'compact' | 'memory'

/**
 * Memory compression configuration
 */
const MEMORY_COMPRESSION_CONFIG = {
  targetRatio: 0.1, // Compress to 10% of max context length
  memoryDir: join(homedir(), '.kode', 'memory'),
  memoryFile: 'session_memory.md'
}

/**
 * Retrieves the context length for the main model that should execute compression
 * Uses ModelManager to get the current model's context length
 */
async function getCompressionModelContextLimit(): Promise<number> {
  try {
    // 🔧 Fix: Use ModelManager instead of legacy config
    const modelManager = getModelManager()
    const modelProfile = modelManager.getModel('main')

    if (modelProfile?.contextLength) {
      return modelProfile.contextLength
    }

    // Fallback to a reasonable default
    return 200_000
  } catch (error) {
    return 200_000
  }
}

const COMPRESSION_PROMPT = `Please provide a comprehensive summary of our conversation structured as follows:

## Technical Context
Development environment, tools, frameworks, and configurations in use. Programming languages, libraries, and technical constraints. File structure, directory organization, and project architecture.

## Project Overview  
Main project goals, features, and scope. Key components, modules, and their relationships. Data models, APIs, and integration patterns.

## Code Changes
Files created, modified, or analyzed during our conversation. Specific code implementations, functions, and algorithms added. Configuration changes and structural modifications.

## Debugging & Issues
Problems encountered and their root causes. Solutions implemented and their effectiveness. Error messages, logs, and diagnostic information.

## Current Status
What we just completed successfully. Current state of the codebase and any ongoing work. Test results, validation steps, and verification performed.

## Pending Tasks
Immediate next steps and priorities. Planned features, improvements, and refactoring. Known issues, technical debt, and areas needing attention.

## User Preferences
Coding style, formatting, and organizational preferences. Communication patterns and feedback style. Tool choices and workflow preferences.

## Key Decisions
Important technical decisions made and their rationale. Alternative approaches considered and why they were rejected. Trade-offs accepted and their implications.

Focus on information essential for continuing the conversation effectively, including specific details about code, files, errors, and plans.`

const MEMORY_COMPRESSION_PROMPT = `Please provide a **detailed conversation memory** that captures **as much necessary information as possible**.

## Core Information
- Projects and tasks that have been processed (list chronologically from oldest to newest, keep the most recent three tasks)
- Key technical decisions and their rationale
- Important code changes and file modifications
- Critical issues and their solutions

## Essential Context
- Development environment and tools in use
- Structure and key components of processed projects and tasks (list chronologically from oldest to newest)
- User preferences and workflow patterns

## Next Steps
- Immediate priorities and pending tasks
- Known issues and technical debt

Keep this memory concise, **aiming to maximize the captured information while staying close to 10% of the original context length**. Include all information necessary to continue the conversation effectively.`

/**
 * Calculates context usage thresholds based on the main model's capabilities
 * Uses the main model context length since compression tasks require a capable model
 */
async function calculateThresholds(tokenCount: number) {
  const contextLimit = await getCompressionModelContextLimit()
  const autoCompactThreshold = contextLimit * AUTO_COMPACT_THRESHOLD_RATIO

  return {
    isAboveAutoCompactThreshold: tokenCount >= autoCompactThreshold,
    percentUsed: Math.round((tokenCount / contextLimit) * 100),
    tokensRemaining: Math.max(0, autoCompactThreshold - tokenCount),
    contextLimit,
  }
}

/**
 * Determines if auto-compact should trigger based on token usage
 * Uses the main model context limit since compression requires a capable model
 */
async function shouldAutoCompact(messages: Message[]): Promise<boolean> {
  if (messages.length < 3) return false

  const tokenCount = countTokens(messages)
  const { isAboveAutoCompactThreshold } = await calculateThresholds(tokenCount)

  return isAboveAutoCompactThreshold
}

/**
 * Main entry point for automatic context compression
 *
 * This function is called before each query to check if the conversation
 * has grown too large and needs compression. When triggered, it:
 * - Generates a structured summary of the conversation using the main model
 * - Recovers recently accessed files to maintain development context
 * - Resets conversation state while preserving essential information
 *
 * Uses the main model for compression tasks to ensure high-quality summaries
 *
 * @param messages Current conversation messages
 * @param toolUseContext Execution context with model and tool configuration
 * @param compressionMode Compression mode to use (compact or memory)
 * @returns Updated messages (compressed if needed) and compression status
 */
export async function checkAutoCompact(
  messages: Message[],
  toolUseContext: any,
  compressionMode: CompressionMode = 'compact',
): Promise<{ messages: Message[]; wasCompacted: boolean }> {
  if (!(await shouldAutoCompact(messages))) {
    return { messages, wasCompacted: false }
  }

  try {
    let compactedMessages: Message[]
    
    if (compressionMode === 'memory') {
      compactedMessages = await executeMemoryCompression(messages, toolUseContext)
    } else {
      compactedMessages = await executeAutoCompact(messages, toolUseContext)
    }

    return {
      messages: compactedMessages,
      wasCompacted: true,
    }
  } catch (error) {
    // Graceful degradation: if auto-compact fails, continue with original messages
    // This ensures system remains functional even if compression encounters issues
    console.error(
      'Auto-compact failed, continuing with original messages:',
      error,
    )
    return { messages, wasCompacted: false }
  }
}

/**
 * Executes the conversation compression process using the main model
 *
 * This function generates a comprehensive summary using the main model
 * which is better suited for complex summarization tasks. It also
 * automatically recovers important files to maintain development context.
 */
async function executeAutoCompact(
  messages: Message[],
  toolUseContext: any,
): Promise<Message[]> {
  const summaryRequest = createUserMessage(COMPRESSION_PROMPT)

  const summaryResponse = await queryLLM(
    normalizeMessagesForAPI([...messages, summaryRequest]),
    [
      'You are a helpful AI assistant tasked with creating comprehensive conversation summaries that preserve all essential context for continuing development work.',
    ],
    0,
    toolUseContext.options.tools,
    toolUseContext.abortController.signal,
    {
      safeMode: false,
      model: 'main', // 使用模型指针，让queryLLM统一解析
      prependCLISysprompt: true,
    },
  )

  const summary = extractTextFromAssistantMessage(summaryResponse)
  
  // 检查是否是API错误消息
  if (summaryResponse.isApiErrorMessage) {
    throw new Error(`Auto-compact failed with API error: ${summary || 'Unknown error'}`)
  }
  
  if (!summary) {
    throw new Error(
      'Failed to generate conversation summary - response did not contain valid text content',
    )
  }

  summaryResponse.message.usage = {
    input_tokens: 0,
    output_tokens: summaryResponse.message.usage.output_tokens,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  }

  // Automatic file recovery: preserve recently accessed development files
  // This maintains coding context even after conversation compression
  const recoveredFiles = await selectAndReadFiles()

  const compactedMessages = [
    createUserMessage(
      'Context automatically compressed due to token limit. Essential information preserved.',
    ),
    summaryResponse,
  ]

  // Append recovered files to maintain development workflow continuity
  // Files are prioritized by recency and importance, with strict token limits
  if (recoveredFiles.length > 0) {
    for (const file of recoveredFiles) {
      const contentWithLines = addLineNumbers({
        content: file.content,
        startLine: 1,
      })
      const recoveryMessage = createUserMessage(
        `**Recovered File: ${file.path}**\n\n\`\`\`\n${contentWithLines}\n\`\`\`\n\n` +
          `*Automatically recovered (${file.tokens} tokens)${file.truncated ? ' [truncated]' : ''}*`,
      )
      compactedMessages.push(recoveryMessage)
    }
  }

  // State cleanup to ensure fresh context after compression
  // Mirrors the cleanup sequence from manual /compact command
  getMessagesSetter()([])
  getContext.cache.clear?.()
  getCodeStyle.cache.clear?.()
  resetFileFreshnessSession()

  return compactedMessages
}

/**
 * 从会话记忆中提取经验并保存
 */
async function extractAndSaveExperiencesFromMemory(memoryContent: string, agentId?: string): Promise<void> {
  try {
    // 使用公共经验提取函数
    await extractAndSaveExperiences(memoryContent, agentId, 'memory_compression')
  } catch (error) {
    console.error('Failed to extract and save experiences from memory:', error)
  }
}

/**
 * Executes memory compression mode
 * - Compresses context to 10% of max context length
 * - Saves compressed memory to file
 * - Closes session and restarts
 * - On restart, reads memory file and includes it as first user message
 */
export async function executeMemoryCompression(
  messages: Message[],
  toolUseContext: any,
): Promise<Message[]> {
  const contextLimit = await getCompressionModelContextLimit()
  const targetTokens = Math.floor(contextLimit * MEMORY_COMPRESSION_CONFIG.targetRatio)
  
  const summaryRequest = createUserMessage(MEMORY_COMPRESSION_PROMPT)

  const summaryResponse = await queryLLM(
    normalizeMessagesForAPI([...messages, summaryRequest]),
    [
      'You are a helpful AI assistant tasked with creating ultra-detailed conversation memories that preserve all information, to the fullest extent possible, for continuing development work.',
    ],
    0,
    toolUseContext.options.tools,
    toolUseContext.abortController.signal,
    {
      safeMode: false,
      model: 'main',
      prependCLISysprompt: true,
    },
  )

  const summary = extractTextFromAssistantMessage(summaryResponse)
  
  // 检查是否是API错误消息
  if (summaryResponse.isApiErrorMessage) {
    throw new Error(`Memory compression failed with API error: ${summary || 'Unknown error'}`)
  }
  
  if (!summary) {
    throw new Error(
      'Failed to generate memory summary - response did not contain valid text content',
    )
  }

  // Save memory to file
  const memoryDir = MEMORY_COMPRESSION_CONFIG.memoryDir
  const memoryFile = join(memoryDir, MEMORY_COMPRESSION_CONFIG.memoryFile)
  
  // Ensure directory exists
  if (!existsSync(memoryDir)) {
    mkdirSync(memoryDir, { recursive: true })
  }
  
  const memoryContent = `# Session Memory

## Summary
${summary}

## Compression Info
- Compressed at: ${new Date().toISOString()}
- Original context length: ${contextLimit} tokens
- Target compression ratio: ${MEMORY_COMPRESSION_CONFIG.targetRatio * 100}%
- Target tokens: ${targetTokens}

## Important Note
This is a compressed memory of the previous conversation. Use this as context to continue the work seamlessly.`
  
  writeFileSync(memoryFile, memoryContent, 'utf-8')
  
  // Force flush to disk to ensure data is written before session restart
  const fd = openSync(memoryFile, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  
  // Extract and save experiences from the compressed memory
  // Get agent ID from context if available
  const agentId = toolUseContext?.agentId ? resolveAgentId(toolUseContext.agentId) : undefined
  await extractAndSaveExperiencesFromMemory(memoryContent, agentId)
  
  // Create restart notification
  const restartMessage = createUserMessage(
    `Memory compression completed. Context has been compressed to ${MEMORY_COMPRESSION_CONFIG.targetRatio * 100}% of max context length and saved to memory file.\n\n` +
    `The session will now restart. When the session restarts, the memory will be loaded as the first user message.\n\n` +
    `Memory file: ${memoryFile}`
  )
  
  // Clear all state
  getMessagesSetter()([])
  getContext.cache.clear?.()
  getCodeStyle.cache.clear?.()
  resetFileFreshnessSession()
  
  // Return restart notification
  return [restartMessage]
}

/**
 * 从AssistantMessage中提取文本内容
 */
function extractTextFromAssistantMessage(response: AssistantMessage): string | null {
  const content = response.message.content
  
  if (typeof content === 'string') {
    return content
  } else if (Array.isArray(content)) {
    // 查找第一个文本块
    const textBlock = content.find(block => block.type === 'text')
    if (textBlock && 'text' in textBlock) {
      return textBlock.text
    }
  }
  
  return null
}

/**
 * 公共记忆生成函数
 * 使用AI生成压缩记忆，支持不同的保存位置和模式
 */
export async function generateCompressedMemory(
  messages: Message[],
  toolUseContext: any,
  options: {
    mode: 'memory' | 'exit'
    targetRatio?: number
    memoryDir?: string
    memoryFileName?: string
    includeExperiences?: boolean
  }
): Promise<{
  memoryContent: string
  memoryFilePath: string
  summary: string
}> {
  const {
    mode = 'memory',
    targetRatio = MEMORY_COMPRESSION_CONFIG.targetRatio,
    memoryDir = mode === 'memory' 
      ? MEMORY_COMPRESSION_CONFIG.memoryDir 
      : join(homedir(), '.kode', 'memory', 'agents', resolveAgentId(toolUseContext?.agentId)),
    memoryFileName = mode === 'memory' 
      ? MEMORY_COMPRESSION_CONFIG.memoryFile 
      : 'session_memory.md',
    includeExperiences = true
  } = options

  const contextLimit = await getCompressionModelContextLimit()
  const targetTokens = Math.floor(contextLimit * targetRatio)
  
  // 使用memory模式的提示词生成压缩记忆
  const summaryRequest = createUserMessage(MEMORY_COMPRESSION_PROMPT)

  const summaryResponse = await queryLLM(
    normalizeMessagesForAPI([...messages, summaryRequest]),
    [
      'You are a helpful AI assistant tasked with creating ultra-detailed conversation memories that preserve all information, to the fullest extent possible, for continuing development work.',
    ],
    0,
    toolUseContext.options.tools,
    toolUseContext.abortController.signal,
    {
      safeMode: false,
      model: 'main',
      prependCLISysprompt: true,
    },
  )

  const summary = extractTextFromAssistantMessage(summaryResponse)
  
  // 检查是否是API错误消息
  if (summaryResponse.isApiErrorMessage) {
    throw new Error(`Memory compression failed with API error: ${summary || 'Unknown error'}`)
  }
  
  if (!summary) {
    throw new Error(
      'Failed to generate memory summary - response did not contain valid text content',
    )
  }

  // 构建记忆内容
  const memoryContent = `# Session Memory

## Summary
${summary}

## Compression Info
- Compressed at: ${new Date().toISOString()}
- Original context length: ${contextLimit} tokens
- Target compression ratio: ${targetRatio * 100}%
- Target tokens: ${targetTokens}
- Mode: ${mode}

## Important Note
This is a compressed memory of the previous conversation. Use this as context to continue the work seamlessly.`

  // 保存到文件
  const memoryFilePath = join(memoryDir, memoryFileName)
  
  // 确保目录存在
  if (!existsSync(memoryDir)) {
    mkdirSync(memoryDir, { recursive: true })
  }
  
  writeFileSync(memoryFilePath, memoryContent, 'utf-8')
  
  // 强制刷新到磁盘
  const fd = openSync(memoryFilePath, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }

  // 提取经验（如果需要）
  if (includeExperiences) {
    const agentId = toolUseContext?.agentId ? resolveAgentId(toolUseContext.agentId) : undefined
    await extractAndSaveExperiencesFromMemory(memoryContent, agentId)
  }

  return {
    memoryContent,
    memoryFilePath,
    summary
  }
}

/**
 * Loads memory from file if it exists
 * This should be called when starting a new session in memory mode
 */
export function loadMemoryIfExists(): string | null {
  const memoryFile = join(MEMORY_COMPRESSION_CONFIG.memoryDir, MEMORY_COMPRESSION_CONFIG.memoryFile)
  
  if (existsSync(memoryFile)) {
    try {
      const memoryContent = readFileSync(memoryFile, 'utf-8')
      // Optionally delete the memory file after reading to prevent reuse
      // unlinkSync(memoryFile)
      return memoryContent
    } catch (error) {
      console.error('Failed to read memory file:', error)
      return null
    }
  }
  
  return null
}

/**
 * Checks if memory file exists
 */
export function memoryFileExists(): boolean {
  const memoryFile = join(MEMORY_COMPRESSION_CONFIG.memoryDir, MEMORY_COMPRESSION_CONFIG.memoryFile)
  return existsSync(memoryFile)
}