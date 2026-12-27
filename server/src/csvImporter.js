import fs from 'fs';
import { executeImport } from './importers/index.js';

export async function importLibraryCsvContent(csvContent, filename = 'Library.csv', userId = null) {
  return executeImport({
    contentBuffer: Buffer.from(String(csvContent || ''), 'utf-8'),
    filename,
    userId,
    formatOverride: 'sequel_csv',
    conflictStrategy: 'merge_safe',
  });
}

export async function importLibraryCsvFile(filePath, userId = null) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const filename = filePath.split(/[\\/]/).pop() || 'Library.csv';
  return importLibraryCsvContent(content, filename, userId);
}
