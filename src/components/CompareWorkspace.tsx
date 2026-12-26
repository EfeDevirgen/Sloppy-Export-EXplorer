import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  ParsedInstagramArchive,
  ProcessingProgress,
  RestorationProgressMap,
  WorkspaceSection,
} from '../types/archive';
import {
  compareInstagramArchives,
  type ComparedAccount,
} from '../utils/archiveComparison';
import { formatBytes, formatIsoDatePrefix, formatTimestamp } from '../utils/encoding';
import {
  copyTextToClipboard,
  enforceSelectionCap,
  getNextBatchRange,
  MAX_SAFE_TAB_SELECTION,
  openUrlsInNewTabs,
  selectAllWithCap,
  selectNextBatch,
  selectRangeWithCap,
  toggleHandleWithCap,
  triggerBlobDownload,
} from '../utils/clipboardAndDownload';
import { BulkSelectionBar } from './BulkSelectionBar';

interface CompareWorkspaceProps {
  oldArchive: ParsedInstagramArchive;
  newArchive: ParsedInstagramArchive | null;
  newArchiveProgress: ProcessingProgress;
  restoration: RestorationProgressMap;
  isLoadingSampleNew: boolean;
  onSelectNewZipFile: (file: File) => void;
  onLoadSampleNewZip: () => void;
  onClearNewArchive: () => void;
  onSwapArchives: () => void;
  onToggleRefollowed: (username: string) => void;
  onMarkManyRefollowed?: (usernames: string[]) => void;
  onToggleRestoredPost: (postId: string) => void;
  onSyncMigratedToChecklist: (followedUsernames: string[], matchedPostIds: string[]) => void;
  onNavigateSection: (section: WorkspaceSection) => void;
}

type CompareTab =
  | 'missing_following'
  | 'already_followed'
  | 'new_only'
  | 'unreconnected_followers'
  | 'missing_close_friends'
  | 'missing_saved'
  | 'missing_posts';

type MissingFilter = 'all' | 'priority' | 'pending';

