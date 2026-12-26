import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  ExternalLink,
  Hash,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import {
  MAX_SAFE_TAB_SELECTION,
  type NextBatchRange,
} from '../utils/clipboardAndDownload';

interface BulkSelectionBarProps {
  visibleCount: number;
  selectedCount: number;
  allSelectableSelected: boolean;
  nextBatch: NextBatchRange;
  capOverridden: boolean;
  copiedSelected: boolean;
  notice: string | null;
  onToggleSelectAll: () => void;
  onSelectNextBatch: () => void;
  onSelectRange: (rangeInput: string) => boolean;
  onToggleOverrideCap: () => void;
  onOpenSelected: () => void;
  onCopySelected: () => void;
  onMarkSelectedRefollowed: () => void;
  onClose: () => void;
}

export function BulkSelectionBar({
  visibleCount,
  selectedCount,
  allSelectableSelected,
  nextBatch,
  capOverridden,
  copiedSelected,
  notice,
  onToggleSelectAll,
  onSelectNextBatch,
  onSelectRange,
  onToggleOverrideCap,
  onOpenSelected,
  onCopySelected,
  onMarkSelectedRefollowed,
  onClose,
}: BulkSelectionBarProps) {
  const [rangeText, setRangeText] = useState('');
  const isCappedList = !capOverridden && visibleCount > MAX_SAFE_TAB_SELECTION;

  const nextBatchLabel =
    nextBatch.hasNext && nextBatch.startIdx > 0
      ? `Select Next ${MAX_SAFE_TAB_SELECTION} (#${nextBatch.startIdx + 1}–${nextBatch.endIdx})`
      : `Select Next ${MAX_SAFE_TAB_SELECTION}`;

  const handleRangeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!rangeText.trim()) return;
    onSelectRange(rangeText);
  };

  return (
    <div
      role="region"
      aria-label="Bulk account selection actions"
      className="rounded-xl border border-red-200 dark:border-red-500/35 bg-red-50/60 dark:bg-red-950/25 amoled:bg-red-950/20 px-4 py-3 space-y-2.5"
    >
      {/* Top Row: Selection Controls + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleSelectAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
          >
            {allSelectableSelected ? (
              <>
                <Square className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Deselect All</span>
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                <span>
                  {isCappedList
                    ? `Select First ${MAX_SAFE_TAB_SELECTION} of ${visibleCount}`
                    : `Select All on Tab (${visibleCount})`}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!nextBatch.hasNext}
            onClick={onSelectNextBatch}
            title={
              nextBatch.hasNext
                ? `Select accounts #${nextBatch.startIdx + 1} to #${nextBatch.endIdx}`
                : 'Reached the end of this tab — deselect to start from #1'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap tabular-nums"
          >
            <span>{nextBatchLabel}</span>
            <ArrowRight className="h-3.5 w-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
          </button>

          <span className="text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums pl-0.5">
            {selectedCount} selected
            {!capOverridden ? (
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                / {MAX_SAFE_TAB_SELECTION} max
              </span>
            ) : (
              <span className="text-red-600 dark:text-red-400 font-semibold">
                {' '}
                · Cap overridden
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onOpenSelected}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 border border-red-500 rounded-md hover:bg-red-500 active:bg-red-700 disabled:opacity-40 transition-colors whitespace-nowrap shadow-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Selected ({selectedCount})</span>
          </button>

          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onCopySelected}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {copiedSelected ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Copy Handles</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onMarkSelectedRefollowed}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Mark Re-followed</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit account selection mode"
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Range Selector Row (e.g. 40-56) */}
      <form
        onSubmit={handleRangeSubmit}
        className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Hash
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="text"
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              placeholder="e.g. 40-56"
              aria-label="Select account number range such as 40-56"
              className="w-32 pl-7 pr-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-2 focus:outline-red-500"
            />
          </div>

          <button
            type="submit"
            disabled={!rangeText.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <span>Select Range</span>
          </button>

          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Rows #1–#{visibleCount} on this tab
          </span>
        </div>

        {notice && (
          <p className="text-xs font-medium text-red-700 dark:text-red-300 tabular-nums">
            {notice}
          </p>
        )}
      </form>

      {/* Warning Row Directly Below Open Selected + Bright Red Cap Override Button */}
      <div
        role="status"
        className="pt-2.5 border-t border-red-200/80 dark:border-red-500/25 flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300 min-w-0">
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
            aria-hidden="true"
          />
          <p className="leading-snug">
            {capOverridden ? (
              <>
                <span className="font-semibold text-red-800 dark:text-red-200">
                  Warning — {MAX_SAFE_TAB_SELECTION}-tab cap overridden:
                </span>{' '}
                Opening too many tabs at once can freeze or crash your browser.
              </>
            ) : (
              <>
                <span className="font-semibold text-red-800 dark:text-red-200">Warning:</span>{' '}
                Opening too many tabs at once could freeze or crash your browser. Selection is
                capped at {MAX_SAFE_TAB_SELECTION} accounts max.
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleOverrideCap}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 border border-red-500 rounded-md hover:bg-red-500 active:bg-red-700 transition-colors whitespace-nowrap shadow-xs shrink-0"
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {capOverridden
              ? `Restore ${MAX_SAFE_TAB_SELECTION} Cap`
              : `Override ${MAX_SAFE_TAB_SELECTION} Cap`}
          </span>
        </button>
      </div>
    </div>
  );
}
