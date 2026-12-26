import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  GitCompareArrows,
  Search,
} from 'lucide-react';
import type { FollowingAccount } from '../types/archive';
import { formatIsoDatePrefix, formatTimestamp } from '../utils/encoding';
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
import { analyzeFollowingNetwork, normalizeInstagramHandle } from '../utils/networkAnalysis';
import { BulkSelectionBar } from './BulkSelectionBar';

interface FollowingWorkspaceProps {
  following: FollowingAccount[];
  followers: FollowingAccount[];
  closeFriends: FollowingAccount[];
  refollowedUsernames: Record<string, boolean>;
  onToggleRefollowed: (username: string) => void;
  onMarkManyRefollowed?: (usernames: string[]) => void;
  onOpenCompare?: () => void;
}

type NetworkDataset =
  | 'following'
  | 'not_following_back'
  | 'mutuals'
  | 'close_friends'
  | 'followers';
type FollowingFilter = 'all' | 'remaining' | 'done';

export function FollowingWorkspace({
  following,
  followers,
  closeFriends,
  refollowedUsernames,
  onToggleRefollowed,
  onMarkManyRefollowed,
  onOpenCompare,
}: FollowingWorkspaceProps) {
  const [dataset, setDataset] = useState<NetworkDataset>('following');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FollowingFilter>('all');
  const [copiedUser, setCopiedUser] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedHandles, setSelectedHandles] = useState<Record<string, boolean>>({});
  const [capOverridden, setCapOverridden] = useState(false);
  const [openedNotice, setOpenedNotice] = useState<string | null>(null);

  const { hasFollowersData, followerSet, closeFriendSet, mutuals, notFollowingBack } = useMemo(
    () => analyzeFollowingNetwork(following, followers, closeFriends),
    [following, followers, closeFriends]
  );

  const activeList = useMemo(() => {
    switch (dataset) {
      case 'not_following_back':
        return notFollowingBack;
      case 'close_friends':
        return closeFriends;
      case 'mutuals':
        return mutuals;
      case 'followers':
        return followers;
      default:
        return following;
    }
  }, [dataset, following, notFollowingBack, closeFriends, mutuals, followers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    return activeList.filter((acc) => {
      const done = Boolean(refollowedUsernames[acc.username]);
      if (filter === 'remaining' && done) return false;
      if (filter === 'done' && !done) return false;
      if (q && !acc.username.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeList, search, filter, refollowedUsernames]);

  const refollowedCount = useMemo(
    () => activeList.filter((a) => refollowedUsernames[a.username]).length,
    [activeList, refollowedUsernames]
  );

  const visibleUsernames = useMemo(
    () => filtered.map((acc) => acc.username),
    [filtered]
  );

  const selectedVisibleAccounts = useMemo(
    () => filtered.filter((acc) => selectedHandles[acc.username]),
    [filtered, selectedHandles]
  );

  const maxSelectableCount = capOverridden
    ? filtered.length
    : Math.min(filtered.length, MAX_SAFE_TAB_SELECTION);

  const allSelectableSelected =
    maxSelectableCount > 0 && selectedVisibleAccounts.length >= maxSelectableCount;

  const nextBatch = useMemo(
    () => getNextBatchRange(visibleUsernames, selectedHandles, MAX_SAFE_TAB_SELECTION),
    [visibleUsernames, selectedHandles]
  );

  const handleSelectDataset = (next: NetworkDataset) => {
    setDataset(next);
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
        `Selected first ${result.count} of ${filtered.length} accounts (safety cap). Click "Override ${MAX_SAFE_TAB_SELECTION} Cap" to select all ${filtered.length}.`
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
      `Selected accounts #${result.range.startIdx + 1}–#${result.range.endIdx} of ${filtered.length}.`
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
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedUser('__selected__');
      setTimeout(() => setCopiedUser(null), 1600);
    }
  };

  const handleMarkSelectedRefollowed = () => {
    const names = selectedVisibleAccounts.map((a) => a.username);
    if (names.length === 0) return;
    if (onMarkManyRefollowed) {
      onMarkManyRefollowed(names);
    } else {
      for (const name of names) {
        if (!refollowedUsernames[name]) onToggleRefollowed(name);
      }
    }
  };

  const handleCopyHandle = async (username: string) => {
    const ok = await copyTextToClipboard(`@${username}`);
    if (ok) {
      setCopiedUser(username);
      setTimeout(() => setCopiedUser(null), 1500);
    }
  };

  const handleCopyRemaining = async () => {
    const remaining = activeList
      .filter((a) => !refollowedUsernames[a.username])
      .map((a) => `@${a.username}`)
      .join('\n');
    if (!remaining) return;
    const ok = await copyTextToClipboard(remaining);
    if (ok) {
      setCopiedUser('__bulk__');
      setTimeout(() => setCopiedUser(null), 1800);
    }
  };

  const handleExportCsv = () => {
    const rows = [
      'Username,Profile URL,Date,Follows You Back,Close Friend,Re-followed',
      ...activeList.map((acc) => {
        const key = normalizeInstagramHandle(acc.username);
        const followsBack = hasFollowersData ? (followerSet.has(key) ? 'Yes' : 'No') : 'Unknown';
        const cf = closeFriendSet.has(key) ? 'Yes' : 'No';
        const status = refollowedUsernames[acc.username] ? 'Done' : 'Pending';
        return `"@${acc.username}","${acc.href}","${formatIsoDatePrefix(acc.timestamp)}",${followsBack},${cf},${status}`;
      }),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, `instagram_${dataset}_restore_list.csv`);
  };

  const totalAny = following.length + followers.length + closeFriends.length;

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Following & Network
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {following.length} following
            {hasFollowersData ? ` · ${notFollowingBack.length} not following back` : ''} ·{' '}
            {mutuals.length} mutuals · {closeFriends.length} close friends · {followers.length}{' '}
            followers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeList.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectionMode}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                selectionMode
                  ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                  : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/80'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{selectionMode ? 'Done Selecting' : 'Select Accounts'}</span>
            </button>
          )}

          {onOpenCompare && (
            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors whitespace-nowrap"
            >
              <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Compare with New Account</span>
            </button>
          )}

          {activeList.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCopyRemaining}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
              >
                {copiedUser === '__bulk__' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Copied Remaining Handles</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    <span>Copy Remaining Handles</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Download CSV</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Dataset tabs: compare Following, Not Following Back, Mutuals, Close Friends & Followers */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Select relationship list"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
        >
          {(
            [
              { id: 'following', label: `Following (${following.length})` },
              {
                id: 'not_following_back',
                label: hasFollowersData
                  ? `Not Following Back (${notFollowingBack.length})`
                  : 'Not Following Back (—)',
              },
              { id: 'mutuals', label: `Mutuals (${mutuals.length})` },
              { id: 'close_friends', label: `Close Friends (${closeFriends.length})` },
              { id: 'followers', label: `Followers (${followers.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectDataset(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dataset === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Filter following status"
          className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
        >
          {(
            [
              { id: 'all', label: `All (${activeList.length})` },
              { id: 'remaining', label: `Pending (${activeList.length - refollowedCount})` },
              { id: 'done', label: `Re-followed (${refollowedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Select Action Bar */}
      {selectionMode && filtered.length > 0 && (
        <BulkSelectionBar
          visibleCount={filtered.length}
          selectedCount={selectedVisibleAccounts.length}
          allSelectableSelected={allSelectableSelected}
          nextBatch={nextBatch}
          capOverridden={capOverridden}
          copiedSelected={copiedUser === '__selected__'}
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

      {/* Search */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by @username..."
          aria-label="Filter followed accounts"
          className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-2 focus:outline-blue-500"
        />
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2 max-w-lg mx-auto">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {totalAny === 0
                ? 'No following or followers files found in this export ZIP'
                : dataset === 'not_following_back' && !hasFollowersData && following.length > 0
                ? 'Followers list not found in this export ZIP'
                : dataset === 'not_following_back' &&
                  hasFollowersData &&
                  notFollowingBack.length === 0 &&
                  following.length > 0
                ? 'Everyone you follow follows you back'
                : 'No accounts match this view or filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {totalAny === 0
                ? 'In Meta Accounts Center → Download your information, make sure "Followers and following" is checked. You can inspect the exact files inside your ZIP under Import & Activity → ZIP Files.'
                : dataset === 'not_following_back' && !hasFollowersData && following.length > 0
                ? 'To see who does not follow you back, your export must include both following and followers files (followers_1.json or followers_1.html). Inspect Import & Activity → ZIP Files to check.'
                : dataset === 'not_following_back' &&
                  hasFollowersData &&
                  notFollowingBack.length === 0 &&
                  following.length > 0
                ? `All ${following.length} accounts in your following list also appear in your followers list.`
                : 'Try switching to another tab above or clearing your search filter.'}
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
                <th className="py-2.5 px-4">Connection</th>
                <th className="py-2.5 px-4 text-right">Date</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {filtered.map((acc, index) => {
                const key = normalizeInstagramHandle(acc.username);
                const isDone = Boolean(refollowedUsernames[acc.username]);
                const isSelected = Boolean(selectedHandles[acc.username]);
                const isMutual = followerSet.has(key);
                const isClose = closeFriendSet.has(key);
                const doesNotFollowBack =
                  hasFollowersData && dataset !== 'followers' && !isMutual;

                const relationParts: string[] = [];
                if (isClose) relationParts.push('Close Friend');
                if (isMutual) {
                  relationParts.push('Mutual');
                } else if (doesNotFollowBack) {
                  relationParts.push("Doesn't follow back");
                }
                if (relationParts.length === 0) {
                  relationParts.push(dataset === 'followers' ? 'Follower' : 'Following');
                }

                return (
                  <tr
                    key={acc.id}
                    data-account-row={acc.username}
                    onClick={selectionMode ? () => toggleSelectAccount(acc.username) : undefined}
                    className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors ${
                      selectionMode ? 'cursor-pointer' : ''
                    } ${
                      isSelected && selectionMode
                        ? 'bg-red-50/50 dark:bg-red-500/10'
                        : isDone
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
                        doesNotFollowBack
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {relationParts.join(' · ')}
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
                          onClick={() => handleCopyHandle(acc.username)}
                          aria-label={`Copy handle @${acc.username}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors"
                        >
                          {copiedUser === acc.username ? (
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
