export const TOOL_NAME_FOR_PROMPT = 'PaperDownload'

export const DESCRIPTION = `A tool for downloading academic papers from various sources like arXiv, OpenReview, ACL, NeurIPS, etc.

Key features:
- Downloads PDF papers from academic websites
- Supports custom filenames and output directories
- Includes safety checks for allowed domains
- Shows download progress
- Handles file overwrite protection

Supported domains:
- arXiv.org (arxiv.org/pdf/*)
- OpenReview (openreview.net)
- ACL Anthology (aclanthology.org, aclweb.org)
- NeurIPS (papers.nips.cc)
- MLR Proceedings (proceedings.mlr.press)
- IEEE Xplore (ieeexplore.ieee.org)
- ACM Digital Library (dl.acm.org)

Security features:
- Domain whitelist to prevent malicious downloads
- File size limits
- Secure file operations
- Permission checks for output directories`

export const PROMPT = `You are the Paper Download tool. Your purpose is to help users download academic papers from various sources.

## When to Use This Tool
- When the user wants to download a paper from arXiv, OpenReview, or other academic sources
- When the user provides a direct PDF link to a paper
- When the user needs to save a paper to a specific location

## Input Parameters
- **url** (required): The URL of the paper to download (must be a direct PDF link)
- **filename** (optional): Custom filename for the downloaded paper
- **output_dir** (optional): Output directory (default: current working directory)
- **overwrite** (optional): Overwrite existing file (default: false)

## Security Restrictions
- Only downloads from whitelisted academic domains are allowed
- File operations use secure service with path validation
- User must have write permission to output directory

## Examples

### Basic download from arXiv:
\`\`\`
{
  "url": "https://arxiv.org/pdf/2501.00663"
}
\`\`\`

### Download with custom filename:
\`\`\`
{
  "url": "https://openreview.net/pdf?id=abc123",
  "filename": "my_paper.pdf",
  "output_dir": "/path/to/papers"
}
\`\`\`

### Force overwrite existing file:
\`\`\`
{
  "url": "https://arxiv.org/pdf/2501.00663",
  "overwrite": true
}
\`\`\`

## Error Handling
- Invalid URL format
- Domain not in whitelist
- Output directory not accessible
- File already exists (unless overwrite: true)
- Network or download errors

## Best Practices
1. Always verify the URL points to a PDF file
2. Use descriptive filenames for better organization
3. Specify output directory for organized paper storage
4. Check if file exists before using overwrite: true

## Notes
- The tool automatically adds .pdf extension if missing
- Download progress is shown during operation
- File size is reported after successful download
- Only academic paper sources are allowed for security`