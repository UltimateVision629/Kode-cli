export const DESCRIPTION = 'Read and extract content from PDF files.'
export const PROMPT = `Reads and extracts content from PDF files using the pdf-parse library. The tool supports three extraction modes:

1. **text** (default): Extract text content from the PDF
   - Extracts readable text from the PDF document
   - Supports page range selection (e.g., "1-3", "5", "1,3,5-7")
   - Can limit maximum characters for large PDFs

2. **metadata**: Extract document metadata
   - Extracts PDF document information (title, author, pages, version)
   - Returns additional PDF info fields

3. **pages**: Get page information
   - Returns total page count
   - Can provide per-page character counts

**Parameters:**
- file_path: Absolute path to the PDF file (must end with .pdf)
- extract_mode: "text", "metadata", or "pages" (default: "text")
- page_range: Optional page range for text extraction
- max_chars: Maximum characters to extract (default: 10000)

**Limitations:**
- Maximum PDF file size: 10MB
- Text extraction may be limited for scanned PDFs or image-based PDFs
- Complex formatting may not be preserved in text extraction

**Dependencies:** Requires pdf-parse library to be installed.`