import { isAbsolute, resolve } from 'path'
import { getCwd } from '@utils/state'
import { readFileSync } from 'fs'
import { detectFileEncoding } from '@utils/file'
import { type Hunk } from 'diff'
import { getPatch } from '@utils/diff'

/**
 * Applies an edit to a file and returns the patch and updated file.
 * Does not write the file to disk.
 */
export function applyEdit(
  file_path: string,
  old_string: string,
  new_string: string,
): { patch: Hunk[]; updatedFile: string } {
  const fullFilePath = isAbsolute(file_path)
    ? file_path
    : resolve(getCwd(), file_path)

  let originalFile
  let updatedFile
  if (old_string === '') {
    // Create new file
    originalFile = ''
    updatedFile = new_string
  } else {
    // Edit existing file
    const enc = detectFileEncoding(fullFilePath)
    originalFile = readFileSync(fullFilePath, enc)
    const normalized_original_file = originalFile.replace(/\r\n/g, '\n')
    const normalized_old_string = old_string.replace(/\r\n/g, '\n')
    let changed = false
    if (normalized_original_file !== originalFile) {
      changed = true
    }
    if (new_string === '') {
      if (
        !normalized_old_string.endsWith('\n') &&
        normalized_original_file.includes(normalized_old_string + '\n')
      ) {
        updatedFile = normalized_original_file.replace(normalized_old_string + '\n', () => new_string)
      } else {
        updatedFile = normalized_original_file.replace(normalized_old_string, () => new_string)
      }
    } else {
      updatedFile = normalized_original_file.replace(normalized_old_string, () => new_string)
    }
    if (updatedFile === normalized_original_file) {
      throw new Error(
        'Original and edited file match exactly. Failed to apply edit.',
      )
    }
    if (changed) {
      // Restore original line endings if they were changed
      updatedFile = updatedFile.replace(/\n/g, '\r\n')
    }
  }

  const patch = getPatch({
    filePath: file_path,
    fileContents: originalFile,
    oldStr: originalFile,
    newStr: updatedFile,
  })

  return { patch, updatedFile }
}
