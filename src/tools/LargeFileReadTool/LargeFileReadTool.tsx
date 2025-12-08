import { Box, Text } from 'ink'
import * as React from 'react'
import { z } from 'zod'
import path from 'node:path'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { HighlightedCode } from '@components/HighlightedCode'
import type { Tool } from '@tool'
import { getCwd } from '@utils/state'
import { normalizeFilePath, readTextContent } from '@utils/file'
import { logError } from '@utils/log'
import { getTheme } from '@utils/theme'
import { emitReminderEvent } from '@services/systemReminder'
import { recordFileRead } from '@services/fileFreshness'
import { hasReadPermission } from '@utils/permissions/filesystem'
import { secureFileService } from '@utils/secureFile'
import { LARGE_FILE_CONFIG } from '@constants/config'
import { getModelManager } from '@utils/model'
import { DESCRIPTION, PROMPT } from './prompt'

// Dynamic context length based on current model configuration
function getCurrentModelContextLength(): number {
  try {
    const modelManager = getModelManager()
    const mainModel = modelManager.getModel('main')
    if (mainModel && mainModel.contextLength) {
      return mainModel.contextLength
    }
  } catch (error) {
    logError(error)
  }
  // Fallback to config value if model manager fails
  return LARGE_FILE_CONFIG.MAX_CONTEXT_SIZE
}

const MAX_OUTPUT_SIZE = LARGE_FILE_CONFIG.MAX_LARGE_FILE_SIZE
const MAX_REGULAR_FILE_SIZE = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_SIZE
const MAX_PDF_SIZE = 10 * 1024 * 1024 // 10MB max PDF file size

// Token-based thresholds
const MAX_REGULAR_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_TOKENS // 20k tokens
const MAX_LARGE_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_LARGE_FILE_TOKENS // 100k tokens
const MAX_CONTEXT_SIZE = getCurrentModelContextLength() // Dynamic context length from current model
const TOKEN_ESTIMATION_RATIO = LARGE_FILE_CONFIG.TOKEN_ESTIMATION_RATIO
const MIN_CHARS_FOR_TOKEN_ESTIMATION = LARGE_FILE_CONFIG.MIN_CHARS_FOR_TOKEN_ESTIMATION

const inputSchema = z.strictObject({
  file_path: z.string().describe('The absolute path to the large file to read (supports text files and PDFs)'),
  action: z.enum(['summarize', 'analyze', 'read_section', 'pdf_text', 'pdf_metadata', 'pdf_pages']).default('summarize').describe(
    'Action to perform: "summarize" for AI summary, "analyze" for AI analysis, "read_section" to read specific section, "pdf_text" for PDF text extraction, "pdf_metadata" for PDF metadata, "pdf_pages" for PDF page info'
  ),
  section_start: z.number().optional().describe(
    'Start line number for section reading (required for read_section action)'
  ),
  section_end: z.number().optional().describe(
    'End line number for section reading (required for read_section action)'
  ),
  query: z.string().optional().describe(
    'Specific question or focus for AI analysis (e.g., "What are the main functions?", "Explain the architecture")'
  ),
  max_chars: z.number().optional().default(LARGE_FILE_CONFIG.DEFAULT_MAX_CHARS).describe(
    'Maximum characters to send to AI for analysis (to manage token usage)'
  ),
  page_range: z.string().optional().describe(
    'Page range to extract for PDF files (e.g., "1-3", "5", "1,3,5-7")'
  ),
})

