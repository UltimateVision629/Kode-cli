import { Box, Text } from 'ink'
import * as React from 'react'
import { z } from 'zod'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { HighlightedCode } from '@components/HighlightedCode'
import type { Tool } from '@tool'
import { getCwd } from '@utils/state'
import { normalizeFilePath } from '@utils/file'
import { logError } from '@utils/log'
import { getTheme } from '@utils/theme'
import { emitReminderEvent } from '@services/systemReminder'
import { recordFileRead } from '@services/fileFreshness'
import { DESCRIPTION, PROMPT } from './prompt'
import { hasReadPermission } from '@utils/permissions/filesystem'
import { secureFileService } from '@utils/secureFile'
import { LARGE_FILE_CONFIG } from '@constants/config'

const MAX_OUTPUT_SIZE = 0.5 * 1024 * 1024 // 0.5MB in bytes for PDF text extraction
const MAX_PDF_SIZE = 10 * 1024 * 1024 // 10MB max PDF file size

// Token-based thresholds
const MAX_REGULAR_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_TOKENS // 20k tokens
const MAX_LARGE_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_LARGE_FILE_TOKENS // 100k tokens
const TOKEN_ESTIMATION_RATIO = LARGE_FILE_CONFIG.TOKEN_ESTIMATION_RATIO
const MIN_CHARS_FOR_TOKEN_ESTIMATION = LARGE_FILE_CONFIG.MIN_CHARS_FOR_TOKEN_ESTIMATION

const inputSchema = z.strictObject({
  file_path: z.string().describe('The absolute path to the PDF file to read'),
  extract_mode: z.enum(['text', 'metadata', 'pages']).optional().default('text').describe(
    'What to extract from the PDF: "text" for full text, "metadata" for document info, "pages" for page count and info'
  ),
  page_range: z.string().optional().describe(
    'Page range to extract (e.g., "1-3", "5", "1,3,5-7")'
  ),
  max_chars: z.number().optional().describe(
    'Maximum characters to extract (for large PDFs)'
  ),
})

