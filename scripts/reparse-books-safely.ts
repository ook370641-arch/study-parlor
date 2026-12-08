import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { reparseBook, scanBooks } from '../electron/lib/books'

const [libraryPath, ...flags] = process.argv.slice(2)
if (!libraryPath) throw new Error('Usage: reparse-books-safely <library-path> [--apply]')
const apply = flags.includes('--apply')

function notesManifest(root: string) {
  const files: Record<string, { size: number; sha256: string }> = {}
  if (!fs.existsSync(root)) return files
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(absolute)
      else if (entry.isFile()) {
        const data = fs.readFileSync(absolute)
        files[path.relative(root, absolute).replace(/\\/g, '/')] = {
          size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex'),
        }
      }
    }
  }
  walk(root)
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
}

const notesPath = path.join(libraryPath, 'notes')
const notesBefore = notesManifest(notesPath)
const results: { book: string; status: string; detail?: string }[] = []
for (const book of scanBooks(libraryPath)) {
  if (book.dir.endsWith('Intercom on Jobs-to-be-Done')) {
    results.push({ book: book.title, status: 'excluded' })
    continue
  }
  if (book.sourceFile === 'markdown') {
    results.push({ book: book.title, status: 'markdown-skip' })
    continue
  }
  if (!apply) {
    results.push({ book: book.title, status: 'candidate' })
    continue
  }
  try {
    const result = await reparseBook(libraryPath, book.dir)
    const notesAfter = notesManifest(notesPath)
    if (JSON.stringify(notesAfter) !== JSON.stringify(notesBefore)) {
      throw new Error(`NOTES_CHANGED: ${book.title}`)
    }
    results.push({ book: book.title, status: 'migrated', detail: `${result.toc.length} chapters` })
  } catch (error) {
    results.push({ book: book.title, status: 'skipped', detail: error instanceof Error ? error.message : String(error) })
    if (error instanceof Error && error.message.startsWith('NOTES_CHANGED')) break
  }
}
console.log(JSON.stringify({ libraryPath, apply, notes: { files: Object.keys(notesBefore).length, bytes: Object.values(notesBefore).reduce((sum, file) => sum + file.size, 0) }, results }, null, 2))
