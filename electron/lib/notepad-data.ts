import fs from 'node:fs'
import path from 'node:path'
import { safeReadJson, safeWriteJson } from './safe-json'
import { dehydrateImagesInData, hydrateImagesInData, hasInlineBase64Images } from './notepad-images'
import type { NotepadItem, NotepadLogEntry } from '@shared/index'

export interface NotepadData {
  notepadItems: NotepadItem[]
  notepadLog: NotepadLogEntry[]
}

export function notepadPathFor(configDir: string): string {
  return path.join(configDir, 'notepad.json')
}

export function loadNotepadData(configDir: string): NotepadData {
  const raw = safeReadJson<Partial<NotepadData>>(notepadPathFor(configDir), { fallback: {} })
  const base: NotepadData = {
    notepadItems: Array.isArray(raw.notepadItems) ? raw.notepadItems : [],
    notepadLog: Array.isArray(raw.notepadLog) ? raw.notepadLog : [],
  }

  let persisted = base
  if (hasInlineBase64Images(base)) {
    try {
      const dehydrated = dehydrateImagesInData(configDir, base)
      const filePath = notepadPathFor(configDir)
      safeWriteJson(filePath, dehydrated)
      // safeWriteJson 刚把旧的大 JSON 拷进了 .bak；覆写成新的小 JSON，避免 88MB 备份残留
      fs.copyFileSync(filePath, `${filePath}.bak`)
      persisted = dehydrated
    } catch (err) {
      console.error('[notepad] lazy image migration failed; serving original data:', err)
      persisted = base
    }
  }

  return hydrateImagesInData(configDir, persisted)
}

export function saveNotepadData(configDir: string, data: NotepadData): void {
  const dehydrated = dehydrateImagesInData(configDir, data)
  safeWriteJson(notepadPathFor(configDir), dehydrated)
}

export function migrateNotepadData(configDir: string, stateDir: string): void {
  const stateFile = path.join(stateDir, 'state.json')
  const raw = safeReadJson<Record<string, unknown>>(stateFile, { fallback: {} })

  if (!fs.existsSync(notepadPathFor(configDir))) {
    saveNotepadData(configDir, {
      notepadItems: Array.isArray(raw.notepadItems) ? raw.notepadItems as NotepadItem[] : [],
      notepadLog: Array.isArray(raw.notepadLog) ? raw.notepadLog as NotepadLogEntry[] : [],
    })
  }

  if ('notepadItems' in raw || 'notepadLog' in raw) {
    const next = { ...raw }
    delete next.notepadItems
    delete next.notepadLog
    safeWriteJson(stateFile, next)
  }
}
