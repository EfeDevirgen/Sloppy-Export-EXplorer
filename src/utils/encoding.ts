/**
 * Instagram JSON exports famously double-encode UTF-8 strings (emojis, non-ASCII scripts)
 * as Latin-1 escape sequences (e.g. "\u00f0\u009f\u0093\u00b8" instead of "📸").
 * This utility safely decodes Latin-1 mojibake back into clean UTF-8 while preserving
 * already-valid Unicode text.
 */
export function fixInstagramEncoding(input: unknown): { text: string; wasFixed: boolean } {
  if (typeof input !== 'string' || input.length === 0) {
    return { text: '', wasFixed: false };
  }

  // Only attempt Latin-1 byte re-interpretation if all char codes fit in 0x00..0xFF
  // and at least one high-byte (0x80..0xFF) is present.
  let hasHighByte = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code > 0xff) {
      return { text: input, wasFixed: false };
    }
    if (code >= 0x80) {
      hasHighByte = true;
    }
  }

  if (!hasHighByte) {
    return { text: input, wasFixed: false };
  }

  try {
    const bytes = new Uint8Array(input.length);
    for (let i = 0; i < input.length; i++) {
      bytes[i] = input.charCodeAt(i);
    }
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (decoded !== input) {
      return { text: decoded, wasFixed: true };
    }
  } catch {
    // Not valid UTF-8 byte sequence; keep original text intact.
  }

  return { text: input, wasFixed: false };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function formatTimestamp(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) {
    return 'Unknown date';
  }
  const ms = unixSeconds > 1e12 ? unixSeconds : unixSeconds * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatTimestampDateTime(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) {
    return 'Unknown date';
  }
  const ms = unixSeconds > 1e12 ? unixSeconds : unixSeconds * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatIsoDatePrefix(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) {
    return 'undated';
  }
  const ms = unixSeconds > 1e12 ? unixSeconds : unixSeconds * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'undated';
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function slugifyFilename(text: string, fallback = 'item', maxLength = 36): string {
  const cleaned = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');

  return cleaned || fallback;
}

export function formatLogTime(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
}

export function detectMediaKind(pathOrName: string): 'image' | 'video' | 'unknown' {
  const lower = pathOrName.toLowerCase();
  if (/\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/.test(lower)) {
    return 'image';
  }
  if (/\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/.test(lower)) {
    return 'video';
  }
  return 'unknown';
}

export function getFileExtension(pathOrName: string, fallback = 'jpg'): string {
  const match = pathOrName.match(/\.([a-zA-Z0-9]{2,5})$/);
  return match ? match[1].toLowerCase() : fallback;
}