export function CompareWorkspace({
  oldArchive,
  newArchive,
  newArchiveProgress,
  restoration,
  isLoadingSampleNew,
  onSelectNewZipFile,
  onLoadSampleNewZip,
  onClearNewArchive,
  onSwapArchives,
  onToggleRefollowed,
  onMarkManyRefollowed,
  onToggleRestoredPost,
  onSyncMigratedToChecklist,
  onNavigateSection,
}: CompareWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [activeTab, setActiveTab] = useState<CompareTab>('missing_following');
  const [missingFilter, setMissingFilter] = useState<MissingFilter>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [justSynced, setJustSynced] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedHandles, setSelectedHandles] = useState<Record<string, boolean>>({});
  const [capOverridden, setCapOverridden] = useState(false);
  const [openedNotice, setOpenedNotice] = useState<string | null>(null);

  const isProcessing =
    newArchiveProgress.phase !== 'idle' &&
    newArchiveProgress.phase !== 'complete' &&
    newArchiveProgress.phase !== 'error';

  const comparison = useMemo(() => {
    if (!newArchive) return null;
    return compareInstagramArchives(oldArchive, newArchive);
  }, [oldArchive, newArchive]);

  const unsyncedCount = useMemo(() => {
    if (!comparison) return 0;
    const unsyncedFollows = comparison.alreadyFollowed.filter(
      (a) => !restoration.refollowedUsernames[a.username]
    ).length;
    const unsyncedPosts = comparison.matchedPosts.filter(
      (p) => !restoration.restoredPostIds[p.id]
    ).length;
    return unsyncedFollows + unsyncedPosts;
  }, [comparison, restoration]);

  const activeAccounts = useMemo<ComparedAccount[]>(() => {
    if (!comparison) return [];
    const q = search.trim().toLowerCase().replace(/^@/, '');

    let list: ComparedAccount[] = [];
    if (activeTab === 'missing_following') {
      list = comparison.missingFollowing;
    } else if (activeTab === 'already_followed') {
      list = comparison.alreadyFollowed;
    } else if (activeTab === 'unreconnected_followers') {
      list = comparison.unreconnectedFollowers;
    } else if (activeTab === 'missing_close_friends') {
      list = comparison.missingCloseFriends;
    } else if (activeTab === 'new_only') {
      list = comparison.newOnlyFollowing.map((a) => ({
        ...a,
        wasOldMutual: false,
        wasOldCloseFriend: false,
        followsNewAccount: false,
        priorityRank: 3,
      }));
    }

    return list.filter((acc) => {
      if (activeTab === 'missing_following') {
        if (missingFilter === 'priority' && !acc.wasOldCloseFriend && !acc.wasOldMutual) {
          return false;
        }
        if (missingFilter === 'pending' && restoration.refollowedUsernames[acc.username]) {
          return false;
        }
      }
      if (q && !acc.username.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [comparison, activeTab, missingFilter, search, restoration.refollowedUsernames]);

  const filteredMissingSaved = useMemo(() => {
    if (!comparison) return [];
    const q = search.trim().toLowerCase();
    return comparison.missingSavedItems.filter((item) => {
      if (!q) return true;
      return `${item.title} ${item.collectionName} ${item.href}`.toLowerCase().includes(q);
    });
  }, [comparison, search]);

  const filteredMissingPosts = useMemo(() => {
    if (!comparison) return [];
    const q = search.trim().toLowerCase();
    return comparison.missingPosts.filter((post) => {
      if (!q) return true;
      return `${post.caption} ${post.location || ''}`.toLowerCase().includes(q);
    });
  }, [comparison, search]);

  const visibleUsernames = useMemo(
    () => activeAccounts.map((acc) => acc.username),
    [activeAccounts]
  );

  const selectedVisibleAccounts = useMemo(
    () => activeAccounts.filter((acc) => selectedHandles[acc.username]),
    [activeAccounts, selectedHandles]
  );

  const maxSelectableCount = capOverridden
    ? activeAccounts.length
    : Math.min(activeAccounts.length, MAX_SAFE_TAB_SELECTION);

  const allSelectableSelected =
    maxSelectableCount > 0 && selectedVisibleAccounts.length >= maxSelectableCount;

  const nextBatch = useMemo(
    () => getNextBatchRange(visibleUsernames, selectedHandles, MAX_SAFE_TAB_SELECTION),
    [visibleUsernames, selectedHandles]
  );

  const handleChangeTab = (tab: CompareTab) => {
    setActiveTab(tab);
    setSelectedHandles({});
    setCapOverridden(false);
    setOpenedNotice(null);
  };

  const toggleSelectionMode = () => {
    setSelectionMode((prev) => {
      if (prev) {
        setSelectedHandles({});
        setCapOverridden(false);
        setOpenedNotice(null);
      }
      return !prev;
    });
  };

  const toggleSelectAccount = (username: string) => {
    const result = toggleHandleWithCap(
      selectedHandles,
      username,
      visibleUsernames,
      capOverridden
    );
    if (result.hitCap) {
      setOpenedNotice(
        `Selection capped at ${MAX_SAFE_TAB_SELECTION} accounts. Click "Override ${MAX_SAFE_TAB_SELECTION} Cap" to select more.`
      );
      return;
    }
    setSelectedHandles(result.next);
    setOpenedNotice(null);
  };

  const handleToggleSelectAllOnTab = () => {
    if (allSelectableSelected) {
      setSelectedHandles({});
      setOpenedNotice(null);
      return;
    }
    const result = selectAllWithCap(visibleUsernames, capOverridden);
    setSelectedHandles(result.next);
    if (result.capped) {
      setOpenedNotice(
        `Selected first ${result.count} of ${activeAccounts.length} accounts (safety cap). Click "Override ${MAX_SAFE_TAB_SELECTION} Cap" to select all ${activeAccounts.length}.`
      );
    } else {
      setOpenedNotice(null);
    }
  };

  const handleSelectNextBatch = () => {
    const result = selectNextBatch(visibleUsernames, selectedHandles, MAX_SAFE_TAB_SELECTION);
    if (!result.range.hasNext) return;
    setSelectedHandles(result.next);
    setOpenedNotice(
      `Selected accounts #${result.range.startIdx + 1}–#${result.range.endIdx} of ${activeAccounts.length}.`
    );
    if (result.firstUsername && typeof document !== 'undefined') {
      const row = document.querySelector<HTMLElement>(
        `[data-account-row="${CSS.escape(result.firstUsername)}"]`
      );
      row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleSelectRange = (rangeInput: string): boolean => {
    const result = selectRangeWithCap(
      visibleUsernames,
      rangeInput,
      capOverridden,
      MAX_SAFE_TAB_SELECTION
    );
    if (!result.ok) {
      setOpenedNotice(result.error);
      return false;
    }
    setSelectedHandles(result.next);
    if (result.capped) {
      setOpenedNotice(
        `Range capped to #${result.start}–#${result.end} (${result.count} max). Click "Override ${MAX_SAFE_TAB_SELECTION} Cap" to select through #${result.requestedEnd}.`
      );
    } else {
      setOpenedNotice(
        result.start === result.end
          ? `Selected account #${result.start}.`
          : `Selected accounts #${result.start}–#${result.end} (${result.count}).`
      );
    }
    if (result.firstUsername && typeof document !== 'undefined') {
      const row = document.querySelector<HTMLElement>(
        `[data-account-row="${CSS.escape(result.firstUsername)}"]`
      );
      row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return true;
  };

  const handleToggleOverrideCap = () => {
    setCapOverridden((prev) => {
      const nextOverridden = !prev;
      if (!nextOverridden) {
        setSelectedHandles((curr) =>
          enforceSelectionCap(curr, visibleUsernames, MAX_SAFE_TAB_SELECTION)
        );
      }
      setOpenedNotice(null);
      return nextOverridden;
    });
  };

  const handleOpenSelectedTabs = () => {
    const accountsToOpen = capOverridden
      ? selectedVisibleAccounts
      : selectedVisibleAccounts.slice(0, MAX_SAFE_TAB_SELECTION);
    const urls = accountsToOpen.map((a) => a.href).filter(Boolean);
    const count = openUrlsInNewTabs(urls);
    if (count > 0) {
      setOpenedNotice(
        count > 1
          ? `Opened ${count} profiles in new tabs (if your browser blocked extras, allow pop-ups for this site)`
          : 'Opened 1 profile in a new tab'
      );
      setTimeout(() => setOpenedNotice(null), 5000);
    }
  };

  const handleCopySelected = async () => {
    const text = selectedVisibleAccounts.map((a) => `@${a.username}`).join('\n');
    if (!text) return;
    await handleCopy('__selected__', text);
  };

  const handleMarkSelectedRefollowed = () => {
    const names = selectedVisibleAccounts.map((a) => a.username);
    if (names.length === 0) return;
    if (onMarkManyRefollowed) {
      onMarkManyRefollowed(names);
    } else {
      for (const name of names) {
        if (!restoration.refollowedUsernames[name]) onToggleRefollowed(name);
      }
    }
  };

  const handleCopy = async (id: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const handleCopyVisibleHandles = async () => {
    const handles = activeAccounts
      .filter((a) =>
        activeTab === 'missing_following' ? !restoration.refollowedUsernames[a.username] : true
      )
      .map((a) => `@${a.username}`)
      .join('\n');
    if (!handles) return;
    await handleCopy('__bulk_handles__', handles);
  };

  const handleDownloadCsv = () => {
    if (!comparison) return;
    if (activeTab === 'missing_saved') {
      const rows = [
        'Creator / Title,Collection,URL,Saved Date',
        ...filteredMissingSaved.map(
          (item) =>
            `"${item.title.replace(/"/g, '""')}","${item.collectionName.replace(/"/g, '""')}","${item.href}","${formatIsoDatePrefix(item.timestamp)}"`
        ),
      ];
      triggerBlobDownload(
        new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }),
        'instagram_missing_saved_links.csv'
      );
      return;
    }

    const rows = [
      'Username,Profile URL,Old Close Friend,Old Mutual,Follows New Account,Date,Checked Off',
      ...activeAccounts.map((acc) => {
        const checked = restoration.refollowedUsernames[acc.username] ? 'Done' : 'Pending';
        return `"@${acc.username}","${acc.href}",${acc.wasOldCloseFriend ? 'Yes' : 'No'},${acc.wasOldMutual ? 'Yes' : 'No'},${acc.followsNewAccount ? 'Yes' : 'No'},"${formatIsoDatePrefix(acc.timestamp)}",${checked}`;
      }),
    ];
    triggerBlobDownload(
      new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }),
      `instagram_compare_${activeTab}.csv`
    );
  };

  const handleSyncChecklist = () => {
    if (!comparison) return;
    onSyncMigratedToChecklist(
      comparison.alreadyFollowed.map((a) => a.username),
      comparison.matchedPosts.map((p) => p.id)
    );
    setJustSynced(true);
    setTimeout(() => setJustSynced(false), 2200);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onSelectNewZipFile(file);
  };

  const oldLabel = oldArchive.profile.username
    ? `@${oldArchive.profile.username}`
    : oldArchive.fileName;

  const isAccountTab =
    activeTab === 'missing_following' ||
    activeTab === 'already_followed' ||
    activeTab === 'new_only' ||
    activeTab === 'unreconnected_followers' ||
    activeTab === 'missing_close_friends';

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      {/* Hidden file input for new account ZIP */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        aria-label="Select new account Instagram export ZIP"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onSelectNewZipFile(file);
          e.target.value = '';
        }}
      />

      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Compare Old vs New Account
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Find people you followed on {oldLabel} who aren&apos;t followed on your new account yet,
            plus unreconnected followers, close friends, saved links, and posts.
          </p>
        </div>

        {!newArchive && (
          <button
            type="button"
            disabled={isProcessing || isLoadingSampleNew}
            onClick={onLoadSampleNewZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>{isLoadingSampleNew ? 'Building sample ZIP...' : 'Try Sample New Account ZIP'}</span>
          </button>
        )}
      </div>

      {/* Dropzone when New Account ZIP not loaded yet */}
      {!newArchive && (
        <section
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragOver) setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
          }}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-8 transition-colors ${
            isDragOver
              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="max-w-xl mx-auto text-center space-y-5">
            {/* Old -> New visual pairing */}
            <div className="inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-xs">
              <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                Old: {oldLabel}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span className="font-medium text-blue-600 dark:text-blue-400">
                New Account Export (.zip)
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 mb-3">
                <Upload className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Drag and drop your new account&apos;s Instagram export .zip here
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Supports both JSON and HTML Meta exports · Processed 100% locally in memory without
                duplicating photo/video blobs.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Browse New Account ZIP</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Live progress bar while parsing the New Account ZIP */}
      {isProcessing && (
        <section
          aria-label="New account ZIP comparison progress"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="h-4 w-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                Reading new account export: {newArchiveProgress.currentStepLabel}
              </span>
            </div>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {newArchiveProgress.percent}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-500 transition-transform duration-150 origin-left"
              style={{ transform: `scaleX(${newArchiveProgress.percent / 100})` }}
            />
          </div>
        </section>
      )}

      {/* Error banner if New Account ZIP failed */}
      {newArchiveProgress.phase === 'error' && newArchiveProgress.errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 flex items-start gap-3 text-xs text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <div className="space-y-1">
            <p className="font-semibold">Could not read the new account export ZIP</p>
            <p>{newArchiveProgress.errorMessage}</p>
          </div>
        </div>
      )}

      {/* Comparison Dashboard when both Old & New archives are loaded */}
      {comparison && newArchive && (
        <>
          {/* Active Comparison Header Bar */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Old Account
                </div>
                <div className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 truncate">
                  {comparison.oldAccountLabel}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {oldArchive.following.length} following · {formatBytes(oldArchive.fileSizeBytes)}
                </div>
              </div>

              <ArrowRight className="h-4 w-4 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />

              <div className="min-w-0">
                <div className="text-[11px] font-medium uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  New Account
                </div>
                <div className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100 truncate">
                  {comparison.newAccountLabel}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {newArchive.following.length} following · {formatBytes(newArchive.fileSizeBytes)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={unsyncedCount === 0 && !justSynced}
                onClick={handleSyncChecklist}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  justSynced || unsyncedCount === 0
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-blue-600 text-white hover:bg-blue-700 dark:hover:bg-blue-500'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {justSynced
                    ? 'Checklist Synced'
                    : unsyncedCount === 0
                    ? 'All Matched Items Synced'
                    : `Sync ${unsyncedCount} Already Migrated`}
                </span>
              </button>

              <button
                type="button"
                onClick={onSwapArchives}
                title="Swap Old and New accounts"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Swap</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Replace New ZIP</span>
              </button>

              <button
                type="button"
                onClick={onClearNewArchive}
                aria-label="Clear new account export"
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </section>

          {/* 4-Metric Migration Summary Strip */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">Not Yet Followed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {comparison.missingFollowing.length}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {comparison.alreadyFollowed.length} of {oldArchive.following.length} migrated (
                {comparison.stats.followingMigratedPercent}%)
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Followers Not Reconnected
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {comparison.unreconnectedFollowers.length}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {comparison.reconnectedFollowers.length} of {oldArchive.followers.length}{' '}
                reconnected ({comparison.stats.followersReconnectedPercent}%)
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Missing Close Friends
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {comparison.missingCloseFriends.length}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {oldArchive.closeFriends.length - comparison.missingCloseFriends.length} of{' '}
                {oldArchive.closeFriends.length} carried over
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Missing Posts & Saved
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {comparison.missingPosts.length}{' '}
                <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                  / {comparison.missingSavedItems.length}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {comparison.matchedPosts.length} posts · {comparison.alreadySavedItems.length} saved
                matched
              </div>
            </div>
          </section>

          {/* Diff Category Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Compare account categories"
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
            >
              {(
                [
                  {
                    id: 'missing_following',
                    label: `Not Yet Followed (${comparison.missingFollowing.length})`,
                  },
                  {
                    id: 'already_followed',
                    label: `Already Followed (${comparison.alreadyFollowed.length})`,
                  },
                  {
                    id: 'new_only',
                    label: `New Only (${comparison.newOnlyFollowing.length})`,
                  },
                  {
                    id: 'unreconnected_followers',
                    label: `Missing Followers (${comparison.unreconnectedFollowers.length})`,
                  },
                  {
                    id: 'missing_close_friends',
                    label: `Close Friends (${comparison.missingCloseFriends.length})`,
                  },
                  {
                    id: 'missing_saved',
                    label: `Saved (${comparison.missingSavedItems.length})`,
                  },
                  {
                    id: 'missing_posts',
                    label: `Posts (${comparison.missingPosts.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleChangeTab(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search, Sub-Filters, and Bulk Copy/Export Toolbar */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeTab === 'missing_posts'
                    ? 'Search missing post captions or locations...'
                    : activeTab === 'missing_saved'
                    ? 'Search missing saved creators or collections...'
                    : 'Filter by @username...'
                }
                aria-label="Search comparison items"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-2 focus:outline-blue-500"
              />
            </div>

            {activeTab === 'missing_following' && (
              <div
                role="group"
                aria-label="Filter missing following accounts"
                className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'priority', label: 'Close Friends & Mutuals' },
                    { id: 'pending', label: 'Unchecked' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMissingFilter(f.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      missingFilter === f.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {isAccountTab && activeAccounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleSelectionMode}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    selectionMode
                      ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                      : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/80'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{selectionMode ? 'Done Selecting' : 'Select Accounts'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyVisibleHandles}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                >
                  {copiedId === '__bulk_handles__' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>Copied Handles</span>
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
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
              </div>
            )}

            {activeTab === 'missing_saved' && filteredMissingSaved.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      '__bulk_saved__',
                      filteredMissingSaved
                        .map((i) => i.href)
                        .filter(Boolean)
                        .join('\n')
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                >
                  {copiedId === '__bulk_saved__' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>Copied Links</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span>Copy All Links</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
              </div>
            )}
          </div>

          {/* Multi-Select Action Bar for Account Comparison Tabs */}
          {isAccountTab && selectionMode && activeAccounts.length > 0 && (
            <BulkSelectionBar
              visibleCount={activeAccounts.length}
              selectedCount={selectedVisibleAccounts.length}
              allSelectableSelected={allSelectableSelected}
              nextBatch={nextBatch}
              capOverridden={capOverridden}
              copiedSelected={copiedId === '__selected__'}
              notice={openedNotice}
              onToggleSelectAll={handleToggleSelectAllOnTab}
              onSelectNextBatch={handleSelectNextBatch}
              onSelectRange={handleSelectRange}
              onToggleOverrideCap={handleToggleOverrideCap}
              onOpenSelected={handleOpenSelectedTabs}
              onCopySelected={handleCopySelected}
              onMarkSelectedRefollowed={handleMarkSelectedRefollowed}
              onClose={toggleSelectionMode}
            />
          )}

          {/* Account Comparison Table */}
          {isAccountTab && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              {activeAccounts.length === 0 ? (
                <div className="p-10 text-center space-y-2 max-w-lg mx-auto">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {activeTab === 'missing_following' &&
                    comparison.hasOldFollowing &&
                    !comparison.hasNewFollowing
                      ? 'New account export has no following list'
                      : activeTab === 'missing_following' &&
                        comparison.missingFollowing.length === 0 &&
                        comparison.hasOldFollowing
                      ? 'You already follow everyone from your old account!'
                      : 'No accounts in this view'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {activeTab === 'missing_following' &&
                    comparison.hasOldFollowing &&
                    !comparison.hasNewFollowing
                      ? 'Make sure "Followers and following" was selected when exporting your new account from Meta Accounts Center.'
                      : 'Try clearing your search or switching comparison tabs above.'}
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 text-xs font-medium text-slate-500 dark:text-slate-400">
                      {selectionMode && (
                        <th className="py-2.5 pl-4 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={allSelectableSelected}
                            onChange={handleToggleSelectAllOnTab}
                            aria-label="Select all accounts on this tab"
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-red-600 cursor-pointer align-middle"
                          />
                        </th>
                      )}
                      <th className="py-2.5 pl-4 pr-2 w-12 text-right font-mono">#</th>
                      <th className="py-2.5 px-4">Account</th>
                      <th className="py-2.5 px-4">Relationship Context</th>
                      <th className="py-2.5 px-4 text-right">Date</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {activeAccounts.map((acc, index) => {
                      const isDone = Boolean(restoration.refollowedUsernames[acc.username]);
                      const isSelected = Boolean(selectedHandles[acc.username]);
                      const notes: string[] = [];
                      if (acc.wasOldCloseFriend) notes.push('Close Friend');
                      if (acc.wasOldMutual) notes.push('Old Mutual');
                      if (acc.followsNewAccount && activeTab !== 'unreconnected_followers') {
                        notes.push('Follows new account');
                      }
                      if (notes.length === 0) {
                        if (activeTab === 'new_only') notes.push('New account only');
                        else if (activeTab === 'already_followed') notes.push('Followed on both');
                        else if (activeTab === 'unreconnected_followers')
                          notes.push('Not following new account yet');
                        else notes.push('Old account following');
                      }

                      const isPriority = acc.wasOldCloseFriend || acc.wasOldMutual;

                      return (
                        <tr
                          key={`${activeTab}_${acc.id}`}
                          data-account-row={acc.username}
                          onClick={selectionMode ? () => toggleSelectAccount(acc.username) : undefined}
                          className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors ${
                            selectionMode ? 'cursor-pointer' : ''
                          } ${
                            isSelected && selectionMode
                              ? 'bg-red-50/50 dark:bg-red-500/10'
                              : isDone && activeTab === 'missing_following'
                              ? 'bg-emerald-50/20 dark:bg-emerald-500/5'
                              : ''
                          }`}
                        >
                          {selectionMode && (
                            <td
                              className="py-2.5 pl-4 pr-2 w-10"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectAccount(acc.username)}
                                aria-label={`Select @${acc.username}`}
                                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-red-600 cursor-pointer align-middle"
                              />
                            </td>
                          )}
                          <td className="py-2.5 pl-4 pr-2 w-12 text-right font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[13px] font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            @{acc.username}
                          </td>
                          <td
                            className={`py-2.5 px-4 text-xs whitespace-nowrap ${
                              isPriority
                                ? 'text-blue-600 dark:text-blue-400 font-medium'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {notes.join(' · ')}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatTimestamp(acc.timestamp)}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopy(acc.username, `@${acc.username}`)}
                                aria-label={`Copy handle @${acc.username}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors"
                              >
                                {copiedId === acc.username ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>

                              <a
                                href={acc.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open @${acc.username} on Instagram`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors"
                              >
                                <span>Open</span>
                                <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                              </a>

                              {(activeTab === 'missing_following' ||
                                activeTab === 'missing_close_friends') && (
                                <button
                                  type="button"
                                  onClick={() => onToggleRefollowed(acc.username)}
                                  aria-label={`Mark @${acc.username} as re-followed`}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                                    isDone
                                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                  }`}
                                >
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  <span>{isDone ? 'Re-followed' : 'Check off'}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Missing Saved Links Table */}
          {activeTab === 'missing_saved' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              {filteredMissingSaved.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    No missing saved links in this view
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Either all saved links are already on your new account or none matched your
                    search.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4">Creator / Title</th>
                      <th className="py-2.5 px-4">Collection</th>
                      <th className="py-2.5 px-4 text-right">Saved Date</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {filteredMissingSaved.map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {item.collectionName}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatTimestamp(item.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {item.href && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(item.id, item.href)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors"
                                >
                                  {copiedId === item.id ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                                      <span>Copy Link</span>
                                    </>
                                  )}
                                </button>
                                <a
                                  href={item.href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors"
                                >
                                  <span>Open</span>
                                  <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                                </a>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Missing Posts List */}
          {activeTab === 'missing_posts' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {filteredMissingPosts.length === 0 ? (
                <div className="p-10 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    No unreposted feed posts found
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All feed posts from your old archive were matched on the new account (or none
                    matched your search).
                  </p>
                </div>
              ) : (
                filteredMissingPosts.map((post) => {
                  const thumb = post.media[0];
                  const isRestored = Boolean(restoration.restoredPostIds[post.id]);
                  return (
                    <div
                      key={post.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <div className="h-14 w-14 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center border border-slate-200 dark:border-slate-700">
                          {thumb?.objectUrl && thumb.kind === 'image' ? (
                            <img
                              src={thumb.objectUrl}
                              alt={post.caption || 'Missing post'}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="h-5 w-5 text-slate-400 dark:text-slate-500" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatTimestamp(post.creationTimestamp)}
                            {post.location ? ` · ${post.location}` : ''} · {post.media.length}{' '}
                            {post.media.length === 1 ? 'file' : 'files'}
                          </div>
                          <p className="text-sm text-slate-800 dark:text-slate-200 line-clamp-2">
                            {post.caption || (
                              <span className="italic text-slate-400 dark:text-slate-500">
                                No caption
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {post.caption && (
                          <button
                            type="button"
                            onClick={() => handleCopy(post.id, post.caption)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                          >
                            {copiedId === post.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                                <span>Copy Caption</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigateSection('posts')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                        >
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleRestoredPost(post.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            isRestored
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{isRestored ? 'Restored' : 'Mark Done'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
