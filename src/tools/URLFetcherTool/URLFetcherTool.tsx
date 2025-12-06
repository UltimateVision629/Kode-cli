import { Box, Text } from 'ink'
import React from 'react'
import { z } from 'zod'
import fetch from 'node-fetch'
import { Cost } from '@components/Cost'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { Tool, ToolUseContext } from '@tool'
import { DESCRIPTION, TOOL_NAME_FOR_PROMPT } from './prompt'
import { convertHtmlToMarkdown } from './htmlToMarkdown'
import { urlCache } from './cache'
import { queryQuick } from '@services/claude'

const inputSchema = z.strictObject({
  url: z.string().url().describe('The URL to fetch content from'),
  prompt: z.string().describe('The prompt to run on the fetched content'),
  useDynamicLoading: z.boolean().optional().default(false).describe('Enable dynamic content loading for JavaScript-heavy pages (slower but more complete)'),
})

type Input = z.infer<typeof inputSchema>
type Output = {
  url: string
  fromCache: boolean
  aiAnalysis: string
  usedDynamicLoading: boolean
}

function normalizeUrl(url: string): string {
  // Auto-upgrade HTTP to HTTPS
  if (url.startsWith('http://')) {
    return url.replace('http://', 'https://')
  }
  return url
}

async function fetchWithDynamicLoading(url: string): Promise<string> {
  try {
    // Dynamically import playwright-core to avoid startup overhead
    const { chromium } = await import('playwright-core')
    
    const browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    })
    
    try {
      const page = await browser.newPage()
      
      // Set reasonable timeout
      page.setDefaultTimeout(30000)
      
      // Navigate to the URL
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 })
      
      // Wait for content to load (additional wait for dynamic content)
      await page.waitForTimeout(2000)
      
      // Get the rendered HTML
      const html = await page.content()
      
      return html
    } finally {
      await browser.close()
    }
  } catch (error) {
    throw new Error(`Dynamic loading failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function detectDynamicContent(url: string, html: string): Promise<boolean> {
  // Check for common dynamic content indicators
  const indicators = [
    // SPA frameworks
    /<script[^>]*src=["'][^"']*(react|vue|angular|svelte)[^"']*["'][^>]*>/i,
    /<div[^>]*id=["'](root|app|__next)["'][^>]*>/i,
    
    // JavaScript-heavy content
    /<script[^>]*>[\s\S]*?fetch\s*\(|axios\.|XMLHttpRequest/i,
    
    // Minimal content with script tags
    /<body[^>]*>[\s\S]*?<script[^>]*>[\s\S]*?<\/script>[\s\S]*?<\/body>/i,
    
    // Common dynamic loading patterns
    /data-\w+=["'][^"']*["']/i,
    /v-\w+=["'][^"']*["']/i,
    /:class|:style|@click|v-on:/i,
    
    // OpenReview specific patterns
    /openreview\.net.*forum/i,
    /tab-content|dynamic-content/i,
  ]
  
  return indicators.some(pattern => pattern.test(html))
}

export const URLFetcherTool = {
  name: TOOL_NAME_FOR_PROMPT,
  async description() {
    return DESCRIPTION
  },
  userFacingName: () => 'URL Fetcher',
  inputSchema,
  isReadOnly: () => true,
  isConcurrencySafe: () => true,
  async isEnabled() {
    return true
  },
  needsPermissions() {
    return false
  },
  async prompt() {
    return DESCRIPTION
  },
  renderToolUseMessage({ url, prompt, useDynamicLoading }: Input) {
    const method = useDynamicLoading ? 'with dynamic loading' : ''
    return `Fetching content from ${url} ${method} and analyzing with prompt: "${prompt}"`
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  renderToolResultMessage(output: Output) {
    const statusText = output.fromCache ? 'from cache' : 'fetched'
    const methodText = output.usedDynamicLoading ? ' (dynamic loading)' : ''
    
    return (
      <Box justifyContent="space-between" width="100%">
        <Box flexDirection="row">
          <Text>&nbsp;&nbsp;⎿ &nbsp;Content </Text>
          <Text bold>{statusText}{methodText} </Text>
          <Text>and analyzed</Text>
        </Box>
        <Cost costUSD={0} durationMs={0} debug={false} />
      </Box>
    )
  },
  renderResultForAssistant(output: Output) {
    if (!output.aiAnalysis.trim()) {
      return `No content could be analyzed from URL: ${output.url}`
    }
    
    return output.aiAnalysis
  },
  async *call({ url, prompt, useDynamicLoading }: Input, {}: ToolUseContext) {
    const normalizedUrl = normalizeUrl(url)
    
    try {
      let content: string
      let fromCache = false
      let usedDynamicLoading = false

      // Check cache first
      const cachedContent = urlCache.get(normalizedUrl)
      if (cachedContent) {
        content = cachedContent
        fromCache = true
      } else {
        // First try with regular fetch
        const abortController = new AbortController()
        const timeout = setTimeout(() => abortController.abort(), 15000)
        
        try {
          const response = await fetch(normalizedUrl, {
            method: 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; URLFetcher/1.0)',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.5',
              'Accept-Encoding': 'gzip, deflate',
              'Connection': 'keep-alive',
              'Upgrade-Insecure-Requests': '1',
            },
            signal: abortController.signal,
            redirect: 'follow',
          })
          
          clearTimeout(timeout)

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`)
          }

          const contentType = response.headers.get('content-type') || ''
          if (!contentType.includes('text/') && !contentType.includes('application/')) {
            throw new Error(`Unsupported content type: ${contentType}`)
          }

          const html = await response.text()
          
          // Check if dynamic loading is needed or requested
          const isDynamicContent = await detectDynamicContent(normalizedUrl, html)
          
          if (useDynamicLoading || isDynamicContent) {
            usedDynamicLoading = true
            
            // Try dynamic loading
            try {
              const dynamicHtml = await fetchWithDynamicLoading(normalizedUrl)
              content = convertHtmlToMarkdown(dynamicHtml)
            } catch (dynamicError) {
              // Fall back to static HTML if dynamic loading fails
              console.warn(`Dynamic loading failed, using static HTML: ${dynamicError}`)
              content = convertHtmlToMarkdown(html)
            }
          } else {
            content = convertHtmlToMarkdown(html)
          }
          
          // Cache the result
          urlCache.set(normalizedUrl, content)
          fromCache = false
        } catch (fetchError) {
          clearTimeout(timeout)
          
          // If regular fetch fails and dynamic loading is requested, try dynamic loading
          if (useDynamicLoading) {
            try {
              usedDynamicLoading = true
              const dynamicHtml = await fetchWithDynamicLoading(normalizedUrl)
              content = convertHtmlToMarkdown(dynamicHtml)
              urlCache.set(normalizedUrl, content)
              fromCache = false
            } catch (dynamicError) {
              throw new Error(`Both regular fetch and dynamic loading failed: ${fetchError.message}, ${dynamicError.message}`)
            }
          } else {
            throw fetchError
          }
        }
      }

      // Truncate content if too large (keep within reasonable token limits)
      const maxContentLength = 50000 // ~15k tokens approximately
      const truncatedContent = content.length > maxContentLength 
        ? content.substring(0, maxContentLength) + '\n\n[Content truncated due to length]'
        : content

      // AI Analysis - always performed fresh, even with cached content
      const systemPrompt = [
        'You are analyzing web content based on a user\'s specific request.',
        'The content has been extracted from a webpage and converted to markdown.',
        'Provide a focused response that directly addresses the user\'s prompt.',
      ]

      const userPrompt = `Here is the content from ${normalizedUrl}:

${truncatedContent}

User request: ${prompt}`

      const aiResponse = await queryQuick({
        systemPrompt,
        userPrompt,
        enablePromptCaching: false,
      })

      const output: Output = {
        url: normalizedUrl,
        fromCache,
        aiAnalysis: aiResponse.message.content[0]?.text || 'Unable to analyze content',
        usedDynamicLoading,
      }

      yield {
        type: 'result' as const,
        resultForAssistant: this.renderResultForAssistant(output),
        data: output,
      }
    } catch (error: any) {
      const output: Output = {
        url: normalizedUrl,
        fromCache: false,
        aiAnalysis: '',
        usedDynamicLoading: false,
      }
      
      yield {
        type: 'result' as const,
        resultForAssistant: `Error processing URL ${normalizedUrl}: ${error.message}`,
        data: output,
      }
    }
  },
} satisfies Tool<typeof inputSchema, Output>