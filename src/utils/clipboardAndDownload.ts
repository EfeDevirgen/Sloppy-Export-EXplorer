import type { RestorationProgressMap } from '../types/archive';

const STORAGE_PREFIX = 'seex_restore_v1_';
const LEGACY_STORAGE_PREFIX = 'archivedesk_restore_v1_';

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for iframe permission constraints
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const MAX_SAFE_TAB_SELECTION = 50;

export function toggleHandleWithCap(
  current: Record<string, boolean>,
  username: string,
  visibleUsernames: string[],
  capOverridden: boolean,
  maxCap: number = MAX_SAFE_TAB_SELECTION
): { next: Record<string, boolean>; hitCap: boolean } {
  if (current[username]) {
    const next = { ...current };
    delete next[username];
    return { next, hitCap: false };
  }

  if (!capOverridden) {
    let selectedVisibleCount = 0;
    for (const u of visibleUsernames) {
      if (current[u]) selectedVisibleCount += 1;
    }
    if (selectedVisibleCount >= maxCap) {
      return { next: current, hitCap: true };
    }
  }

  return {
    next: { ...current, [username]: true },
    hitCap: false,
  };
}

export function selectAllWithCap(
  visibleUsernames: string[],
  capOverridden: boolean,
  maxCap: number = MAX_SAFE_TAB_SELECTION
): { next: Record<string, boolean>; capped: boolean; count: number } {
  const capped = !capOverridden && visibleUsernames.length > maxCap;
  const targets = capped ? visibleUsernames.slice(0, maxCap) : visibleUsernames;
  const next: Record<string, boolean> = {};
  for (const username of targets) {
    next[username] = true;
  }
  return { next, capped, count: targets.length };
}

export function enforceSelectionCap(
  current: Record<string, boolean>,
  visibleUsernames: string[],
  maxCap: number = MAX_SAFE_TAB_SELECTION
): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  let count = 0;
  for (const username of visibleUsernames) {
    if (current[username] && count < maxCap) {
      next[username] = true;
      count += 1;
    }
  }
  return next;
}

export interface NextBatchRange {
  startIdx: number;
  endIdx: number;
  count: number;
  hasNext: boolean;
}

export function getNextBatchRange(
  visibleUsernames: string[],
  current: Record<string, boolean>,
  batchSize: number = MAX_SAFE_TAB_SELECTION
): NextBatchRange {
  let lastSelectedIdx = -1;
  for (let i = visibleUsernames.length - 1; i >= 0; i -= 1) {
    if (current[visibleUsernames[i]]) {
      lastSelectedIdx = i;
      break;
    }
  }
  const startIdx = lastSelectedIdx + 1;
  const endIdx = Math.min(startIdx + batchSize, visibleUsernames.length);
  const count = Math.max(0, endIdx - startIdx);
  return {
    startIdx,
    endIdx,
    count,
    hasNext: count > 0,
  };
}

export function selectNextBatch(
  visibleUsernames: string[],
  current: Record<string, boolean>,
  batchSize: number = MAX_SAFE_TAB_SELECTION
): { next: Record<string, boolean>; range: NextBatchRange; firstUsername: string | null } {
  const range = getNextBatchRange(visibleUsernames, current, batchSize);
  if (!range.hasNext) {
    return { next: current, range, firstUsername: null };
  }
  const slice = visibleUsernames.slice(range.startIdx, range.endIdx);
  const next: Record<string, boolean> = {};
  for (const username of slice) {
    next[username] = true;
  }
  return {
    next,
    range,
    firstUsername: slice[0] ?? null,
  };
}

export function parseAccountRangeInput(raw: string): { start: number; end: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const singleMatch = trimmed.match(/^#?(\d+)$/);
  if (singleMatch) {
    const num = Number.parseInt(singleMatch[1], 10);
    if (!Number.isFinite(num) || num < 1) return null;
    return { start: num, end: num };
  }

  const rangeMatch = trimmed.match(/^#?(\d+)\s*(?:-|–|—|\.\.|to)\s*#?(\d+)$/i);
  if (!rangeMatch) return null;

  const a = Number.parseInt(rangeMatch[1], 10);
  const b = Number.parseInt(rangeMatch[2], 10);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1) return null;

  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

export type SelectRangeResult =
  | {
      ok: true;
      next: Record<string, boolean>;
      start: number;
      end: number;
      requestedEnd: number;
      count: number;
      capped: boolean;
      firstUsername: string | null;
    }
  | {
      ok: false;
      error: string;
    };

export function selectRangeWithCap(
  visibleUsernames: string[],
  rawInput: string,
  capOverridden: boolean,
  maxCap: number = MAX_SAFE_TAB_SELECTION
): SelectRangeResult {
  if (visibleUsernames.length === 0) {
    return { ok: false, error: 'No accounts available on this tab.' };
  }

  const parsed = parseAccountRangeInput(rawInput);
  if (!parsed) {
    return { ok: false, error: 'Enter a valid range like 40-56 or a single number.' };
  }

  if (parsed.start > visibleUsernames.length) {
    return {
      ok: false,
      error: `Start #${parsed.start} is past the last account (#${visibleUsernames.length}).`,
    };
  }

  const start = parsed.start;
  const clampedEnd = Math.min(parsed.end, visibleUsernames.length);
  const requestedCount = clampedEnd - start + 1;
  const capped = !capOverridden && requestedCount > maxCap;
  const end = capped ? start + maxCap - 1 : clampedEnd;

  const slice = visibleUsernames.slice(start - 1, end);
  const next: Record<string, boolean> = {};
  for (const username of slice) {
    next[username] = true;
  }

  return {
    ok: true,
    next,
    start,
    end,
    requestedEnd: clampedEnd,
    count: slice.length,
    capped,
    firstUsername: slice[0] ?? null,
  };
}

/**
 * Opens multiple safe http/https URLs in new tabs from a single user click
 * via anchor elements (no window.open / alert calls).
 */
export function openUrlsInNewTabs(urls: string[]): number {
  const safeUrls = Array.from(
    new Set(
      urls
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u))
    )
  );
  if (safeUrls.length === 0 || typeof document === 'undefined') return 0;

  let opened = 0;
  for (const url of safeUrls) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    opened += 1;
  }
  return opened;
}

export function loadRestorationProgress(archiveId: string): RestorationProgressMap {
  const empty: RestorationProgressMap = {
    restoredPostIds: {},
    refollowedUsernames: {},
    restoredProfileFields: {},
  };
  if (typeof window === 'undefined' || !archiveId) return empty;
  try {
    const raw =
      window.localStorage.getItem(`${STORAGE_PREFIX}${archiveId}`) ||
      window.localStorage.getItem(`${LEGACY_STORAGE_PREFIX}${archiveId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<RestorationProgressMap>;
    return {
      restoredPostIds: parsed.restoredPostIds || {},
      refollowedUsernames: parsed.refollowedUsernames || {},
      restoredProfileFields: parsed.restoredProfileFields || {},
    };
  } catch {
    return empty;
  }
}

export function saveRestorationProgress(
  archiveId: string,
  progress: RestorationProgressMap
): void {
  if (typeof window === 'undefined' || !archiveId) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${archiveId}`, JSON.stringify(progress));
  } catch {
    // Ignore quota errors gracefully
  }
}
