import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Menu, Upload } from 'lucide-react';
import type {
  AppTheme,
  ParsedInstagramArchive,
  ProcessingProgress,
  RestorationProgressMap,
  StatusLogEntry,
  WorkspaceSection,
} from './types/archive';
import { formatLogTime } from './utils/encoding';
import { parseInstagramZip, revokeArchiveObjectUrls } from './utils/instagramParser';
import { buildOrganizedRestorationZip } from './utils/exportOrganizer';
import {
  createSampleInstagramExportZip,
  createSampleNewAccountExportZip,
} from './utils/sampleExport';
import { compareInstagramArchives } from './utils/archiveComparison';
import {
  loadRestorationProgress,
  saveRestorationProgress,
  triggerBlobDownload,
} from './utils/clipboardAndDownload';
import { Sidebar } from './components/Sidebar';
import { ImportWorkspace } from './components/ImportWorkspace';
import { PostsWorkspace } from './components/PostsWorkspace';
import { StoriesReelsWorkspace } from './components/StoriesReelsWorkspace';
import { ProfileWorkspace } from './components/ProfileWorkspace';
import { FollowingWorkspace } from './components/FollowingWorkspace';
import { SavedWorkspace } from './components/SavedWorkspace';
import { CompareWorkspace } from './components/CompareWorkspace';

const INITIAL_PROGRESS: ProcessingProgress = {
  phase: 'idle',
  percent: 0,
  currentStepLabel: 'Ready to unpack an Instagram export ZIP file',
  processedEntries: 0,
  totalEntries: 0,
  elapsedMs: 0,
  fileName: null,
  fileSizeBytes: 0,
};