export const PDFTool = {
  name: 'PDFRead',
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
    return true // PDF reading is read-only, safe for concurrent execution
  },
  userFacingName() {
    return 'PDF Read'
  },
  async isEnabled() {
    try {
      // Check if pdf-parse is available
      await import('pdf-parse')
      return true
    } catch {
      return false
    }
  },
  needsPermissions({ file_path }) {
    return !hasReadPermission(file_path || getCwd())
  },
  renderToolUseMessage(input, { verbose }) {
    const { file_path, ...rest } = input
    const entries = [
      ['file_path', verbose ? file_path : relative(getCwd(), file_path)],
      ...Object.entries(rest),
    ]
    return entries
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join(', ')
  },
  renderToolResultMessage(output) {
    const { type, data } = output
    
    switch (type) {
      case 'text':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>PDF Text Extraction ({data.pages} pages, {data.chars} chars)</Text>
                <HighlightedCode
                  code={data.text}
                  language="text"
                />
                {data.truncated && (
                  <Text color={getTheme().secondaryText}>
                    ... (text truncated, {data.chars} characters shown)
                  </Text>
                )}
              </Box>
            </Box>
          </Box>
        )
      case 'metadata':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>PDF Metadata</Text>
                <Text>Title: {data.title || '(No title)'}</Text>
                <Text>Author: {data.author || '(No author)'}</Text>
                <Text>Pages: {data.pages}</Text>
                <Text>Version: {data.pdfFormatVersion || '(Unknown)'}</Text>
                {data.info && Object.keys(data.info).length > 0 && (
                  <Text>Additional Info: {JSON.stringify(data.info, null, 2)}</Text>
                )}
              </Box>
            </Box>
          </Box>
        )
      case 'pages':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Box flexDirection="column">
                <Text>PDF Pages Info</Text>
                <Text>Total Pages: {data.totalPages}</Text>
                {data.pageDetails && data.pageDetails.length > 0 && (
                  <>
                    <Text>Page Details:</Text>
                    {data.pageDetails.map((page) => (
                      <Text key={page.pageNumber}>
                        Page {page.pageNumber}: {page.chars} chars
                      </Text>
                    ))}
                  </>
                )}
              </Box>
            </Box>
          </Box>
        )
      case 'error':
        return (
          <Box justifyContent="space-between" overflowX="hidden" width="100%">
            <Box flexDirection="row">
              <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
              <Text color="red">PDF Error: {data.message}</Text>
            </Box>
          </Box>
        )
    }
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  async validateInput({ file_path }) {
    const fullFilePath = normalizeFilePath(file_path)

    // Use secure file service to check if file exists and get file info
    const fileCheck = secureFileService.safeGetFileInfo(fullFilePath)
    if (!fileCheck.success) {
      return {
        result: false,
        message: 'PDF file does not exist or cannot be accessed.',
      }
    }

    const stats = fileCheck.stats!
    const fileSize = stats.size

    // Check if file is a PDF
    if (!file_path.toLowerCase().endsWith('.pdf')) {
      return {
        result: false,
        message: 'File is not a PDF. Please provide a .pdf file.',
      }
    }

    // Check file size
    if (fileSize > MAX_PDF_SIZE) {
      return {
        result: false,
        message: `PDF file (${Math.round(fileSize / 1024 / 1024)}MB) exceeds maximum allowed size (${MAX_PDF_SIZE / 1024 / 1024}MB). For HUGE files (>10MB), use the HUGE File Read tool with 'pdf_text' action and 'page_range' parameter to extract specific pages.`,
      }
    }

    // Estimate token count for PDF files
    const estimatedTokens = await estimatePDFTokenCount(fullFilePath)
    
    // Check if PDF is too large for regular PDF tool (over 20k tokens)
    if (estimatedTokens > MAX_REGULAR_FILE_TOKENS) {
      // Check if PDF is too large even for large file tool (over 100k tokens)
      if (estimatedTokens > MAX_LARGE_FILE_TOKENS) {
        return {
          result: false,
          message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) exceeds maximum allowed size (${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens) for large file reading.`,
        }
      }
      
      return {
        result: false,
        message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) is too large for regular PDFRead tool. Use the LargeFileRead tool with pdf_text, pdf_metadata, or pdf_pages actions instead.`,
      }
    }

    return { result: true }
  },
  async *call(
    { file_path, extract_mode = 'text', page_range, max_chars = 10000 },
    { readFileTimestamps },
  ) {
    const fullFilePath = normalizeFilePath(file_path)

    // Record file read for freshness tracking
    recordFileRead(fullFilePath)

    // Emit file read event for system reminders
    emitReminderEvent('file:read', {
      filePath: fullFilePath,
      extension: '.pdf',
      timestamp: Date.now(),
    })

    // Update read timestamp
    readFileTimestamps[fullFilePath] = Date.now()

    try {
      // Dynamically import pdf-parse
      const pdfParseModule = await import('pdf-parse')
      // pdf-parse v2: PDFParse is a class that needs to be instantiated
      const { PDFParse } = pdfParseModule

      // Use secure file service to read the PDF file
      const fileReadResult = secureFileService.safeReadFile(fullFilePath, {
        encoding: 'buffer' as BufferEncoding,
        maxFileSize: MAX_PDF_SIZE,
        allowedExtensions: ['.pdf'],
        checkFileExtension: true
      })
      
      if (!fileReadResult.success) {
        throw new Error(`Failed to read PDF file: ${fileReadResult.error}`)
      }

      const pdfBuffer = fileReadResult.content as Buffer

      // Parse PDF based on extract mode
      switch (extract_mode) {
        case 'text': {
          // Create PDFParse instance with buffer data
          const parser = new PDFParse({ data: pdfBuffer })
          
          // Parse page range if provided
          let parseOptions: any = { max: max_chars }
          if (page_range) {
            const pages = parsePageRange(page_range)
            if (pages.length > 0) {
              parseOptions.partial = pages
            }
          }
          
          const result = await parser.getText(parseOptions)
          await parser.destroy()

          const text = result.text || ''
          const truncated = text.length >= max_chars
          const extractedText = truncated ? text.substring(0, max_chars) : text

          yield {
            type: 'result',
            data: {
              type: 'text' as const,
              data: {
                text: extractedText,
                pages: result.total || 0,
                chars: extractedText.length,
                truncated,
              },
            },
            resultForAssistant: this.renderResultForAssistant({
              type: 'text',
              data: {
                text: extractedText,
                pages: result.total || 0,
                chars: extractedText.length,
                truncated,
              },
            }),
          }
          break
        }

        case 'metadata': {
          const parser = new PDFParse({ data: pdfBuffer })
          const result = await parser.getInfo()
          await parser.destroy()

          yield {
            type: 'result',
            data: {
              type: 'metadata' as const,
              data: {
                title: result.info?.Title || null,
                author: result.info?.Author || null,
                pages: result.total || 0,
                pdfFormatVersion: result.info?.PDFFormatVersion || null,
                info: result.info || {},
              },
            },
            resultForAssistant: this.renderResultForAssistant({
              type: 'metadata',
              data: {
                title: result.info?.Title || null,
                author: result.info?.Author || null,
                pages: result.total || 0,
                pdfFormatVersion: result.info?.PDFFormatVersion || null,
                info: result.info || {},
              },
            }),
          }
          break
        }

        case 'pages': {
          const parser = new PDFParse({ data: pdfBuffer })
          const result = await parser.getInfo()
          await parser.destroy()

          // For pages mode, we could extract per-page info if needed
          // For now, just return basic page info
          yield {
            type: 'result',
            data: {
              type: 'pages' as const,
              data: {
                totalPages: result.total || 0,
                pageDetails: [], // Could be enhanced to extract per-page text
              },
            },
            resultForAssistant: this.renderResultForAssistant({
              type: 'pages',
              data: {
                totalPages: result.total || 0,
                pageDetails: [],
              },
            }),
          }
          break
        }
      }
    } catch (error) {
      logError(error)
      
      yield {
        type: 'result',
        data: {
          type: 'error' as const,
          data: {
            message: error instanceof Error ? error.message : 'Unknown error reading PDF',
          },
        },
        resultForAssistant: this.renderResultForAssistant({
          type: 'error',
          data: {
            message: error instanceof Error ? error.message : 'Unknown error reading PDF',
          },
        }),
      }
    }
  },
  renderResultForAssistant(data) {
    switch (data.type) {
      case 'text':
        return `PDF Text Extraction (${data.data.pages} pages, ${data.data.chars} characters):
${data.data.text}
${data.data.truncated ? `(Text truncated to ${data.data.chars} characters)` : ''}`
      case 'metadata':
        return `PDF Metadata:
- Title: ${data.data.title || '(No title)'}
- Author: ${data.data.author || '(No author)'}
- Pages: ${data.data.pages}
- PDF Version: ${data.data.pdfFormatVersion || '(Unknown)'}
${data.data.info && Object.keys(data.data.info).length > 0 ? `- Additional Info: ${JSON.stringify(data.data.info, null, 2)}` : ''}`
      case 'pages':
        return `PDF Pages Info:
- Total Pages: ${data.data.totalPages}
${data.data.pageDetails && data.data.pageDetails.length > 0 ? `- Page Details: ${JSON.stringify(data.data.pageDetails, null, 2)}` : ''}`
      case 'error':
        return `PDF Error: ${data.data.message}`
    }
  },
} satisfies Tool<
  typeof inputSchema,
  | {
      type: 'text'
      data: {
        text: string
        pages: number
        chars: number
        truncated: boolean
      }
    }
  | {
      type: 'metadata'
      data: {
        title: string | null
        author: string | null
        pages: number
        pdfFormatVersion: string | null
        info: Record<string, any>
      }
    }
  | {
      type: 'pages'
      data: {
        totalPages: number
        pageDetails: Array<{ pageNumber: number; chars: number }>
      }
    }
  | {
      type: 'error'
      data: {
        message: string
      }
    }
>

// Helper function to parse page range for pdf-parse v2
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

// Helper function to get relative path
function relative(base: string, target: string) {
  const path = require('node:path')
  return path.relative(base, target)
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

// Helper function to estimate token count from PDF file content
async function estimatePDFTokenCount(filePath: string): Promise<number> {
  try {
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
    const result = await parser.getText({ max: 10000 } as any) // Sample first 10k chars
    await parser.destroy()
    
    return estimateTokenCount(result.text || '')
  } catch (error) {
    logError(error)
    return 0
  }
}