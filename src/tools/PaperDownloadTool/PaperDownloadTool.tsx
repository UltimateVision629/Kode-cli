import { Box, Text } from 'ink'
import React from 'react'
import { z } from 'zod'
import fs from 'node:fs'
import path from 'node:path'
import { createWriteStream } from 'node:fs'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { Tool, ToolUseContext } from '@tool'
import { getCwd } from '@utils/state'
import { normalizeFilePath } from '@utils/file'
import { logError } from '@utils/log'
import { getTheme } from '@utils/theme'
import { hasWritePermission } from '@utils/permissions/filesystem'
import { secureFileService } from '@utils/secureFile'
import { createAssistantMessage } from '@utils/messages'
import { DESCRIPTION, PROMPT } from './prompt'

const inputSchema = z.strictObject({
  url: z.string().url().describe('The URL of the paper to download (e.g., https://arxiv.org/pdf/2501.00663)'),
  filename: z.string().optional().describe('Optional custom filename for the downloaded paper (e.g., "titans_paper.pdf")'),
  output_dir: z.string().optional().describe('Optional output directory (default: current working directory)'),
  overwrite: z.boolean().optional().default(false).describe('Overwrite existing file if it exists'),
})

type Input = z.infer<typeof inputSchema>
type Output = {
  success: boolean
  file_path: string
  file_size: number
  message: string
  error?: string
}

// Safe download function that respects security restrictions
async function safeDownload(url: string, outputPath: string): Promise<{ success: boolean; size: number; error?: string }> {
  try {
    // Check if URL is allowed (only allow academic paper sources)
    const allowedDomains = [
      'arxiv.org',
      'openreview.net',
      'aclanthology.org',
      'aclweb.org',
      'papers.nips.cc',
      'proceedings.mlr.press',
      'ieeexplore.ieee.org',
      'dl.acm.org',
    ]

    const urlObj = new URL(url)
    const domain = urlObj.hostname
    
    if (!allowedDomains.some(allowed => domain.includes(allowed))) {
      return {
        success: false,
        size: 0,
        error: `Domain ${domain} is not in the allowed list of academic paper sources.`
      }
    }

    // Validate output path using secure file service
    const pathValidation = secureFileService.validateFilePath(outputPath)
    if (!pathValidation.isValid) {
      return {
        success: false,
        size: 0,
        error: pathValidation.error || 'Invalid output path'
      }
    }

    // Use node-fetch for downloading (if available) or fallback to https module
    try {
      // Try to use node-fetch if available
      const { default: fetch } = await import('node-fetch')
      
      // Create AbortController for timeout
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 30000)
      
      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': 'Kode-PaperDownload/1.0'
          },
          signal: controller.signal
        })

        clearTimeout(timeoutId)

        if (!response.ok) {
          return {
            success: false,
            size: 0,
            error: `HTTP ${response.status}: ${response.statusText}`
          }
        }

        // Check content type
        const contentType = response.headers.get('content-type') || ''
        if (!contentType.includes('pdf') && !contentType.includes('application/pdf')) {
          return {
            success: false,
            size: 0,
            error: `Expected PDF but got content-type: ${contentType}`
          }
        }

        // Create write stream
        const writeStream = createWriteStream(outputPath)
        let totalSize = 0

        // Pipe response to file
        await new Promise<void>((resolve, reject) => {
          if (!response.body) {
            reject(new Error('Response body is null'))
            return
          }

          response.body.pipe(writeStream)
          
          response.body.on('data', (chunk) => {
            totalSize += chunk.length
          })

          writeStream.on('finish', () => {
            resolve()
          })

          writeStream.on('error', (error) => {
            reject(error)
          })
        })

        // Verify file was written
        try {
          const stats = fs.statSync(outputPath)
          if (stats.size === 0) {
            return {
              success: false,
              size: 0,
              error: 'Downloaded file is empty'
            }
          }

          return {
            success: true,
            size: stats.size,
          }
        } catch (statsError) {
          return {
            success: false,
            size: 0,
            error: `Downloaded but cannot read file: ${statsError}`
          }
        }
      } catch (fetchError) {
        clearTimeout(timeoutId)
        throw fetchError
      }

    } catch (fetchError) {
      // Fallback to https module if node-fetch fails
      try {
        const https = await import('node:https')
        const http = await import('node:http')
        
        const protocol = url.startsWith('https') ? https : http
        
        return new Promise((resolve) => {
          const request = protocol.get(url, (response) => {
            if (response.statusCode !== 200) {
              resolve({
                success: false,
                size: 0,
                error: `HTTP ${response.statusCode}`
              })
              return
            }

            const writeStream = createWriteStream(outputPath)
            let totalSize = 0

            response.on('data', (chunk) => {
              totalSize += chunk.length
            })

            response.pipe(writeStream)

            writeStream.on('finish', () => {
              resolve({
                success: true,
                size: totalSize,
              })
            })

            writeStream.on('error', (error) => {
              resolve({
                success: false,
                size: 0,
                error: `Write error: ${error}`
              })
            })
          })

          request.on('error', (error) => {
            resolve({
              success: false,
              size: 0,
              error: `Request error: ${error}`
            })
          })

          request.setTimeout(30000, () => {
            request.destroy()
            resolve({
              success: false,
              size: 0,
              error: 'Request timeout'
            })
          })
        })
      } catch (httpsError) {
        return {
          success: false,
          size: 0,
          error: `Download failed: ${httpsError}`
        }
      }
    }
  } catch (error) {
    return {
      success: false,
      size: 0,
      error: `Download error: ${error}`
    }
  }
}