const SECTION_LABELS: Record<WorkspaceSection, string> = {
  import: 'Import & Activity',
  posts: 'Posts',
  stories_reels: 'Stories & Reels',
  profile: 'Profile & Bio',
  following: 'Following List',
  saved: 'Saved & Links',
  compare: 'Compare Accounts',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('import');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archive, setArchive] = useState<ParsedInstagramArchive | null>(null);
  const [newArchive, setNewArchive] = useState<ParsedInstagramArchive | null>(null);
  const [progress, setProgress] = useState<ProcessingProgress>(INITIAL_PROGRESS);
  const [newArchiveProgress, setNewArchiveProgress] =
    useState<ProcessingProgress>(INITIAL_PROGRESS);
  const [logs, setLogs] = useState<StatusLogEntry[]>([]);
  const [restoration, setRestoration] = useState<RestorationProgressMap>({
    restoredPostIds: {},
    refollowedUsernames: {},
    restoredProfileFields: {},
  });
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isLoadingSampleNew, setIsLoadingSampleNew] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [windowDragActive, setWindowDragActive] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(() => {
    if (typeof window === 'undefined') return 'dark';
    try {
      const saved =
        window.localStorage.getItem('seex_theme') ||
        window.localStorage.getItem('archivedesk_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'amoled') return saved;
      return 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark' || theme === 'amoled');
    root.classList.toggle('amoled', theme === 'amoled');
    try {
      window.localStorage.setItem('seex_theme', theme);
    } catch {
      // ignore storage restrictions
    }
  }, [theme]);

  const archiveRef = useRef<ParsedInstagramArchive | null>(null);
  const newArchiveRef = useRef<ParsedInstagramArchive | null>(null);
  const activeSectionRef = useRef<WorkspaceSection>(activeSection);
  const dragDepthRef = useRef(0);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    activeSectionRef.current = activeSection;
  }, [activeSection]);

  const appendLog = useCallback((entry: StatusLogEntry) => {
    setLogs((prev) => [...prev, entry]);
  }, []);

  const processZipFile = useCallback(
    async (file: File) => {
      setActiveSection('import');
      setLogs([]);

      try {
        const parsed = await parseInstagramZip(
          file,
          { fileName: file.name, fileSizeBytes: file.size },
          {
            createObjectUrls: true,
            yieldBetweenStages: true,
            onProgress: (nextProgress) => setProgress(nextProgress),
            onLog: (entry) => appendLog(entry),
          }
        );

        // Clean up Object URLs from any previous archive before swapping
        revokeArchiveObjectUrls(archiveRef.current);
        archiveRef.current = parsed;
        setArchive(parsed);
        setRestoration(loadRestorationProgress(parsed.archiveId));
      } catch {
        // Error progress & status log already emitted by parseInstagramZip
      }
    },
    [appendLog]
  );

  const processNewAccountZip = useCallback(
    async (file: File) => {
      try {
        const parsed = await parseInstagramZip(
          file,
          { fileName: file.name, fileSizeBytes: file.size },
          {
            // Keep memory footprint minimal when parsing the comparison archive
            createObjectUrls: false,
            yieldBetweenStages: true,
            onProgress: (nextProgress) => setNewArchiveProgress(nextProgress),
            onLog: (entry) =>
              appendLog({
                ...entry,
                stage: `Compare · ${entry.stage}`,
              }),
          }
        );

        revokeArchiveObjectUrls(newArchiveRef.current);
        newArchiveRef.current = parsed;
        setNewArchive(parsed);
      } catch {
        // Error state already reflected in newArchiveProgress
      }
    },
    [appendLog]
  );

  const handleLoadSampleZip = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const sampleFile = await createSampleInstagramExportZip();
      await processZipFile(sampleFile);
    } finally {
      setIsLoadingSample(false);
    }
  }, [processZipFile]);

  const handleLoadSampleNewZip = useCallback(async () => {
    setIsLoadingSampleNew(true);
    try {
      const sampleFile = await createSampleNewAccountExportZip();
      await processNewAccountZip(sampleFile);
    } finally {
      setIsLoadingSampleNew(false);
    }
  }, [processNewAccountZip]);

  const handleClearNewArchive = useCallback(() => {
    revokeArchiveObjectUrls(newArchiveRef.current);
    newArchiveRef.current = null;
    setNewArchive(null);
    setNewArchiveProgress(INITIAL_PROGRESS);
  }, []);

  const handleSwapArchives = useCallback(() => {
    if (!archiveRef.current || !newArchiveRef.current) return;
    const prevOld = archiveRef.current;
    const prevNew = newArchiveRef.current;
    archiveRef.current = prevNew;
    newArchiveRef.current = prevOld;
    setArchive(prevNew);
    setNewArchive(prevOld);
    setRestoration(loadRestorationProgress(prevNew.archiveId));
  }, []);

  const handleDownloadSampleZip = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const sampleFile = await createSampleInstagramExportZip();
      triggerBlobDownload(sampleFile, sampleFile.name);
      appendLog({
        id: `sample_dl_${Date.now()}`,
        timestamp: formatLogTime(),
        level: 'info',
        stage: 'Sample',
        message: `Downloaded ${sampleFile.name} — drag and drop it onto SEEX to test.`,
      });
    } finally {
      setIsLoadingSample(false);
    }
  }, [appendLog]);

  const handleExportOrganizedZip = useCallback(async () => {
    if (!archive || isExportingZip) return;
    setIsExportingZip(true);

    appendLog({
      id: `export_start_${Date.now()}`,
      timestamp: formatLogTime(),
      level: 'info',
      stage: 'Export',
      message: 'Packaging organized restoration folders (01_Profile through 06_Saved_Posts)...',
    });

    try {
      const blob = await buildOrganizedRestorationZip(archive);
      const baseName = archive.profile.username || 'instagram_archive';
      const outName = `${baseName}_organized_restore.zip`;
      triggerBlobDownload(blob, outName);

      appendLog({
        id: `export_done_${Date.now()}`,
        timestamp: formatLogTime(),
        level: 'success',
        stage: 'Export',
        message: `Created and downloaded ${outName} with chronological post folders & caption.txt files`,
      });
    } catch (err) {
      appendLog({
        id: `export_err_${Date.now()}`,
        timestamp: formatLogTime(),
        level: 'error',
        stage: 'Export',
        message:
          err instanceof Error
            ? `Failed to build organized ZIP: ${err.message}`
            : 'Failed to build organized ZIP.',
      });
    } finally {
      setIsExportingZip(false);
    }
  }, [archive, isExportingZip, appendLog]);

  // Persist restoration progress to localStorage
  useEffect(() => {
    if (archive) {
      saveRestorationProgress(archive.archiveId, restoration);
    }
  }, [archive, restoration]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      revokeArchiveObjectUrls(archiveRef.current);
      revokeArchiveObjectUrls(newArchiveRef.current);
    };
  }, []);

  // Optional ?autostart=1 support to immediately load the sample archive
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      void handleLoadSampleZip();
    }
  }, [handleLoadSampleZip]);

  // Global window drag-and-drop so users can drop a ZIP from anywhere in the desktop app
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragDepthRef.current += 1;
        setWindowDragActive(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setWindowDragActive(false);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        dragDepthRef.current = 0;
        setWindowDragActive(false);
        const file = e.dataTransfer.files[0];
        if (file) {
          if (activeSectionRef.current === 'compare' && archiveRef.current) {
            void processNewAccountZip(file);
          } else {
            void processZipFile(file);
          }
        }
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [processZipFile, processNewAccountZip]);

  const toggleRestoredPost = useCallback((postId: string) => {
    setRestoration((prev) => ({
      ...prev,
      restoredPostIds: {
        ...prev.restoredPostIds,
        [postId]: !prev.restoredPostIds[postId],
      },
    }));
  }, []);

  const toggleRefollowedUser = useCallback((username: string) => {
    setRestoration((prev) => ({
      ...prev,
      refollowedUsernames: {
        ...prev.refollowedUsernames,
        [username]: !prev.refollowedUsernames[username],
      },
    }));
  }, []);

  const toggleRestoredProfileField = useCallback((fieldKey: string) => {
    setRestoration((prev) => ({
      ...prev,
      restoredProfileFields: {
        ...prev.restoredProfileFields,
        [fieldKey]: !prev.restoredProfileFields[fieldKey],
      },
    }));
  }, []);

  const syncMigratedToChecklist = useCallback(
    (followedUsernames: string[], matchedPostIds: string[]) => {
      setRestoration((prev) => {
        const nextRefollowed = { ...prev.refollowedUsernames };
        for (const u of followedUsernames) nextRefollowed[u] = true;
        const nextPosts = { ...prev.restoredPostIds };
        for (const id of matchedPostIds) nextPosts[id] = true;
        return {
          ...prev,
          refollowedUsernames: nextRefollowed,
          restoredPostIds: nextPosts,
        };
      });
    },
    []
  );

  const markManyRefollowed = useCallback((usernames: string[]) => {
    if (usernames.length === 0) return;
    setRestoration((prev) => {
      const next = { ...prev.refollowedUsernames };
      for (const u of usernames) next[u] = true;
      return {
        ...prev,
        refollowedUsernames: next,
      };
    });
  }, []);

  const missingFollowingCount = useMemo(() => {
    if (!archive || !newArchive) return undefined;
    return compareInstagramArchives(archive, newArchive).missingFollowing.length;
  }, [archive, newArchive]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F6F7F9] dark:bg-[#0B1120] amoled:bg-black text-slate-900 dark:text-slate-100">
      {/* Hidden quick file input for header/sidebar upload trigger */}
      <input
        ref={quickFileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        aria-label="Upload Instagram export ZIP"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processZipFile(f);
          e.target.value = '';
        }}
      />

      {/* Sidebar */}
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        archive={archive}
        missingFollowingCount={missingFollowingCount}
        restoration={restoration}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onRequestNewUpload={() => quickFileInputRef.current?.click()}
        theme={theme}
        onChangeTheme={setTheme}
      />

      {/* Main desktop viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar Contract: Breadcrumb on left — 1 primary action on right */}
        <header className="h-14 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span
                title="Sloppy Export EXplorer"
                className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
              >
                SEEX
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            {archive ? (
              <button
                type="button"
                disabled={isExportingZip}
                onClick={handleExportOrganizedZip}
                className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-medium text-white dark:text-slate-950 bg-slate-900 dark:bg-slate-100 rounded-lg hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {isExportingZip ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Packaging ZIP...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sm:hidden">Export ZIP</span>
                    <span className="hidden sm:inline">Export Organized ZIP</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => quickFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Select ZIP File</span>
              </button>
            )}
          </div>
        </header>

        {/* Workspace Content */}
        <main className="flex-1 min-h-0 overflow-y-auto">
          {activeSection === 'import' && (
            <ImportWorkspace
              progress={progress}
              logs={logs}
              archive={archive}
              onSelectZipFile={processZipFile}
              onLoadSampleZip={handleLoadSampleZip}
              onDownloadSampleZip={handleDownloadSampleZip}
              onClearLogs={() => setLogs([])}
              onNavigateSection={setActiveSection}
              isLoadingSample={isLoadingSample}
            />
          )}

          {activeSection === 'posts' && archive && (
            <PostsWorkspace
              posts={archive.posts}
              archivedPosts={archive.archivedPosts}
              hashtags={archive.hashtags}
              restoredPostIds={restoration.restoredPostIds}
              onToggleRestored={toggleRestoredPost}
            />
          )}

          {activeSection === 'stories_reels' && archive && (
            <StoriesReelsWorkspace
              stories={archive.stories}
              reels={archive.reels}
              restoredPostIds={restoration.restoredPostIds}
              onToggleRestored={toggleRestoredPost}
            />
          )}

          {activeSection === 'profile' && archive && (
            <ProfileWorkspace
              profile={archive.profile}
              restoredFields={restoration.restoredProfileFields}
              onToggleFieldRestored={toggleRestoredProfileField}
            />
          )}

          {activeSection === 'following' && archive && (
            <FollowingWorkspace
              following={archive.following}
              followers={archive.followers}
              closeFriends={archive.closeFriends}
              refollowedUsernames={restoration.refollowedUsernames}
              onToggleRefollowed={toggleRefollowedUser}
              onMarkManyRefollowed={markManyRefollowed}
              onOpenCompare={() => setActiveSection('compare')}
            />
          )}

          {activeSection === 'saved' && archive && (
            <SavedWorkspace items={archive.savedItems} />
          )}

          {activeSection === 'compare' && archive && (
            <CompareWorkspace
              oldArchive={archive}
              newArchive={newArchive}
              newArchiveProgress={newArchiveProgress}
              restoration={restoration}
              isLoadingSampleNew={isLoadingSampleNew}
              onSelectNewZipFile={processNewAccountZip}
              onLoadSampleNewZip={handleLoadSampleNewZip}
              onClearNewArchive={handleClearNewArchive}
              onSwapArchives={handleSwapArchives}
              onToggleRefollowed={toggleRefollowedUser}
              onMarkManyRefollowed={markManyRefollowed}
              onToggleRestoredPost={toggleRestoredPost}
              onSyncMigratedToChecklist={syncMigratedToChecklist}
              onNavigateSection={setActiveSection}
            />
          )}
        </main>
      </div>

      {/* Full-window drag-and-drop overlay */}
      {windowDragActive && (
        <div
          aria-live="polite"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none"
        >
          <div className="rounded-2xl border-2 border-dashed border-blue-400 bg-white dark:bg-slate-900 px-10 py-8 text-center shadow-xl max-w-md space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <Upload className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeSection === 'compare' && archive
                ? 'Drop New Account Export ZIP to compare'
                : 'Drop Instagram export ZIP anywhere'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeSection === 'compare' && archive
                ? 'SEEX will compare it against your loaded old account to find missing follows, followers, saved links, and posts.'
                : 'SEEX will unpack posts, captions, stories, profile info, and following lists locally.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
