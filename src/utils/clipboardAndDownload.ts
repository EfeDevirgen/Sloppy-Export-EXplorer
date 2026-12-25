import type { RestorationProgressMap } from '../types/archive';

const STORAGE_PREFIX = 'archivedesk_restore_v1_';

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

export function loadRestorationProgress(archiveId: string): RestorationProgressMap {
  const empty: RestorationProgressMap = {
    restoredPostIds: {},
    refollowedUsernames: {},
    restoredProfileFields: {},
  };
  if (typeof window === 'undefined' || !archiveId) return empty;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${archiveId}`);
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
