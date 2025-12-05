import {
  getCurrentProjectConfig,
  saveCurrentProjectConfig,
} from '@utils/config'
import { logError } from './utils/log'
import { getCodeStyle } from './utils/style'
import { getCwd } from './utils/state'
import { memoize, omit } from 'lodash-es'
import { LSTool } from './tools/lsTool/lsTool'
import { getIsGit } from './utils/git'
import { ripGrep } from './utils/ripgrep'
import * as path from 'path'
import { execFileNoThrow } from './utils/execFileNoThrow'
import { join } from 'path'
import { readFile, writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import { getModelManager } from './utils/model'
import { lastX } from './utils/generators'
import { getGitEmail } from './utils/user'
import { PROJECT_FILE } from './constants/product'
import { loadMemoryIfExists } from './utils/autoCompactCore'
import { getExperienceManager } from './utils/experience'
import { createHash } from 'crypto'
import { homedir } from 'os'
import { queryLLM } from './services/claude'
import { createUserMessage, normalizeMessagesForAPI } from './utils/messages'
import type { AssistantMessage } from './query'
import { extractTextFromAssistantMessage } from './utils/autoCompactCore'
/**
 * Locate AGENTS.md and CLAUDE.md files for backward compatibility with
 * existing documentation workflows.
 */
export async function getClaudeFiles(): Promise<string | null> {
  const abortController = new AbortController()
  const timeout = setTimeout(() => abortController.abort(), 3000)
  try {
    // Search for both AGENTS.md and CLAUDE.md files
    const [codeContextFiles, claudeFiles] = await Promise.all([
      ripGrep(
        ['--files', '--glob', join('**', '*', PROJECT_FILE)],
        getCwd(),
        abortController.signal,
      ).catch(() => []),
      ripGrep(
        ['--files', '--glob', join('**', '*', 'CLAUDE.md')],
        getCwd(),
        abortController.signal,
      ).catch(() => []),
    ])

    const allFiles = [...codeContextFiles, ...claudeFiles]
    if (!allFiles.length) {
      return null
    }

    // Add instructions for additional project files
    const fileTypes = []
    if (codeContextFiles.length > 0) fileTypes.push('AGENTS.md')
    if (claudeFiles.length > 0) fileTypes.push('CLAUDE.md')

    return `NOTE: Additional project documentation files (${fileTypes.join(', ')}) were found. When working in these directories, make sure to read and follow the instructions in the corresponding files:\n${allFiles
      .map(_ => path.join(getCwd(), _))
      .map(_ => `- ${_}`)
      .join('\n')}`
  } catch (error) {
    logError(error)
    return null
  } finally {
    clearTimeout(timeout)
  }
}

export function setContext(key: string, value: string): void {
  const projectConfig = getCurrentProjectConfig()
  const context = omit(
    { ...projectConfig.context, [key]: value },
    'codeStyle',
    'directoryStructure',
  )
  saveCurrentProjectConfig({ ...projectConfig, context })
}

export function removeContext(key: string): void {
  const projectConfig = getCurrentProjectConfig()
  const context = omit(
    projectConfig.context,
    key,
    'codeStyle',
    'directoryStructure',
  )
  saveCurrentProjectConfig({ ...projectConfig, context })
}

export const getReadme = memoize(async (): Promise<string | null> => {
  try {
    const readmePath = join(getCwd(), 'README.md')
    if (!existsSync(readmePath)) {
      return null
    }
    const content = await readFile(readmePath, 'utf-8')
    return content
  } catch (e) {
    logError(e)
    return null
  }
})

/**
 * Get project documentation content (AGENTS.md and CLAUDE.md)
 */
export const getProjectDocs = memoize(async (): Promise<string | null> => {
  try {
    const cwd = getCwd()
    const codeContextPath = join(cwd, 'AGENTS.md')
    const claudePath = join(cwd, 'CLAUDE.md')

    const docs = []

    // Try to read AGENTS.md
    if (existsSync(codeContextPath)) {
      try {
        const content = await readFile(codeContextPath, 'utf-8')
        docs.push(`# AGENTS.md\n\n${content}`)
      } catch (e) {
        logError(e)
      }
    }

    // Try to read CLAUDE.md
    if (existsSync(claudePath)) {
      try {
        const content = await readFile(claudePath, 'utf-8')
        docs.push(`# CLAUDE.md\n\n${content}`)
      } catch (e) {
        logError(e)
      }
    }

    return docs.length > 0 ? docs.join('\n\n---\n\n') : null
  } catch (e) {
    logError(e)
    return null
  }
})

export const getGitStatus = memoize(async (): Promise<string | null> => {
  if (process.env.NODE_ENV === 'test') {
    // Avoid cycles in tests
    return null
  }
  if (!(await getIsGit())) {
    return null
  }

  try {
    const [branch, mainBranch, status, log, authorLog] = await Promise.all([
      execFileNoThrow(
        'git',
        ['branch', '--show-current'],
        undefined,
        undefined,
        false,
      ).then(({ stdout }) => stdout.trim()),
      execFileNoThrow(
        'git',
        ['rev-parse', '--abbrev-ref', 'origin/HEAD'],
        undefined,
        undefined,
        false,
      ).then(({ stdout }) => stdout.replace('origin/', '').trim()),
      execFileNoThrow(
        'git',
        ['status', '--short'],
        undefined,
        undefined,
        false,
      ).then(({ stdout }) => stdout.trim()),
      execFileNoThrow(
        'git',
        ['log', '--oneline', '-n', '5'],
        undefined,
        undefined,
        false,
      ).then(({ stdout }) => stdout.trim()),
      execFileNoThrow(
        'git',
        [
          'log',
          '--oneline',
          '-n',
          '5',
          '--author',
          (await getGitEmail()) || '',
        ],
        undefined,
        undefined,
        false,
      ).then(({ stdout }) => stdout.trim()),
    ])
    // Check if status has more than 200 lines
    const statusLines = status.split('\n').length
    const truncatedStatus =
      statusLines > 200
        ? status.split('\n').slice(0, 200).join('\n') +
          '\n... (truncated because there are more than 200 lines. If you need more information, run "git status" using BashTool)'
        : status

    return `This is the git status at the start of the conversation. Note that this status is a snapshot in time, and will not update during the conversation.\nCurrent branch: ${branch}\n\nMain branch (you will usually use this for PRs): ${mainBranch}\n\nStatus:\n${truncatedStatus || '(clean)'}\n\nRecent commits:\n${log}\n\nYour recent commits:\n${authorLog || '(no recent commits)'}`
  } catch (error) {
    logError(error)
    return null
  }
})

/**
 * This context is prepended to each conversation, and cached for the duration of the conversation.
 */
export const getContext = memoize(
  async (): Promise<{
    [k: string]: string
  }> => {
    const codeStyle = getCodeStyle()
    const projectConfig = getCurrentProjectConfig()
    const dontCrawl = projectConfig.dontCrawlDirectory
    const [gitStatus, directoryStructure, claudeFiles, readme, projectDocs, memoryContent] =
      await Promise.all([
        getGitStatus(),
        dontCrawl ? Promise.resolve('') : getDirectoryStructure(),
        dontCrawl ? Promise.resolve('') : getClaudeFiles(),
        getReadme(),
        getProjectDocs(),
        Promise.resolve(loadMemoryIfExists()), // Load memory if exists
      ])
    
    // 获取20条最有价值的经验
    let topExperiences = ''
    try {
      const experienceManager = getExperienceManager()
      const allExperiences = experienceManager.getAllExperiences()
      const top20Experiences = allExperiences
        .sort((a, b) => b.value - a.value) // 按价值降序排序
        .slice(0, 20) // 取前20条
      
      if (top20Experiences.length > 0) {
        const experiencesText = top20Experiences.map((exp, index) => {
          return `${index + 1}. **${exp.category}** (价值: ${exp.value}/10, 使用次数: ${exp.usageCount})
   ${exp.content}
   标签: ${exp.tags.join(', ')}`
        }).join('\n\n')
        
        topExperiences = `# 最有价值的经验（前20条）

${experiencesText}

## 经验数据库统计
- 总经验数: ${allExperiences.length}
- 平均价值: ${experienceManager.getStats().averageValue}
- 最常用分类: ${experienceManager.getStats().mostUsedCategory}`
      }
    } catch (error) {
      console.error('Failed to load top experiences:', error)
    }
    
    return {
      ...projectConfig.context,
      ...(directoryStructure ? { directoryStructure } : {}),
      ...(gitStatus ? { gitStatus } : {}),
      ...(codeStyle ? { codeStyle } : {}),
      ...(claudeFiles ? { claudeFiles } : {}),
      ...(readme ? { readme } : {}),
      ...(projectDocs ? { projectDocs } : {}),
      ...(memoryContent ? { sessionMemory: memoryContent } : {}),
      ...(topExperiences ? { topExperiences } : {}),
    }
  },
)

/**
 * Get project hash for directory structure storage
 */
function getProjectHash(cwd: string): string {
  return createHash('md5').update(cwd).digest('hex').slice(0, 8)
}

/**
 * Get directory structure storage path
 */
function getDirectoryStructureStoragePath(cwd: string): string {
  const projectHash = getProjectHash(cwd)
  return join(homedir(), '.kode', 'directory-structure', projectHash)
}

/**
 * Save full directory structure to file
 */
async function saveFullDirectoryStructure(cwd: string, content: string): Promise<void> {
  try {
    const storagePath = getDirectoryStructureStoragePath(cwd)
    const fullStructurePath = join(storagePath, 'full-structure.txt')
    
    // Create directory if it doesn't exist
    await mkdir(storagePath, { recursive: true })
    
    // Save full structure
    await writeFile(fullStructurePath, content, 'utf-8')
    
  } catch (error) {
    logError(`Failed to save directory structure: ${error}`)
  }
}


/**
 * Generate AI summary of directory structure using LLM
 */
async function generateDirectorySummary(fullStructure: string): Promise<string> {
  try {
    // Create a simple tool context for LLM call
    const abortController = new AbortController()
    
    // Create prompt for directory structure analysis
    const directoryPrompt = `请分析以下目录结构，生成简洁的概要：
- 项目类型（前端/后端/全栈/工具等）
- 主要目录结构（3-5个核心目录）
- 关键文件（5-10个重要文件）
- 文件数量统计
- 技术栈推测

请用中文回答，格式为markdown。

目录结构：
${fullStructure.substring(0, 8000)}` // Limit input size to avoid token limits

    const summaryRequest = createUserMessage(directoryPrompt)

    const summaryResponse = await queryLLM(
      normalizeMessagesForAPI([summaryRequest]),
      [
        'You are a helpful AI assistant tasked with analyzing directory structures and generating concise summaries.',
      ],
      0,
      [],
      abortController.signal,
      {
        safeMode: false,
        model: 'quick', // Use quick model for fast summary
        prependCLISysprompt: true,
        toolUseContext: {
          abortController,
          options: {
            tools: []
          }
        } as any
      },
    )

    const summary = extractTextFromAssistantMessage(summaryResponse)
    
    // Check if it's an API error message
    if (summaryResponse.isApiErrorMessage) {
      throw new Error(`Directory summary generation failed with API error: ${summary || 'Unknown error'}`)
    }
    
    if (!summary) {
      throw new Error('Failed to generate directory summary - response did not contain valid text content')
    }

    // Add file location info to the summary
    return `${summary}

## 完整结构位置
完整目录结构已保存到本地文件。

## 查看方式
1. 使用 \`/tools LS .\` 查看当前目录
2. 使用 \`/tools LS [目录路径]\` 查看指定目录
3. 使用其他文件工具探索具体文件内容`
  } catch (error) {
    logError(`Failed to generate directory summary with LLM: ${error}`)
    
    // Simple fallback if LLM fails
    return `# 目录结构概要

完整目录结构已保存到本地文件。

## 查看方式
1. 使用 \`/tools LS .\` 查看当前目录
2. 使用 \`/tools LS [目录路径]\` 查看指定目录
3. 使用其他文件工具探索具体文件内容`
  }
}

/**
 * Approximate directory structure, to orient Claude. Claude will start with this, then use
 * tools like LS and View to get more information.
 */
export const getDirectoryStructure = memoize(
  async function (): Promise<string> {
    let lines: string
    try {
      const abortController = new AbortController()
      setTimeout(() => {
        abortController.abort()
      }, 1_000)
      const resultsGen = LSTool.call(
        {
          path: '.',
        },
        {
          abortController,
          options: {
            commands: [],
            tools: [],
            forkNumber: 0,
            messageLogName: 'unused',
            maxThinkingTokens: 0,
          },
          messageId: undefined,
          readFileTimestamps: {},
        },
      )
      const result = await lastX(resultsGen)
      lines = result.data
    } catch (error) {
      logError(error)
      return ''
    }

    const fullStructure = `Below is a snapshot of this project's file structure at the start of the conversation. This snapshot will NOT update during the conversation.

IMPORTANT: The directory structure shown below EXCLUDES files and directories specified in .gitignore (e.g., node_modules/, build artifacts, log files, etc.). To see the complete file structure including .gitignore files, use the LS tool with a specific path.

There are more than 1000 files in the repository. Use the LS tool (passing a specific path), Bash tool, and other tools to explore nested directories. The first 1000 files and directories are included below:

${lines}`

    // Check if structure exceeds 2000 characters
    if (fullStructure.length > 2000) {
      // Save full structure to file
      const cwd = getCwd()
      await saveFullDirectoryStructure(cwd, fullStructure)
      
      // Generate and return summary
      const summary = await generateDirectorySummary(lines)
      return `${summary}

## 完整结构位置
完整目录结构已保存到: \`${getDirectoryStructureStoragePath(cwd)}/full-structure.txt\`

## 查看方式
1. 使用 \`/tools LS .\` 查看当前目录
2. 使用 \`cat ~/.kode/directory-structure/${getProjectHash(cwd)}/full-structure.txt\` 查看完整结构
3. 使用其他工具探索具体文件`
    }

    return fullStructure
  },
)
