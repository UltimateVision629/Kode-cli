import { LARGE_FILE_CONFIG } from '@constants/config'

const MAX_LARGE_FILE_SIZE_MB = LARGE_FILE_CONFIG.MAX_LARGE_FILE_SIZE / 1024 / 1024
const MAX_REGULAR_FILE_SIZE_KB = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_SIZE / 1024

// Token-based thresholds
const MAX_REGULAR_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_REGULAR_FILE_TOKENS
const MAX_LARGE_FILE_TOKENS = LARGE_FILE_CONFIG.MAX_LARGE_FILE_TOKENS

export const DESCRIPTION = `A specialized tool for reading and analyzing large files that are too big for the regular FileRead tool. This tool can:
1. Generate AI-powered summaries of large files
2. Perform AI analysis on file content with specific queries
3. Read specific sections of large files efficiently
4. Extract text and metadata from PDF files

Key features:
- Uses token-based classification (not file size)
- Handles files with ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} to ${MAX_LARGE_FILE_TOKENS.toLocaleString()} estimated tokens
- Uses intelligent sampling for efficient analysis
- Provides AI-generated insights and summaries
- Allows targeted section reading to avoid memory issues
- Supports PDF file text extraction and metadata reading

Use this tool when:
- Regular FileRead tool reports file is too large (over ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} tokens)
- You need a high-level understanding of a large file
- You want to analyze specific aspects of a large file
- You need to read only a portion of a large file
- You need to extract text or metadata from PDF files
- You need to read specific sections of HUGE files (even over ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens)

Avoid using for:
- Small files (under ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} tokens - use regular FileRead tool instead)
- Binary files or non-text content (except PDFs)

Special handling for HUGE files (>${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens):
- Use "read_section" action to read specific portions of text files
- Use "pdf_text" with "page_range" parameter to extract specific PDF pages
- Use "pdf_metadata" or "pdf_pages" for lightweight PDF info
- "summarize" and "analyze" actions are limited to files under ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens`

const MAX_LINES_PER_CHUNK = LARGE_FILE_CONFIG.MAX_LINES_PER_CHUNK
const DEFAULT_MAX_CHARS = LARGE_FILE_CONFIG.DEFAULT_MAX_CHARS

export const PROMPT = `You are the Large File Read tool. Your purpose is to help users work with files that are too large for the regular FileRead tool.

## Capabilities

You can perform three main actions:

1. **Summarize** - Generate an AI-powered summary of the entire file
   - Reads samples from beginning, middle, and end of file
   - Provides high-level overview and key points
   - Ideal for getting a quick understanding of large files

2. **Analyze** - Perform AI analysis with a specific query
   - Focuses on answering specific questions about the file
   - Provides detailed analysis and recommendations
   - Use when you have a specific question about the content

3. **Read Section** - Read a specific portion of the file
   - Specify exact line numbers to read
   - Avoids loading entire file into memory
   - Use when you need to examine a particular section

## File Size Limits

- **Regular FileRead tool**: Up to ${MAX_REGULAR_FILE_SIZE_KB}KB (${LARGE_FILE_CONFIG.MAX_REGULAR_FILE_SIZE / 1024 / 1024}MB)
- **Large File Read tool**: ${MAX_REGULAR_FILE_SIZE_KB}KB to ${MAX_LARGE_FILE_SIZE_MB}MB
- **HUGE files**: Over ${MAX_LARGE_FILE_SIZE_MB}MB (partial reading only)

## Token-based Classification

- **Small files**: Under ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} tokens (use regular FileRead tool)
- **Large files**: ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} to ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens (full support)
- **HUGE files**: Over ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens (partial reading only)

For HUGE files (>${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens):
- ✅ **read_section**: Read specific portions of text files
- ✅ **pdf_text with page_range**: Extract specific PDF pages  
- ✅ **pdf_metadata**: Get PDF metadata (lightweight)
- ✅ **pdf_pages**: Get PDF page info (lightweight)
- ❌ **summarize**: Not available (file too large)
- ❌ **analyze**: Not available (file too large)
- ❌ **pdf_text without page_range**: Not available (use page_range)

## Best Practices

### For Large Files (${MAX_REGULAR_FILE_TOKENS.toLocaleString()} - ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens)
1. **For initial exploration**: Use "summarize" action first
2. **For specific questions**: Use "analyze" with a clear query
3. **For detailed examination**: Use "read_section" with line numbers
4. **Combine approaches**: Start with summary, then analyze specific parts

### For HUGE Files (>${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens)
1. **For text files**: Use "read_section" with specific line numbers
2. **For PDF files**: Use "pdf_text" with "page_range" parameter
3. **For metadata**: Use "pdf_metadata" or "pdf_pages" for lightweight info
4. **Start small**: Read small sections first, then expand if needed

## Parameters

- **file_path**: Absolute path to the file
- **action**: "summarize", "analyze", or "read_section"
- **section_start/section_end**: Required for "read_section" action
- **query**: Optional question for "analyze" action
- **max_chars**: Limits AI input size (default: ${DEFAULT_MAX_CHARS})

## Examples

1. Get a summary of a large log file:
   \`\`\`
   action: "summarize"
   file_path: "/var/log/syslog"
   \`\`\`

2. Analyze a large code file for security issues:
   \`\`\`
   action: "analyze"
   file_path: "/src/main.js"
   query: "What security vulnerabilities does this code have?"
   \`\`\`

3. Read a specific section of a large CSV:
   \`\`\`
   action: "read_section"
   file_path: "/data/large_dataset.csv"
   section_start: 1000
   section_end: 1100
   \`\`\`

## Error Handling

- If file is too small: Suggest using regular FileRead tool
- If file is too large for summarize/analyze: Suggest using read_section or partial extraction
- If parameters invalid: Provide clear error message
- If AI service unavailable: Fall back to basic analysis

## Examples for HUGE Files

1. Read specific lines from a huge log file:
   \`\`\`
   action: "read_section"
   file_path: "/var/log/huge.log"
   section_start: 1000000
   section_end: 1000100
   \`\`\`

2. Extract specific pages from a huge PDF:
   \`\`\`
   action: "pdf_text"
   file_path: "/docs/huge-manual.pdf"
   page_range: "1-10"
   max_chars: 10000
   \`\`\`

3. Get metadata from a huge PDF:
   \`\`\`
   action: "pdf_metadata"
   file_path: "/docs/huge-manual.pdf"
   \`\`\`

4. Read middle section of a huge code file:
   \`\`\`
   action: "read_section"
   file_path: "/src/huge-dataset.csv"
   section_start: 50000
   section_end: 50100
   \`\`\`

## Technical Limits

- Maximum section size: ${MAX_LINES_PER_CHUNK} lines
- Default AI input limit: ${DEFAULT_MAX_CHARS} characters
- Maximum total lines to process: ${LARGE_FILE_CONFIG.MAX_TOTAL_LINES}
- Sampling percentage: ${LARGE_FILE_CONFIG.SAMPLE_PERCENTAGE * 100}%

Remember: The goal is to make large files manageable by providing intelligent access without overwhelming the system with too much data.`