export const PROMPT = `# Context Export Tool

Export current conversation context to a file.

## When to use
- Save conversation history for later reference
- Backup current session state
- Share context with others

## Input format
\`\`\`json
{
  "file_path": "/absolute/path/to/save/context.md"
}
\`\`\`

## Notes
- File path must be absolute
- Creates directory if needed
- Exports all context: messages, memory, experiences, etc.
- Saves as markdown format`