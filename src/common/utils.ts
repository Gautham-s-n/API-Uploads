export interface RecordRow {
  externalNumber: string;
  attendanceDate: string;
  paycode_id: string;
}

export interface LogEntry {
  timestamp: string;
  message: string;
  type: 'info' | 'warning' | 'error' | 'success';
}

export interface ProcessResult {
  externalNumber: string;
  attendanceDate: string;
  paycode_id: string;
  error?: string;
}

export function cleanAndValidateRows(rawRows: any[]): { 
  validRows: RecordRow[]; 
  duplicatesCount: number; 
  error?: string;
} {
  if (!rawRows || rawRows.length === 0) {
    return { validRows: [], duplicatesCount: 0, error: 'File is empty' };
  }

  // Strip whitespace from keys and values, and normalize header keys
  const cleanRows = rawRows.map(row => {
    const cleanRow: any = {};
    Object.keys(row).forEach(key => {
      const trimmedKey = key.trim();
      let normalizedKey = trimmedKey;
      if (trimmedKey.toLowerCase().startsWith('externalnumber')) {
        normalizedKey = 'externalNumber';
      } else if (trimmedKey.toLowerCase().startsWith('attendancedate')) {
        normalizedKey = 'attendanceDate';
      } else if (trimmedKey.toLowerCase().startsWith('paycode_id')) {
        normalizedKey = 'paycode_id';
      }
      cleanRow[normalizedKey] = row[key] ? String(row[key]).trim() : '';
    });
    return cleanRow;
  });

  // Check headers
  const firstRow = cleanRows[0];
  const requiredCols = ['externalNumber', 'attendanceDate', 'paycode_id'];
  const missingCols = requiredCols.filter(col => !(col in firstRow));

  if (missingCols.length > 0) {
    return { 
      validRows: [], 
      duplicatesCount: 0, 
      error: `Missing required columns: ${missingCols.join(', ')}` 
    };
  }

  // Filter out invalid rows (missing core fields)
  const validRows: RecordRow[] = cleanRows
    .filter(r => r.externalNumber && r.attendanceDate && r.paycode_id)
    .map(r => ({
      externalNumber: r.externalNumber,
      attendanceDate: r.attendanceDate,
      paycode_id: r.paycode_id
    }));

  // Perform pre-flight deduplication
  const uniqueKeys = new Set<string>();
  const deduped: RecordRow[] = [];
  let duplicatesCount = 0;

  validRows.forEach(row => {
    const compositeKey = `${row.externalNumber}_${row.attendanceDate}`;
    if (uniqueKeys.has(compositeKey)) {
      duplicatesCount++;
    } else {
      uniqueKeys.add(compositeKey);
      deduped.push(row);
    }
  });

  return { validRows: deduped, duplicatesCount };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function formatTime(seconds: number): string {
  if (seconds < 0) return '0s';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function groupBy<T>(array: T[], keyGetter: (item: T) => string): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  array.forEach(item => {
    const key = keyGetter(item);
    if (!groups[key]) {
      groups[key] = [];
    }
    groups[key].push(item);
  });
  return groups;
}
