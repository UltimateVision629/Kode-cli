import * as React from 'react'
import { z } from 'zod'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { Tool, ValidationResult } from '@tool'
import { Box, Text } from 'ink'

export const inputSchema = z.strictObject({
  expression: z.string().describe('The mathematical expression to evaluate'),
})

type In = typeof inputSchema
export type Out = {
  result: number | string
  expression: string
  error?: string
}

export const CalculatorTool = {
  name: 'Calculator',
  async description() {
    return 'Evaluates mathematical expressions'
  },
  async prompt() {
    return `Evaluates mathematical expressions and returns the result.

Supported operations:
- Basic arithmetic: +, -, *, /, % (modulo), ^ (exponentiation)
- Parentheses: ( ) for grouping
- Functions: sqrt(x), sin(x), cos(x), tan(x), log(x), ln(x), abs(x), floor(x), ceil(x), round(x)
- Constants: pi, e
- Comparison: >, <, >=, <=, ==, != (returns 1 for true, 0 for false)
- Logical: && (and), || (or), ! (not)

Examples:
- "2 + 3 * 4" → 14
- "sqrt(16)" → 4
- "sin(pi/2)" → 1
- "2^3 + 5" → 13
- "x > 5" (where x=10) → 1

Important:
1. The expression must be a valid mathematical expression
2. All operations follow standard mathematical precedence
3. Use parentheses to override precedence when needed
4. The tool handles basic error checking and validation
5. Returns both the result and the original expression for context`
  },
  isReadOnly() {
    return true
  },
  isConcurrencySafe() {
    return true
  },
  inputSchema,
  userFacingName() {
    return 'Calculator'
  },
  async isEnabled() {
    return true
  },
  needsPermissions(): boolean {
    return false
  },
  async validateInput({ expression }): Promise<ValidationResult> {
    if (!expression.trim()) {
      return {
        result: false,
        message: 'Expression cannot be empty',
      }
    }

    // Basic validation for dangerous patterns
    const dangerousPatterns = [
      /eval\s*\(/i,
      /Function\s*\(/i,
      /new\s+Function/i,
      /setTimeout\s*\(/i,
      /setInterval\s*\(/i,
      /process\./,
      /require\s*\(/,
      /import\s*\(/,
      /__proto__/,
      /constructor/,
      /prototype/,
    ]

    for (const pattern of dangerousPatterns) {
      if (pattern.test(expression)) {
        return {
          result: false,
          message: 'Expression contains potentially dangerous patterns',
        }
      }
    }

    return { result: true }
  },
  renderToolUseMessage({ expression }) {
    return `Calculate: ${expression}`
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  renderToolResultMessage(content) {
    const { result, expression, error } = content
    
    if (error) {
      return (
        <Box flexDirection="column">
          <Text color="red">Error calculating {expression}:</Text>
          <Text color="red">{error}</Text>
        </Box>
      )
    }
    
    return (
      <Box flexDirection="column">
        <Text>
          <Text color="cyan">{expression}</Text>
          <Text> = </Text>
          <Text color="green" bold>{result}</Text>
        </Text>
      </Box>
    )
  },
  renderResultForAssistant({ result, expression, error }) {
    if (error) {
      return `Error calculating ${expression}: ${error}`
    }
    return `${expression} = ${result}`
  },
  async *call(
    { expression },
    { abortController },
  ) {
    try {
      // Simple safe evaluation using math.js-like parsing
      const result = this.evaluateExpression(expression)
      
      const data: Out = {
        result,
        expression,
      }

      yield {
        type: 'result',
        resultForAssistant: this.renderResultForAssistant(data),
        data,
      }
    } catch (error) {
      const data: Out = {
        result: 'Error',
        expression,
        error: error instanceof Error ? error.message : String(error),
      }

      yield {
        type: 'result',
        resultForAssistant: this.renderResultForAssistant(data),
        data,
      }
    }
  },

  // Safe expression evaluation - helper function
  evaluateExpression(expr: string): number | string {
    // Remove whitespace
    expr = expr.replace(/\s+/g, '')
    
    // Replace constants
    expr = expr.replace(/pi/g, Math.PI.toString())
    expr = expr.replace(/e/g, Math.E.toString())
    
    // Replace functions
    expr = expr.replace(/sqrt\(([^)]+)\)/g, (match, inner) => `Math.sqrt(${inner})`)
    expr = expr.replace(/sin\(([^)]+)\)/g, (match, inner) => `Math.sin(${inner})`)
    expr = expr.replace(/cos\(([^)]+)\)/g, (match, inner) => `Math.cos(${inner})`)
    expr = expr.replace(/tan\(([^)]+)\)/g, (match, inner) => `Math.tan(${inner})`)
    expr = expr.replace(/log\(([^)]+)\)/g, (match, inner) => `Math.log10(${inner})`)
    expr = expr.replace(/ln\(([^)]+)\)/g, (match, inner) => `Math.log(${inner})`)
    expr = expr.replace(/abs\(([^)]+)\)/g, (match, inner) => `Math.abs(${inner})`)
    expr = expr.replace(/floor\(([^)]+)\)/g, (match, inner) => `Math.floor(${inner})`)
    expr = expr.replace(/ceil\(([^)]+)\)/g, (match, inner) => `Math.ceil(${inner})`)
    expr = expr.replace(/round\(([^)]+)\)/g, (match, inner) => `Math.round(${inner})`)
    
    // Replace exponentiation
    expr = expr.replace(/\^/g, '**')
    
    // Replace modulo
    expr = expr.replace(/%/g, '%')
    
    // Replace comparison operators (evaluate to 1 for true, 0 for false)
    expr = expr.replace(/==/g, '===')
    expr = expr.replace(/!=/g, '!==')
    
    // Validate expression contains only safe characters
    const safePattern = /^[0-9+\-*\/%.()\s><=!&|]+$/
    if (!safePattern.test(expr.replace(/Math\.\w+\([^)]*\)/g, ''))) {
      throw new Error('Expression contains invalid characters')
    }
    
    try {
      // Use Function constructor in a safe way with only Math object
      const func = new Function('Math', `return ${expr}`)
      const result = func(Math)
      
      // Handle boolean results (comparisons)
      if (typeof result === 'boolean') {
        return result ? 1 : 0
      }
      
      // Handle NaN and Infinity
      if (!isFinite(result)) {
        if (isNaN(result)) {
          throw new Error('Result is NaN')
        }
        throw new Error('Result is infinite')
      }
      
      return result
    } catch (error) {
      throw new Error(`Invalid expression: ${error instanceof Error ? error.message : String(error)}`)
    }
  },
} satisfies Tool<In, Out>