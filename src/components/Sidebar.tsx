import {
  Archive,
  Bookmark,
  Clapperboard,
  FolderUp,
  GitCompareArrows,
  Grid,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  AppTheme,
  ParsedInstagramArchive,
  RestorationProgressMap,
  WorkspaceSection,
} from '../types/archive';
import { formatBytes } from '../utils/encoding';

interface SidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  archive: ParsedInstagramArchive | null;
  missingFollowingCount?: number;
  restoration: RestorationProgressMap;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onRequestNewUpload: () => void;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  archive,
  missingFollowingCount,
  restoration,
  mobileOpen,
  onCloseMobile,
  onRequestNewUpload,
  theme,
  onChangeTheme,
}: SidebarProps) {
  const totalPosts = archive ? archive.posts.length + archive.archivedPosts.length : 0;
  const totalStoriesReels = archive ? archive.stories.length + archive.reels.length : 0;
  const totalFollowing = archive ? archive.following.length : 0;
  const totalSaved = archive ? archive.savedItems.length : 0;

  const restoredPostsCount = archive
    ? [...archive.posts, ...archive.archivedPosts, ...archive.stories, ...archive.reels].filter(
        (p) => restoration.restoredPostIds[p.id]
      ).length
    : 0;
  const refollowedCount = archive
    ? archive.following.filter((f) => restoration.refollowedUsernames[f.username]).length
    : 0;

  const totalTrackable = totalPosts + totalStoriesReels + totalFollowing;
  const completedTrackable = restoredPostsCount + refollowedCount;
  const restorePercent =
    totalTrackable > 0 ? Math.round((completedTrackable / totalTrackable) * 100) : 0;

  const navItems: Array<{
    id: WorkspaceSection;
    label: string;
    icon: typeof FolderUp;
    count?: number;
    disabled?: boolean;
  }> = [
    {
      id: 'import',
      label: 'Import & Activity',
      icon: FolderUp,
    },
    {
      id: 'posts',
      label: 'Posts',
      icon: Grid,
      count: archive ? totalPosts : undefined,
      disabled: !archive,
    },
    {
      id: 'stories_reels',
      label: 'Stories & Reels',
      icon: Clapperboard,
      count: archive ? totalStoriesReels : undefined,
      disabled: !archive,
    },
    {
      id: 'profile',
      label: 'Profile & Bio',
      icon: User,
      disabled: !archive,
    },
    {
      id: 'following',
      label: 'Following List',
      icon: Users,
      count: archive ? totalFollowing : undefined,
      disabled: !archive,
    },
    {
      id: 'saved',
      label: 'Saved & Links',
      icon: Bookmark,
      count: archive ? totalSaved : undefined,
      disabled: !archive,
    },
    {
      id: 'compare',
      label: 'Compare Accounts',
      icon: GitCompareArrows,
      count: typeof missingFollowingCount === 'number' ? missingFollowingCount : undefined,
      disabled: !archive,
    },
  ];

  const handleNavClick = (section: WorkspaceSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between h-14 px-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0" title="Sloppy Export EXplorer (SEEX)">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 dark:bg-blue-600 text-white shrink-0">
            <Archive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-bold tracking-tight text-slate-900 dark:text-slate-100 text-[15px] whitespace-nowrap">
              SEEX
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
              Sloppy Export EXplorer
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Workspace sections" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : item.disabled
                  ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400'
                      : item.disabled
                      ? 'text-slate-300 dark:text-slate-700'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive
                      ? 'text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-4 shrink-0">
        {archive ? (
          <>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Restoration Progress
                </span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 font-medium">
                  {restorePercent}%
                </span>
              </div>
              <div
                className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                role="progressbar"
                aria-label="Account restoration progress"
                aria-valuenow={restorePercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-blue-600 dark:bg-blue-500 transition-transform duration-200 origin-left"
                  style={{ transform: `scaleX(${restorePercent / 100})` }}
                />
              </div>
              <p
                className="text-xs text-slate-500 dark:text-slate-400 tabular-nums"
                data-testid="restoration-summary"
              >
                {completedTrackable} of {totalTrackable} items restored
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div
                className="text-xs text-slate-600 dark:text-slate-300 truncate"
                title={archive.fileName}
              >
                {archive.fileName}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">
                  {formatBytes(archive.fileSizeBytes)}
                </span>
                <button
                  type="button"
                  onClick={onRequestNewUpload}
                  className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium transition-colors whitespace-nowrap"
                >
                  Load another ZIP
                </button>
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Processed locally in your browser. Your Instagram export ZIP and media never leave your computer.
          </p>
        )}

        {/* Appearance 3-way selector: Light / Dark / AMOLED */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">Theme</div>
          <div
            role="group"
            aria-label="Select application theme"
            className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
          >
            {(
              [
                { id: 'light', label: 'Light' },
                { id: 'dark', label: 'Dark' },
                { id: 'amoled', label: 'AMOLED' },
              ] as const
            ).map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  aria-pressed={active}
                  className={`py-1.5 px-1.5 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[252px] shrink-0 h-full">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