export const LargeFileReadTool = {
  name: 'LargeFileRead',
  async description() {
    return DESCRIPTION
  },
  async prompt() {
    return PROMPT
  },
  inputSchema,
  isReadOnly() {
    return true
  },
  isConcurrencySafe() {
    return true // Large file reading is read-only, safe for concurrent execution
  },
  userFacingName() {
    return 'Large File Read'
  },
  async isEnabled() {
    return true
  },
  needsPermissions({ file_path }) {
    return !hasReadPermission(file_path || getCwd())
  },
  renderToolUseMessage(input, { verbose }) {
    const { file_path, ...rest } = input
    const entries = [
      ['file_path', verbose ? file_path : path.relative(getCwd(), file_path)],
      ...Object.entries(rest),
    ]
    return entries
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join(', ')
  },
  renderToolResultMessage(output) {
    const { type, data } = output
    
    switch (type) {
      case 'summary':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>Large File Summary ({data.fileSize} bytes, {data.totalLines} lines)</Text>
                <Text color={getTheme().text}>AI Summary:</Text>
                <Text>{data.summary}</Text>
                {data.keyPoints && data.keyPoints.length > 0 && (
                  <>
                    <Text color={getTheme().text}>Key Points:</Text>
                    {data.keyPoints.map((point, i) => (
                      <Box key={`point-${i}`} flexDirection="row"> // 👈 将 key 放在 Box 上
                        <Text>• {point}</Text>
                      </Box>
                    ))}
                  </>
                )}
              </Box>
            </Box>
          </Box>
        )
      case 'analysis':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>Large File Analysis ({data.fileSize} bytes)</Text>
                <Text color={getTheme().text}>AI Analysis:</Text>
                <Text>{data.analysis}</Text>
                {data.recommendations && data.recommendations.length > 0 && (
                  <>
                    <Text color={getTheme().text}>Recommendations:</Text>
                    {data.recommendations.map((rec, i) => (
                      <Box key={`rec-${i}`} flexDirection="row"> // 👈 将 key 放在 Box 上
                        <Text>• {rec}</Text>
                      </Box>
                    ))}
                  </>
                )}
              </Box>
            </Box>
          </Box>
        )
      case 'section':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>Large File Section (Lines {data.startLine}-{data.endLine})</Text>
                <HighlightedCode
                  code={data.content}
                  language={extname(data.filePath).slice(1)}
                />
                <Text color={getTheme().secondaryText}>
                  Showing {data.numLines} of {data.totalLines} total lines
                </Text>
              </Box>
            </Box>
          </Box>
        )
      case 'error':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Text color="red">Large File Error: {data.message}</Text>
            </Box>
          </Box>
        )
    }
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  async validateInput({ file_path, action, section_start, section_end, page_range }) {
    const fullFilePath = normalizeFilePath(file_path)

    // Use secure file service to check if file exists and get file info
    const fileCheck = secureFileService.safeGetFileInfo(fullFilePath)
    if (!fileCheck.success) {
      return {
        result: false,
        message: 'File does not exist or cannot be accessed.',
      }
    }

    const stats = fileCheck.stats!
    const fileSize = stats.size
    const isPDF = fullFilePath.toLowerCase().endsWith('.pdf')

    // For PDF files, use both file size and token-based classification
    if (isPDF) {
      // Check file size limits based on action type
      if (action === 'pdf_text' && page_range) {
        // For pdf_text action with page_range, allow partial extraction even for very large PDFs
        // Skip size check for partial extraction - continue to token estimation
      } else if (action === 'pdf_metadata' || action === 'pdf_pages') {
        // Metadata and page info actions are lightweight, allow for large files
        // Skip size check for metadata actions - continue to token estimation
      } else if (action === 'pdf_text' && !page_range && fileSize > MAX_PDF_SIZE) {
        // For pdf_text action without page_range on large files, reject
        return {
          result: false,
          message: `PDF file (${Math.round(fileSize / 1024 / 1024)}MB) exceeds maximum allowed size (${MAX_PDF_SIZE / 1024 / 1024}MB). For HUGE files (>10MB), use the HUGE File Read tool with 'pdf_text' action and 'page_range' parameter to extract specific pages.`,
        }
      } else if (fileSize > MAX_PDF_SIZE) {
        // For other actions on large PDFs, reject
        return {
          result: false,
          message: `PDF file (${Math.round(fileSize / 1024 / 1024)}MB) exceeds maximum allowed size (${MAX_PDF_SIZE / 1024 / 1024}MB). For HUGE files (>10MB), use the HUGE File Read tool with 'pdf_text' action and 'page_range' parameter to extract specific pages.`,
        }
      } else {
        // For PDF files that pass size checks (under 10MB), continue to token estimation
        // This handles cases like: small PDFs, PDFs with page_range, or metadata actions
      }
      
      // Estimate token count for PDF files
      const estimatedTokens = await estimateFileTokenCount(fullFilePath, true)
      
      // Check if PDF is too small for large file tool (under 20k tokens)
      if (estimatedTokens <= MAX_REGULAR_FILE_TOKENS) {
        return {
          result: false,
          message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) is small enough for regular PDFRead tool. Use the PDFRead tool instead.`,
        }
      }

      // For PDF files, check size limits based on action
      if (action !== 'pdf_text' && action !== 'pdf_metadata' && action !== 'pdf_pages') {
        if (estimatedTokens > MAX_LARGE_FILE_TOKENS) {
          return {
            result: false,
            message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) exceeds maximum allowed size (${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens) for full PDF text extraction. Use pdf_text action with page_range parameter to extract specific pages, or pdf_metadata/pdf_pages for lightweight info.`,
          }
        }
      }
      
      // Check if PDF action is valid
      const pdfActions = ['pdf_text', 'pdf_metadata', 'pdf_pages']
      if (!pdfActions.includes(action)) {
        return {
          result: false,
          message: `PDF files require PDF-specific actions: ${pdfActions.join(', ')}.`,
        }
      }
      
      // For pdf_text action on large PDFs, require page_range parameter
      if (action === 'pdf_text' && estimatedTokens > MAX_LARGE_FILE_TOKENS && !page_range) {
        return {
          result: false,
          message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) exceeds maximum allowed size (${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens) for full text extraction. Use page_range parameter to extract specific pages.`,
        }
      }
      
      // For pdf_text action on very large PDFs (>10MB), require page_range parameter
      if (action === 'pdf_text' && fileSize > MAX_PDF_SIZE && !page_range) {
        return {
          result: false,
          message: `PDF file (${Math.round(fileSize / 1024 / 1024)}MB) exceeds maximum allowed size (${MAX_PDF_SIZE / 1024 / 1024}MB). Use page_range parameter to extract specific pages.`,
        }
      }
      
      // Validate page_range format if provided
      if (action === 'pdf_text' && page_range) {
        try {
          const pages = parsePageRange(page_range)
          if (pages.length === 0) {
            return {
              result: false,
              message: `Invalid page_range format: "${page_range}". Expected format like "1-3", "5", or "1,3,5-7".`,
            }
          }
          // Check for valid page numbers (positive integers)
          for (const page of pages) {
            if (!Number.isInteger(page) || page <= 0) {
              return {
                result: false,
                message: `Invalid page number in page_range: "${page}". Page numbers must be positive integers.`,
              }
            }
          }
          // Limit maximum pages to extract (prevent excessive memory usage)
          const MAX_PAGES_TO_EXTRACT = 50
          if (pages.length > MAX_PAGES_TO_EXTRACT) {
            return {
              result: false,
              message: `Too many pages requested: ${pages.length}. Maximum allowed is ${MAX_PAGES_TO_EXTRACT} pages per extraction.`,
            }
          }
        } catch (error) {
          return {
            result: false,
            message: `Invalid page_range format: "${page_range}". Expected format like "1-3", "5", or "1,3,5-7".`,
          }
        }
      }
    } else {
      // For text files, use token-based classification
      // Estimate token count from file content
      const estimatedTokens = await estimateFileTokenCount(fullFilePath, false)
      
      // Check if file is too small for large file tool (under 20k tokens)
      if (estimatedTokens <= MAX_REGULAR_FILE_TOKENS) {
        return {
          result: false,
          message: `File (estimated ${estimatedTokens.toLocaleString()} tokens) is small enough for regular FileRead tool. Use the View tool instead.`,
        }
      }

      // For read_section action, allow any size file (even over 1M tokens)
      // Only check size limits for summarize and analyze actions
      if (action !== 'read_section') {
        // Check if file is too large even for large file tool (over 1M tokens)
        if (estimatedTokens > MAX_LARGE_FILE_TOKENS) {
          return {
            result: false,
            message: `File (estimated ${estimatedTokens.toLocaleString()} tokens) exceeds maximum allowed size (${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens) for large file analysis. Use read_section action to read specific portions.`,
          }
        }
      }

      // Validate section parameters for read_section action
      if (action === 'read_section') {
        if (!section_start || !section_end) {
          return {
            result: false,
            message: 'Both section_start and section_end are required for read_section action.',
          }
        }
        if (section_start <= 0 || section_end <= 0) {
          return {
            result: false,
            message: 'Section line numbers must be positive integers.',
          }
        }
        if (section_start > section_end) {
          return {
            result: false,
            message: 'section_start must be less than or equal to section_end.',
          }
        }
        if (section_end - section_start > LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK) {
          return {
            result: false,
            message: `Section size (${section_end - section_start} lines) exceeds maximum allowed (${LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK} lines).`,
          }
        }

        // Estimate tokens for requested section
        const sectionTokens = await estimateFileTokenCountForSection(fullFilePath, section_start, section_end);
        
        // Check if section tokens exceed 25% of max context size
        if (sectionTokens > MAX_CONTEXT_SIZE / 4) {
          return {
            result: false,
            message: `Requested section (estimated ${sectionTokens.toLocaleString()} tokens) exceeds maximum context limit of ${Math.floor(MAX_CONTEXT_SIZE / 4).toLocaleString()} tokens (25% of max context). Consider requesting a smaller section.`,
          }
        }
      }
    }

    return { result: true }
  },
  async *call(
    { file_path, action = 'summarize', section_start, section_end, query, max_chars = 5000, page_range },
    { readFileTimestamps },
  ) {
    const fullFilePath = normalizeFilePath(file_path)

    // Record file read for freshness tracking
    recordFileRead(fullFilePath)

    // Emit file read event for system reminders
    emitReminderEvent('file:read', {
      filePath: fullFilePath,
      extension: extname(fullFilePath),
      timestamp: Date.now(),
    })

    // Update read timestamp
    readFileTimestamps[fullFilePath] = Date.now()

    try {
      // Get file info
      const fileCheck = secureFileService.safeGetFileInfo(fullFilePath)
      if (!fileCheck.success) {
        throw new Error(`Failed to get file info: ${fileCheck.error}`)
      }

      const stats = fileCheck.stats!
      const fileSize = stats.size
      const isPDF = fullFilePath.toLowerCase().endsWith('.pdf')

      // Read file content based on action
      switch (action) {
        case 'summarize':
          yield* await handleSummarize(fullFilePath, fileSize, max_chars)
          break
        
        case 'analyze':
          yield* await handleAnalyze(fullFilePath, fileSize, query || '', max_chars)
          break
        
        case 'read_section':
          if (!section_start || !section_end) {
            throw new Error('section_start and section_end are required for read_section action')
          }
          yield* await handleReadSection(fullFilePath, section_start, section_end)
          break
        
        case 'pdf_text':
          yield* await handlePDFText(fullFilePath, page_range, max_chars)
          break
        
        case 'pdf_metadata':
          yield* await handlePDFMetadata(fullFilePath)
          break
        
        case 'pdf_pages':
          yield* await handlePDFPages(fullFilePath)
          break
      }
    } catch (error) {
      logError(error)
      
      yield {
        type: 'result' as const,
        data: {
          type: 'error' as const,
          data: {
            message: error instanceof Error ? error.message : 'Unknown error reading large file',
          },
        },
        resultForAssistant: this.renderResultForAssistant({
          type: 'error',
          data: {
            message: error instanceof Error ? error.message : 'Unknown error reading large file',
          },
        }),
      }
    }
  },
  
 renderResultForAssistant(data) {
    return pRenderResultForAssistant(data)
  },
} satisfies Tool<
  typeof inputSchema,
  | {
      type: 'summary'
      data: {
        fileSize: number
        totalLines: number
        summary: string
        keyPoints: string[]
      }
    }
  | {
      type: 'analysis'
      data: {
        fileSize: number
        analysis: string
        recommendations: string[]
      }
    }
  | {
      type: 'section'
      data: {
        filePath: string
        content: string
        startLine: number
        endLine: number
        numLines: number
        totalLines: number
      }
    }
  | {
      type: 'pdf_text'
      data: {
        text: string
        pages: number
        chars: number
        truncated: boolean
      }
    }
  | {
      type: 'pdf_metadata'
      data: {
        title: string | null
        author: string | null
        pages: number
        pdfFormatVersion: string | null
        info: Record<string, any>
      }
    }
  | {
      type: 'pdf_pages'
      data: {
        totalPages: number
        pageDetails: any[]
      }
    }
  | {
      type: 'error'
      data: {
        message: string
      }
    }
>

// Helper function to get file extension
function extname(filePath: string): string {
  return path.extname(filePath)
}

// Helper function to estimate token count from text
function estimateTokenCount(text: string): number {
  if (!text || text.length < MIN_CHARS_FOR_TOKEN_ESTIMATION) {
    return Math.ceil(text.length * TOKEN_ESTIMATION_RATIO)
  }
  
  // Simple token estimation based on characters
  // For English text, average is about 0.75 tokens per character
  // This is a rough estimate - actual tokenization depends on the model
  const estimatedTokens = Math.ceil(text.length * TOKEN_ESTIMATION_RATIO)
  return estimatedTokens
}

// Helper function to estimate token count for a specific section of a file
async function estimateFileTokenCountForSection(filePath: string, sectionStart: number, sectionEnd: number): Promise<number> {
  try {
    // For PDF files, estimate based on pages
    if (filePath.toLowerCase().endsWith('.pdf')) {
      // For PDF files, we need to extract page info first
      const pdfParseModule = await import('pdf-parse')
      const { PDFParse } = pdfParseModule
      
      const fileReadResult = secureFileService.safeReadFile(filePath, {
        encoding: 'buffer' as BufferEncoding,
        maxFileSize: MAX_PDF_SIZE,
        allowedExtensions: ['.pdf'],
        checkFileExtension: true
      })
      
      if (!fileReadResult.success) {
        return 0
      }
      
      const pdfBuffer = fileReadResult.content as Buffer
      const parser = new PDFParse({ data: pdfBuffer })
      const result = await parser.getInfo()
      await parser.destroy()
      
      const totalPages = result.total || 0
      const estimatedTokensPerPage = 1000 // Rough estimate for PDF pages
      const estimatedSectionPages = Math.min(sectionEnd - sectionStart + 1, totalPages)
      return estimatedSectionPages * estimatedTokensPerPage
    } else {
      // For text files, read the specific section
      const { content } = readTextContent(
        filePath,
        sectionStart,
        sectionEnd - sectionStart + 1
      )
      return estimateTokenCount(content)
    }
  } catch (error) {
    logError(error)
    return 0
  }
}

// Helper function to estimate token count from file content
async function estimateFileTokenCount(filePath: string, isPDF: boolean = false): Promise<number> {
  try {
    if (isPDF) {
      // For PDF files, we need to extract text first
      const pdfParseModule = await import('pdf-parse')
      const { PDFParse } = pdfParseModule
      
      const fileReadResult = secureFileService.safeReadFile(filePath, {
        encoding: 'buffer' as BufferEncoding,
        maxFileSize: MAX_PDF_SIZE,
        allowedExtensions: ['.pdf'],
        checkFileExtension: true
      })
      
      if (!fileReadResult.success) {
        return 0
      }
      
      const pdfBuffer = fileReadResult.content as Buffer
      const parser = new PDFParse({ data: pdfBuffer })
      const result = await parser.getText() // Sample first 10k chars
      await parser.destroy()
      
      const text = result.text || ''
      if (text.trim() === '') {
        // If text extraction fails, estimate based on file size
        // Rough estimate: 1 token per 4 characters for PDFs
        const estimatedTokens = Math.ceil(pdfBuffer.length / 4)
        return estimatedTokens
      }
      
      return estimateTokenCount(text)
    } else {
      // For text files, read a sample to estimate
      const { content } = readTextContent(
        filePath,
        0,
        Math.min(1000, LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK)
      )
      
      return estimateTokenCount(content)
    }
  } catch (error) {
    console.error(`🔥🔥 FATAL ERROR in estimateFileTokenCount for ${filePath}:`);
    console.error(error); // 打印完整的错误对象，包括堆栈跟踪 (stack trace)
    logError(error)
    return 0
  }
}


async function *handleSummarize(filePath: string, fileSize: number, maxChars: number) {
  // Read sample content from beginning, middle, and end of file
  const sampleContent = await readFileSamples(filePath, maxChars)
  
  // Call AI to generate summary
  const summary = await callAIForSummary(sampleContent, filePath, fileSize)
  
  yield {
    type: 'result' as const,
    data: {
      type: 'summary' as const,
      data: {
        fileSize,
        totalLines: await getTotalLines(filePath),
        summary: summary.summary,
        keyPoints: summary.keyPoints,
      },
    },
    resultForAssistant: pRenderResultForAssistant({
      type: 'summary',
      data: {
        fileSize,
        totalLines: await getTotalLines(filePath),
        summary: summary.summary,
        keyPoints: summary.keyPoints,
      },
    }),
  }
}
async function *handleAnalyze(filePath: string, fileSize: number, query: string, maxChars: number) {
  // Read relevant content based on query
  const content = await readRelevantContent(filePath, query, maxChars)
  
  // Call AI for analysis
  const analysis = await callAIForAnalysis(content, filePath, fileSize, query)
  
  yield {
    type: 'result' as const,
    data: {
      type: 'analysis' as const,
      data: {
        fileSize,
        analysis: analysis.analysis,
        recommendations: analysis.recommendations,
      },
    },
    resultForAssistant: pRenderResultForAssistant({
      type: 'analysis',
      data: {
        fileSize,
        analysis: analysis.analysis,
        recommendations: analysis.recommendations,
      },
    }),
  }
}
async function *handleReadSection(filePath: string, startLine: number, endLine: number) {
  // Read specific section
  const { content, lineCount, totalLines } = readTextContent(
    filePath,
    startLine - 1, // Convert to 0-based index
    endLine - startLine + 1
  )
  
  yield {
    type: 'result' as const,
    data: {
      type: 'section' as const,
      data: {
        filePath,
        content,
        startLine,
        endLine,
        numLines: lineCount,
        totalLines,
      },
    },
    resultForAssistant: pRenderResultForAssistant({
      type: 'section',
      data: {
        filePath,
        content,
        startLine,
        endLine,
        numLines: lineCount,
        totalLines,
      },
    }),
  }
}
async function readFileSamples(filePath: string, maxChars: number): Promise<string> {
  const totalLines = await getTotalLines(filePath)
  const samples: string[] = []
  
  // Sample from beginning (first 20% of lines)
  const startLines = Math.min(Math.floor(totalLines * 0.2), LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK)
  const startContent = readTextContent(filePath, 0, startLines).content
  samples.push(`=== BEGINNING OF FILE (first ${startLines} lines) ===\n${startContent}`)
  
  // Sample from middle (20% around midpoint)
  const midStart = Math.floor(totalLines * 0.4)
  const midLines = Math.min(Math.floor(totalLines * 0.2), LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK)
  const midContent = readTextContent(filePath, midStart, midLines).content
  samples.push(`=== MIDDLE OF FILE (lines ${midStart + 1}-${midStart + midLines}) ===\n${midContent}`)
  
  // Sample from end (last 20% of lines)
  const endStart = Math.max(0, totalLines - Math.floor(totalLines * 0.2))
  const endLines = totalLines - endStart
  const endContent = readTextContent(filePath, endStart, endLines).content
  samples.push(`=== END OF FILE (last ${endLines} lines) ===\n${endContent}`)
  
  const combined = samples.join('\n\n')
  
  // Truncate if too long
  if (combined.length > maxChars) {
    return combined.substring(0, maxChars) + '\n\n[Content truncated due to size limits]'
  }
  
  return combined
}
async function readRelevantContent(filePath: string, query: string, maxChars: number): Promise<string> {
  // Simple implementation: read beginning of file
  // In a more advanced version, this could search for relevant sections
  const { content } = readTextContent(
    filePath,
    0,
    LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK
  )
  
  if (content.length > maxChars) {
    return content.substring(0, maxChars) + '\n\n[Content truncated due to size limits]'
  }
  
  return content
}
async function callAIForSummary(content: string, filePath: string, fileSize: number): Promise<{
  summary: string
  keyPoints: string[]
}> {
  // This is a placeholder - in real implementation, this would call an AI service
  // For now, return a simple summary
  const fileName = filePath.split('/').pop() || 'file'
  const fileExt = extname(filePath).slice(1) || 'unknown'
  
  return {
    summary: `This is a ${fileExt} file named "${fileName}" with size ${Math.round(fileSize / 1024)}KB. The content appears to be ${content.length > 1000 ? 'substantial' : 'moderate'} in length.`,
    keyPoints: [
      `File type: ${fileExt}`,
      `File size: ${Math.round(fileSize / 1024)}KB`,
      `Content length: ${content.length} characters`,
      `Sample extracted from beginning, middle, and end of file`,
    ]
  }
}
async function callAIForAnalysis(content: string, filePath: string, fileSize: number, query: string): Promise<{
  analysis: string
  recommendations: string[]
}> {
  // This is a placeholder - in real implementation, this would call an AI service
  const fileName = filePath.split('/').pop() || 'file'
  
  return {
    analysis: `Analysis of "${fileName}" (${Math.round(fileSize / 1024)}KB) based on query: "${query}". The file contains code/text that appears to be structured.`,
    recommendations: [
      'Consider using the read_section action to examine specific parts',
      'Use the summarize action for a high-level overview',
      'Check file encoding if content appears garbled',
    ]
  }
}
async function getTotalLines(filePath: string): Promise<number> {
  try {
    // Read a large chunk to count lines efficiently
    const { totalLines } = readTextContent(filePath, 0, LARGE_FILE_CONFIG.MAX_TOTAL_LINES)
    return totalLines
  } catch (error) {
    logError(error)
    return 0
  }
}
async function *handlePDFText(filePath: string, page_range: string | undefined = undefined, maxChars: number) {
  try {
    // Dynamically import pdf-parse
    const pdfParseModule = await import('pdf-parse')
    const { PDFParse } = pdfParseModule

    // Use secure file service to read the PDF file
    const fileReadResult = secureFileService.safeReadFile(filePath, {
      encoding: 'buffer' as BufferEncoding,
      maxFileSize: MAX_PDF_SIZE,
      allowedExtensions: ['.pdf'],
      checkFileExtension: true
    })
    
    if (!fileReadResult.success) {
      throw new Error(`Failed to read PDF file: ${fileReadResult.error}`)
    }

    const pdfBuffer = fileReadResult.content as Buffer
    
    // Create PDFParse instance with buffer data
    const parser = new PDFParse({ data: pdfBuffer })
    
    // Parse page range if provided
    let parseOptions: any = { max: maxChars }
    if (page_range && typeof page_range === 'string' && page_range.trim() !== '') {
      const pages = parsePageRange(page_range)
      if (pages.length > 0) {
        parseOptions.partial = pages
      }
    }
    
    const result = await parser.getText(parseOptions)
    await parser.destroy()

    const text = result.text || ''
    const truncated = text.length >= maxChars
    const extractedText = truncated ? text.substring(0, maxChars) : text

    yield {
      type: 'result' as const,
      data: {
        type: 'pdf_text' as const,
        data: {
          text: extractedText,
          pages: result.total || 0,
          chars: extractedText.length,
          truncated,
        },
      },
      resultForAssistant: pRenderResultForAssistant({
        type: 'pdf_text',
        data: {
          text: extractedText,
          pages: result.total || 0,
          chars: extractedText.length,
          truncated,
        },
      }),
    }
  } catch (error) {
    throw error
  }
}
async function *handlePDFMetadata(filePath: string) {
  try {
    const pdfParseModule = await import('pdf-parse')
    const { PDFParse } = pdfParseModule

    const fileReadResult = secureFileService.safeReadFile(filePath, {
      encoding: 'buffer' as BufferEncoding,
      maxFileSize: MAX_PDF_SIZE,
      allowedExtensions: ['.pdf'],
      checkFileExtension: true
    })
    
    if (!fileReadResult.success) {
      throw new Error(`Failed to read PDF file: ${fileReadResult.error}`)
    }

    const pdfBuffer = fileReadResult.content as Buffer
    const parser = new PDFParse({ data: pdfBuffer })
    const result = await parser.getInfo()
    await parser.destroy()

    yield {
      type: 'result' as const,
      data: {
        type: 'pdf_metadata' as const,
        data: {
          title: result.info?.Title || null,
          author: result.info?.Author || null,
          pages: result.total || 0,
          pdfFormatVersion: result.info?.PDFFormatVersion || null,
          info: result.info || {},
        },
      },
      resultForAssistant: pRenderResultForAssistant({
        type: 'pdf_metadata',
        data: {
          title: result.info?.Title || null,
          author: result.info?.Author || null,
          pages: result.total || 0,
          pdfFormatVersion: result.info?.PDFFormatVersion || null,
          info: result.info || {},
        },
      }),
    }
  } catch (error) {
    throw error
  }
}
async function *handlePDFPages(filePath: string) {
  try {
    const pdfParseModule = await import('pdf-parse')
    const { PDFParse } = pdfParseModule

    const fileReadResult = secureFileService.safeReadFile(filePath, {
      encoding: 'buffer' as BufferEncoding,
      maxFileSize: MAX_PDF_SIZE,
      allowedExtensions: ['.pdf'],
      checkFileExtension: true
    })
    
    if (!fileReadResult.success) {
      throw new Error(`Failed to read PDF file: ${fileReadResult.error}`)
    }

    const pdfBuffer = fileReadResult.content as Buffer
    const parser = new PDFParse({ data: pdfBuffer })
    const result = await parser.getInfo()
    await parser.destroy()

    yield {
      type: 'result' as const,
      data: {
        type: 'pdf_pages' as const,
        data: {
          totalPages: result.total || 0,
          pageDetails: [], // Could be enhanced to extract per-page text
        },
      },
      resultForAssistant: pRenderResultForAssistant({
        type: 'pdf_pages',
        data: {
          totalPages: result.total || 0,
          pageDetails: [],
        },
      }),
    }
  } catch (error) {
    throw error
  }
}
function parsePageRange(pageRange: string): number[] {
  const pages: number[] = []
  
  const parts = pageRange.split(',')
  for (const part of parts) {
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(Number)
      for (let i = start; i <= end; i++) {
        pages.push(i)
      }
    } else {
      pages.push(Number(part))
    }
  }
  
  return pages
}



function pRenderResultForAssistant(data) {
    switch (data.type) {
      case 'summary':
        return `Large File Summary (${data.data.fileSize} bytes, ${data.data.totalLines} lines):
AI Summary: ${data.data.summary}
${data.data.keyPoints && data.data.keyPoints.length > 0 ? `Key Points:\n${data.data.keyPoints.map(point => `• ${point}`).join('\n')}` : ''}`
      case 'analysis':
        return `Large File Analysis (${data.data.fileSize} bytes):
AI Analysis: ${data.data.analysis}
${data.data.recommendations && data.data.recommendations.length > 0 ? `Recommendations:\n${data.data.recommendations.map(rec => `• ${rec}`).join('\n')}` : ''}`
      case 'section':
        return `Large File Section (Lines ${data.data.startLine}-${data.data.endLine}):
${data.data.content}
Showing ${data.data.numLines} of ${data.data.totalLines} total lines`
      case 'pdf_text':
        return `Large PDF Text Extraction (${data.data.pages} pages, ${data.data.chars} characters):
${data.data.text}
${data.data.truncated ? `(Text truncated to ${data.data.chars} characters)` : ''}`
      case 'pdf_metadata':
        return `Large PDF Metadata:
- Title: ${data.data.title || '(No title)'}
- Author: ${data.data.author || '(No author)'}
- Pages: ${data.data.pages}
- PDF Version: ${data.data.pdfFormatVersion || '(Unknown)'}
${data.data.info && Object.keys(data.data.info).length > 0 ? `- Additional Info: ${JSON.stringify(data.data.info, null, 2)}` : ''}`
      case 'pdf_pages':
        return `Large PDF Pages Info:
- Total Pages: ${data.data.totalPages}
${data.data.pageDetails && data.data.pageDetails.length > 0 ? `- Page Details: ${JSON.stringify(data.data.pageDetails, null, 2)}` : ''}`
      case 'error':
        return `Large File Error: ${data.data.message}`
  }
}