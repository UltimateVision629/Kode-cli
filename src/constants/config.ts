export const COMPACT_MODE = 'memory'

// File size limits for large file reading
export const LARGE_FILE_CONFIG = {
  // Token-based thresholds for file classification
  MAX_REGULAR_FILE_TOKENS: 20000, // 20k tokens - files under this use regular FileRead
  MAX_LARGE_FILE_TOKENS: 100000, // 100k tokens - files over this cannot be processed
  
  // Maximum context length for large file processing (tokens)
  MAX_CONTEXT_SIZE: 128000,
  
  // Legacy file size limits (kept for backward compatibility)
  MAX_REGULAR_FILE_SIZE: 0.25 * 1024 * 1024, // 0.25MB
  MAX_LARGE_FILE_SIZE: 10 * 1024 * 1024, // 10MB
  
  // Chunk size for reading large files (1MB)
  CHUNK_SIZE: 1 * 1024 * 1024, // 1MB
  
  // Maximum lines to read in one chunk
  MAX_LINES_PER_CHUNK: 1000,
  
  // Maximum total lines to read from a large file
  MAX_TOTAL_LINES: 10000,
  
  // Default maximum characters for AI analysis
  DEFAULT_MAX_CHARS: 5000,
  
  // Sampling percentages for file summarization
  SAMPLE_PERCENTAGE: 0.2, // 20% from beginning, middle, and end
  
  // Maximum lines per sample
  MAX_SAMPLE_LINES: 200,
  
  // Token estimation parameters
  TOKEN_ESTIMATION_RATIO: 0.75, // Average tokens per character for English text
  MIN_CHARS_FOR_TOKEN_ESTIMATION: 100, // Minimum characters to estimate tokens
}