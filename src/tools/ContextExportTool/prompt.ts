export const PROMPT = `# Context Export Tool

Export current conversation context to a file.

## When to use
- Save conversation history for later reference
- Backup current session state
- Share context with others

## Input format
\`\`\`json
{
  "file_path": "/absolute/path/to/save/context.md",
  "include_conversation": false
}
\`\`\`

## Parameters
- **file_path**: Absolute path to save context to (required)
- **include_conversation**: Whether to include the full conversation history in the export (optional, default: false)

## Notes
- File path must be absolute
- Creates directory if needed
- Exports all context: messages, memory, experiences, etc.
- When include_conversation=true, includes full conversation history with user/assistant messages
- Saves as markdown format`