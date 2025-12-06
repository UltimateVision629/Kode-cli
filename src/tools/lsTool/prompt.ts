export const DESCRIPTION = `# LS Tool - Directory Listing with Smart Optimization

Lists files and directories in a given path with intelligent handling for large directories.

## When to Use
- Explore directory structure
- Find specific files or directories
- Get overview of project structure

## Input Format
\`\`\`json
{
  "path": "/absolute/path/to/directory",
  "limit": 100,
  "offset": 0,
  "pattern": "*.js"
}
\`\`\`

## Parameters
- **path**: Absolute path to the directory (required)
- **limit**: Maximum items to return (default: 100, max: 1000)
- **offset**: Items to skip for pagination (default: 0)
- **pattern**: Glob pattern to filter files (e.g., "*.js", "src/**/*.ts")

## Smart Optimization for Large Directories
When dealing with large directories (>1000 files), follow these strategies:

### 1. Use Subdirectories Instead of Root
Instead of listing root directory with many files:
- ❌ \`LS /\` (too many files)
- ✅ \`LS /src\` (specific subdirectory)
- ✅ \`LS /src/components\` (more specific)

### 2. Use Pagination for Large Lists
- \`LS /path limit=50 offset=0\` (first 50 items)
- \`LS /path limit=50 offset=50\` (next 50 items)
- Continue until you find what you need

### 3. Use Search Patterns
- \`LS /path pattern="*.js"\` (only JavaScript files)
- \`LS /path pattern="src/**/*.ts"\` (TypeScript files in src)
- \`LS /path pattern="*.test.*"\` (test files)

### 4. Combine Strategies
- \`LS /src/components pattern="*.tsx" limit=30\`
- \`LS /dist pattern="*.js" offset=100 limit=50\`

## Best Practices
1. **Start Specific**: Begin with subdirectories, not root
2. **Use Filters**: Apply patterns to reduce results
3. **Paginate**: Use limit/offset for large directories
4. **Consider Alternatives**: For complex searches, use GrepTool or GlobTool

## Notes
- Path must be absolute, not relative
- Maximum 1000 items returned (for performance)
- Directories are sorted before files
- Hidden files (starting with .) are filtered out
- Respects .gitignore rules`
