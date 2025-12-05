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

Avoid using for:
- Small files (under ${MAX_REGULAR_FILE_TOKENS.toLocaleString()} tokens - use regular FileRead tool instead)
- Files larger than ${MAX_LARGE_FILE_TOKENS.toLocaleString()} tokens (cannot be processed)
- Binary files or non-text content (except PDFs)`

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
- **Too large**: Over ${MAX_LARGE_FILE_SIZE_MB}MB (cannot be processed)

## Best Practices

1. **For initial exploration**: Use "summarize" action first
2. **For specific questions**: Use "analyze" with a clear query
3. **For detailed examination**: Use "read_section" with line numbers
4. **Combine approaches**: Start with summary, then analyze specific parts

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
- If file is too large: Cannot process (over ${MAX_LARGE_FILE_SIZE_MB}MB)
- If parameters invalid: Provide clear error message
- If AI service unavailable: Fall back to basic analysis

## Technical Limits

- Maximum section size: ${MAX_LINES_PER_CHUNK} lines
- Default AI input limit: ${DEFAULT_MAX_CHARS} characters
- Maximum total lines to process: ${LARGE_FILE_CONFIG.MAX_TOTAL_LINES}
- Sampling percentage: ${LARGE_FILE_CONFIG.SAMPLE_PERCENTAGE * 100}%

Remember: The goal is to make large files manageable by providing intelligent access without overwhelming the system with too much data.`