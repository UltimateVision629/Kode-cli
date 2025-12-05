export const TOOL_NAME_FOR_PROMPT = 'Calculator'

export const PROMPT = `Evaluates mathematical expressions and returns the result.

## Supported Operations

### Basic Arithmetic
- Addition: \`+\`
- Subtraction: \`-\`
- Multiplication: \`*\`
- Division: \`/\`
- Modulo: \`%\`
- Exponentiation: \`^\` or \`**\`

### Parentheses
- Use \`(\` and \`)\` for grouping and overriding precedence

### Mathematical Functions
- Square root: \`sqrt(x)\`
- Trigonometric: \`sin(x)\`, \`cos(x)\`, \`tan(x)\`
- Logarithms: \`log(x)\` (base 10), \`ln(x)\` (natural log)
- Absolute value: \`abs(x)\`
- Rounding: \`floor(x)\`, \`ceil(x)\`, \`round(x)\`

### Constants
- π (pi): \`pi\`
- Euler's number: \`e\`

### Comparison Operators (return 1 for true, 0 for false)
- Greater than: \`>\`
- Less than: \`<\`
- Greater than or equal: \`>=\`
- Less than or equal: \`<=\`
- Equal: \`==\`
- Not equal: \`!=\`

### Logical Operators (return 1 for true, 0 for false)
- AND: \`&&\`
- OR: \`||\`
- NOT: \`!\`

## Examples

### Basic Calculations
- \`2 + 3 * 4\` → 14 (multiplication before addition)
- \`(2 + 3) * 4\` → 20 (parentheses override)
- \`2^3 + 5\` → 13 (exponentiation)
- \`10 % 3\` → 1 (modulo)

### Functions and Constants
- \`sqrt(16)\` → 4
- \`sin(pi/2)\` → 1
- \`cos(0)\` → 1
- \`log(100)\` → 2
- \`ln(e)\` → 1
- \`abs(-5)\` → 5
- \`floor(3.7)\` → 3
- \`ceil(3.2)\` → 4
- \`round(3.5)\` → 4

### Comparisons and Logic
- \`5 > 3\` → 1 (true)
- \`5 < 3\` → 0 (false)
- \`5 == 5\` → 1 (true)
- \`5 != 3\` → 1 (true)
- \`(5 > 3) && (2 < 4)\` → 1 (true)
- \`(5 < 3) || (2 < 4)\` → 1 (true)
- \`!(5 < 3)\` → 1 (true)

## Usage Guidelines

1. **Expression Format**: Provide a valid mathematical expression as a string
2. **Precedence**: Follows standard mathematical precedence (PEMDAS/BODMAS)
3. **Parentheses**: Use parentheses to explicitly control evaluation order
4. **Whitespace**: Whitespace is optional and will be removed
5. **Error Handling**: Invalid expressions will return an error message

## Important Notes

- The tool performs safe evaluation with validation
- All operations use JavaScript's Math library internally
- Results are returned as numbers (or 1/0 for boolean operations)
- Complex numbers and imaginary numbers are not supported
- Division by zero returns Infinity (handled as an error)
- Invalid mathematical operations (e.g., sqrt(-1)) return NaN (handled as an error)

## When to Use

- Quick mathematical calculations without leaving the conversation
- Verifying mathematical expressions during code reviews
- Calculating values needed for programming tasks
- Comparing numerical values in conditional logic
- Educational purposes for demonstrating mathematical concepts

## Security

The tool uses safe evaluation techniques and validates all input to prevent:
- Code injection attacks
- Access to global objects or functions
- Infinite loops or recursion
- Memory exhaustion attacks`