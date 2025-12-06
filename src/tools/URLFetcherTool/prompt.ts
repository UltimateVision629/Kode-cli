export const TOOL_NAME_FOR_PROMPT = 'URLFetcher'
export const DESCRIPTION = `- Fetches content from a specified URL and processes it using an AI model
- Takes a URL and a prompt as input
- Fetches the URL content, converts HTML to markdown
- Processes the content with the prompt using a small, fast model
- Returns the model's response about the content
- Use this tool when you need to retrieve and analyze web content

## Enhanced Features
- **Dynamic Content Support**: Automatically detects and handles JavaScript-heavy pages (SPA, React, Vue, Angular, etc.)
- **Smart Detection**: Identifies dynamic content patterns and uses appropriate fetching method
- **Fallback Mechanism**: If dynamic loading fails, falls back to static HTML
- **Performance Optimization**: Uses regular fetch for static pages, dynamic loading only when needed

## Parameters
- **url**: The URL to fetch content from (required)
- **prompt**: The prompt to run on the fetched content (required)
- **useDynamicLoading**: Optional boolean (default: false) - Enable dynamic content loading for JavaScript-heavy pages (slower but more complete)

## Dynamic Content Detection
The tool automatically detects these patterns:
- SPA frameworks (React, Vue, Angular, Svelte)
- JavaScript-heavy content with fetch/axios/XMLHttpRequest
- Minimal content with script tags
- OpenReview and other academic forum patterns
- Common dynamic loading attributes (data-*, v-*, :class, @click)

## Usage notes:
- IMPORTANT: If an MCP-provided web fetch tool is available, prefer using that tool instead of this one, as it may have fewer restrictions. All MCP-provided tools start with "mcp__".
- The URL must be a fully-formed valid URL (e.g., https://example.com)
- HTTP URLs will be automatically upgraded to HTTPS
- The prompt should describe what information you want to extract from the page
- This tool is read-only and does not modify any files
- Results may be summarized if the content is very large
- Includes a self-cleaning 15-minute cache for faster responses when repeatedly accessing the same URL
- When a URL redirects, the tool will inform you and provide the redirect URL in a special format. You should then make a new URLFetcher request with the redirect URL to fetch the content.
- For JavaScript-heavy pages (like OpenReview forums), use \`useDynamicLoading: true\` to ensure complete content extraction
- Dynamic loading is slower but necessary for pages that load content via JavaScript`