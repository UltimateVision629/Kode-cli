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
import { DESCRIPTION, PROMPT } from './prompt'

const MAX_OUTPUT_SIZE = LARGE_FILE_CONFIG.MAX_LARGE_FILE_SIZE
const MAX_REGULAR_FILE_SIZE = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_SIZE
const MAX_PDF_SIZE = 10 * 1024 * 1024 // 10MB max PDF file size

// Token-based thresholds
const MAX_REGULAR_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_TOKENS // 20k tokens
const MAX_LARGE_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_LARGE_FILE_TOKENS // 100k tokens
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
                <Text color={getTheme().primaryText}>AI Summary:</Text>
                <Text>{data.summary}</Text>
                {data.keyPoints && data.keyPoints.length > 0 && (
                  <>
                    <Text color={getTheme().primaryText}>Key Points:</Text>
                    {data.keyPoints.map((point, i) => (
                      <Text key={i}>• {point}</Text>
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
                <Text color={getTheme().primaryText}>AI Analysis:</Text>
                <Text>{data.analysis}</Text>
                {data.recommendations && data.recommendations.length > 0 && (
                  <>
                    <Text color={getTheme().primaryText}>Recommendations:</Text>
                    {data.recommendations.map((rec, i) => (
                      <Text key={i}>• {rec}</Text>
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
  async validateInput({ file_path, action, section_start, section_end }) {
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
      if (fileSize > MAX_PDF_SIZE) {
        return {
          result: false,
          message: `PDF file (${Math.round(fileSize / 1024 / 1024)}MB) exceeds maximum allowed size (${MAX_PDF_SIZE / 1024 / 1024}MB).`,
        }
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
      // For pdf_text action with page_range, allow larger files (partial extraction)
      // For pdf_metadata and pdf_pages actions, also allow larger files (they only read metadata)
      if (action === 'pdf_text' && page_range) {
        // Allow partial extraction even for very large PDFs
        // Size limit is handled by MAX_PDF_SIZE (10MB)
      } else if (action === 'pdf_metadata' || action === 'pdf_pages') {
        // Metadata and page info actions are lightweight, allow for large files
        // Size limit is handled by MAX_PDF_SIZE (10MB)
      } else if (estimatedTokens > MAX_LARGE_FILE_TOKENS) {
        return {
          result: false,
          message: `PDF file (estimated ${estimatedTokens.toLocaleString()} tokens) exceeds maximum allowed size (${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens) for full PDF text extraction. Use pdf_text action with page_range parameter to extract specific pages, or pdf_metadata/pdf_pages for lightweight info.`,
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
          yield* await this.handleSummarize(fullFilePath, fileSize, max_chars)
          break
        
        case 'analyze':
          yield* await this.handleAnalyze(fullFilePath, fileSize, query || '', max_chars)
          break
        
        case 'read_section':
          if (!section_start || !section_end) {
            throw new Error('section_start and section_end are required for read_section action')
          }
          yield* await this.handleReadSection(fullFilePath, section_start, section_end)
          break
        
        case 'pdf_text':
          yield* await this.handlePDFText(fullFilePath, page_range, max_chars)
          break
        
        case 'pdf_metadata':
          yield* await this.handlePDFMetadata(fullFilePath)
          break
        
        case 'pdf_pages':
          yield* await this.handlePDFPages(fullFilePath)
          break
      }
    } catch (error) {
      logError(error)
      
      yield {
        type: 'result',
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
  async *handleSummarize(filePath: string, fileSize: number, maxChars: number) {
    // Read sample content from beginning, middle, and end of file
    const sampleContent = await this.readFileSamples(filePath, maxChars)
    
    // Call AI to generate summary
    const summary = await this.callAIForSummary(sampleContent, filePath, fileSize)
    
    yield {
      type: 'result',
      data: {
        type: 'summary' as const,
        data: {
          fileSize,
          totalLines: await this.getTotalLines(filePath),
          summary: summary.summary,
          keyPoints: summary.keyPoints,
        },
      },
      resultForAssistant: this.renderResultForAssistant({
        type: 'summary',
        data: {
          fileSize,
          totalLines: await this.getTotalLines(filePath),
          summary: summary.summary,
          keyPoints: summary.keyPoints,
        },
      }),
    }
  },
  async *handleAnalyze(filePath: string, fileSize: number, query: string, maxChars: number) {
    // Read relevant content based on query
    const content = await this.readRelevantContent(filePath, query, maxChars)
    
    // Call AI for analysis
    const analysis = await this.callAIForAnalysis(content, filePath, fileSize, query)
    
    yield {
      type: 'result',
      data: {
        type: 'analysis' as const,
        data: {
          fileSize,
          analysis: analysis.analysis,
          recommendations: analysis.recommendations,
        },
      },
      resultForAssistant: this.renderResultForAssistant({
        type: 'analysis',
        data: {
          fileSize,
          analysis: analysis.analysis,
          recommendations: analysis.recommendations,
        },
      }),
    }
  },
  async *handleReadSection(filePath: string, startLine: number, endLine: number) {
    // Read specific section
    const { content, lineCount, totalLines } = readTextContent(
      filePath,
      startLine - 1, // Convert to 0-based index
      endLine - startLine + 1
    )
    
    yield {
      type: 'result',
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
      resultForAssistant: this.renderResultForAssistant({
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
  },
  async readFileSamples(filePath: string, maxChars: number): Promise<string> {
    const totalLines = await this.getTotalLines(filePath)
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
  },
  async readRelevantContent(filePath: string, query: string, maxChars: number): Promise<string> {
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
  },
  async callAIForSummary(content: string, filePath: string, fileSize: number): Promise<{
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
  },
  async callAIForAnalysis(content: string, filePath: string, fileSize: number, query: string): Promise<{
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
  },
  async getTotalLines(filePath: string): Promise<number> {
    try {
      // Read a large chunk to count lines efficiently
      const { totalLines } = readTextContent(filePath, 0, LARGE_FILE_CONFIG.MAX_TOTAL_LINES)
      return totalLines
    } catch (error) {
      logError(error)
      return 0
    }
  },
  async *handlePDFText(filePath: string, pageRange: string | undefined, maxChars: number) {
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
      if (pageRange) {
        const pages = this.parsePageRange(pageRange)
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
        type: 'result',
        data: {
          type: 'pdf_text' as const,
          data: {
            text: extractedText,
            pages: result.total || 0,
            chars: extractedText.length,
            truncated,
          },
        },
        resultForAssistant: this.renderResultForAssistant({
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
  },
  async *handlePDFMetadata(filePath: string) {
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
        type: 'result',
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
        resultForAssistant: this.renderResultForAssistant({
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
  },
  async *handlePDFPages(filePath: string) {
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
        type: 'result',
        data: {
          type: 'pdf_pages' as const,
          data: {
            totalPages: result.total || 0,
            pageDetails: [], // Could be enhanced to extract per-page text
          },
        },
        resultForAssistant: this.renderResultForAssistant({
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
  },
  parsePageRange(pageRange: string): number[] {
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
  },
  renderResultForAssistant(data) {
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
      const result = await parser.getText({ max: 10000 }) // Sample first 10k chars
      await parser.destroy()
      
      return estimateTokenCount(result.text || '')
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
    logError(error)
    return 0
  }
}