function generateFilename(url: string, customName?: string): string {
  if (customName) {
    // Ensure custom name has .pdf extension
    return customName.endsWith('.pdf') ? customName : `${customName}.pdf`
  }

  // Extract filename from URL
  const urlObj = new URL(url)
  const pathname = urlObj.pathname
  const basename = path.basename(pathname)
  
  if (basename && basename.includes('.')) {
    return basename
  }

  // Generate a safe filename from URL
  const safeName = urlObj.pathname
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  
  return `${safeName || 'paper'}.pdf`
}

export const PaperDownloadTool = {
  name: 'PaperDownload',
  async description() {
    return DESCRIPTION
  },
  async prompt() {
    return PROMPT
  },
  inputSchema,
  isReadOnly() {
    return false // This tool writes files
  },
  isConcurrencySafe() {
    return true // Downloads are independent operations
  },
  userFacingName() {
    return 'Paper Download'
  },
  async isEnabled() {
    return true
  },
  needsPermissions({ output_dir }: Input) {
    const targetDir = output_dir || getCwd()
    return !hasWritePermission(targetDir)
  },
  renderToolUseMessage(input: Input, { verbose }: { verbose: boolean }) {
    const { url, filename, output_dir, overwrite } = input
    const entries = [
      ['url', verbose ? url : `${url.substring(0, 50)}...`],
      ...(filename ? [['filename', filename]] : []),
      ...(output_dir ? [['output_dir', output_dir]] : []),
      ...(overwrite ? [['overwrite', 'true']] : []),
    ]
    return entries
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join(', ')
  },
  renderToolResultMessage(output: Output) {
    const { success, file_path, file_size, message, error } = output
    const theme = getTheme()

    if (success) {
      return (
        <Box justifyContent="space-between" overflowX="hidden" width="100%">
          <Box flexDirection="row">
            <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
            <Box flexDirection="column">
              <Text color={theme.success}>✅ Paper Downloaded Successfully</Text>
              <Text>File: {file_path}</Text>
              <Text>Size: {(file_size / 1024 / 1024).toFixed(2)} MB</Text>
              <Text>{message}</Text>
            </Box>
          </Box>
        </Box>
      )
    } else {
      return (
        <Box justifyContent="space-between" overflowX="hidden" width="100%">
          <Box flexDirection="row">
            <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
            <Box flexDirection="column">
              <Text color={theme.error}>❌ Paper Download Failed</Text>
              <Text>{message}</Text>
              {error && <Text color={theme.error}>Error: {error}</Text>}
            </Box>
          </Box>
        </Box>
      )
    }
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  renderResultForAssistant(output: Output) {
    const { success, file_path, file_size, message, error } = output
    if (success) {
      return `✅ Paper Downloaded Successfully
File: ${file_path}
Size: ${(file_size / 1024 / 1024).toFixed(2)} MB
${message}`
    } else {
      return `❌ Paper Download Failed
${message}
${error ? `Error: ${error}` : ''}`
    }
  },
  async validateInput({ url, output_dir }: Input) {
    // Validate URL format
    try {
      new URL(url)
    } catch {
      return {
        result: false,
        message: 'Invalid URL format',
      }
    }

    // Validate output directory
    const targetDir = output_dir || getCwd()
    const normalizedDir = normalizeFilePath(targetDir)
    
    const dirCheck = secureFileService.safeGetFileInfo(normalizedDir)
    if (!dirCheck.success) {
      return {
        result: false,
        message: 'Output directory does not exist or cannot be accessed',
      }
    }

    if (!dirCheck.stats!.isDirectory) {
      return {
        result: false,
        message: 'Output path is not a directory',
      }
    }

    return { result: true, message: '' }
  },
  async *call(input: Input, context: ToolUseContext) {
    const { url, filename, output_dir, overwrite } = input
    const theme = getTheme()

    try {
      // Determine output directory
      const targetDir = output_dir || getCwd()
      const normalizedDir = normalizeFilePath(targetDir)

      // Generate filename
      const finalFilename = generateFilename(url, filename)
      const outputPath = path.join(normalizedDir, finalFilename)

      // Check if file already exists
      const fileCheck = secureFileService.safeGetFileInfo(outputPath)
      if (fileCheck.success && !overwrite) {
        yield {
          type: 'result' as const,
          data: {
            success: false,
            file_path: outputPath,
            file_size: 0,
            message: `File already exists: ${outputPath}. Use overwrite: true to replace it.`,
          },
          resultForAssistant: this.renderResultForAssistant({
            success: false,
            file_path: outputPath,
            file_size: 0,
            message: `File already exists: ${outputPath}. Use overwrite: true to replace it.`,
          }),
        }
        return
      }

      // Show download progress
      // Note: setToolJSX is only available in ExtendedToolUseContext
      // We'll use progress messages instead
      yield {
        type: 'progress' as const,
        content: createAssistantMessage(`📥 Downloading paper from: ${url}\n📁 Saving to: ${outputPath}\n⏳ Please wait...`),
      }

      // Perform download
      const downloadResult = await safeDownload(url, outputPath)

      if (!downloadResult.success) {
        yield {
          type: 'result' as const,
          data: {
            success: false,
            file_path: outputPath,
            file_size: 0,
            message: 'Download failed',
            error: downloadResult.error,
          },
          resultForAssistant: this.renderResultForAssistant({
            success: false,
            file_path: outputPath,
            file_size: 0,
            message: 'Download failed',
            error: downloadResult.error,
          }),
        }
        return
      }

      yield {
        type: 'result' as const,
        data: {
          success: true,
          file_path: outputPath,
          file_size: downloadResult.size,
          message: `Paper downloaded successfully to ${outputPath}`,
        },
        resultForAssistant: this.renderResultForAssistant({
          success: true,
          file_path: outputPath,
          file_size: downloadResult.size,
          message: `Paper downloaded successfully to ${outputPath}`,
        }),
      }

    } catch (error) {
      logError(error)
      yield {
        type: 'result' as const,
        data: {
          success: false,
          file_path: '',
          file_size: 0,
          message: 'Unexpected error during download',
          error: String(error),
        },
        resultForAssistant: this.renderResultForAssistant({
          success: false,
          file_path: '',
          file_size: 0,
          message: 'Unexpected error during download',
          error: String(error),
        }),
      }
    }
  },
} satisfies Tool<typeof inputSchema, Output>