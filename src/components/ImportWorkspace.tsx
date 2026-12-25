import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  Info,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  LogLevel,
  ParsedInstagramArchive,
  ProcessingProgress,
  StatusLogEntry,
  WorkspaceSection,
} from '../types/archive';
import { formatBytes } from '../utils/encoding';
import { copyTextToClipboard } from '../utils/clipboardAndDownload';

interface ImportWorkspaceProps {
  progress: ProcessingProgress;
  logs: StatusLogEntry[];
  archive: ParsedInstagramArchive | null;
  onSelectZipFile: (file: File) => void;
  onLoadSampleZip: () => void;
  onDownloadSampleZip: () => void;
  onClearLogs: () => void;
  onNavigateSection: (section: WorkspaceSection) => void;
  isLoadingSample: boolean;
}

export function ImportWorkspace({
  progress,
  logs,
  archive,
  onSelectZipFile,
  onLoadSampleZip,
  onDownloadSampleZip,
  onClearLogs,
  onNavigateSection,
  isLoadingSample,
}: ImportWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [consoleTab, setConsoleTab] = useState<'logs' | 'files'>('logs');
  const [logFilter, setLogFilter] = useState<'all' | LogLevel>('all');
  const [manifestFilter, setManifestFilter] = useState('');
  const [copiedLogs, setCopiedLogs] = useState(false);

  const isBusy =
    progress.phase === 'reading' ||
    progress.phase === 'scanning' ||
    progress.phase === 'parsing' ||
    progress.phase === 'linking_media' ||
    progress.phase === 'organizing' ||
    isLoadingSample;

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return logs;
    return logs.filter((entry) => entry.level === logFilter);
  }, [logs, logFilter]);

  const filteredManifest = useMemo(() => {
    if (!archive?.manifest) return [];
    const q = manifestFilter.trim().toLowerCase();
    if (!q) return archive.manifest;
    return archive.manifest.filter(
      (entry) =>
        entry.normalizedPath.toLowerCase().includes(q) ||
        (entry.category || '').toLowerCase().includes(q)
    );
  }, [archive, manifestFilter]);

  const warningCount = useMemo(
    () => logs.filter((l) => l.level === 'warn').length,
    [logs]
  );
  const errorCount = useMemo(
    () => logs.filter((l) => l.level === 'error').length,
    [logs]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectZipFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectZipFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingOver) setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleCopyLogs = async () => {
    const text = filteredLogs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.stage}] ${l.message}${
            l.detail ? ` — ${l.detail}` : ''
          }`
      )
      .join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1800);
    }
  };

  const statusMeta = useMemo(() => {
    switch (progress.phase) {
      case 'idle':
        return {
          label: 'Waiting for ZIP file',
          tone: 'text-slate-600 dark:text-slate-300',
          barColor: 'bg-slate-300 dark:bg-slate-700',
          icon: FileArchive,
        };
      case 'complete':
        return {
          label: 'Complete',
          tone: 'text-emerald-700 dark:text-emerald-400',
          barColor: 'bg-emerald-600 dark:bg-emerald-500',
          icon: CheckCircle2,
        };
      case 'error':
        return {
          label: 'Import failed',
          tone: 'text-red-700 dark:text-red-400',
          barColor: 'bg-red-600 dark:bg-red-500',
          icon: AlertCircle,
        };
      default:
        return {
          label: 'Organizing archive',
          tone: 'text-blue-700 dark:text-blue-400',
          barColor: 'bg-blue-600 dark:bg-blue-500',
          icon: Loader2,
        };
    }
  }, [progress.phase]);

  const StatusIcon = statusMeta.icon;

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Import Instagram Export ZIP
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Drop your Meta Accounts Center ZIP export to unpack posts, repair caption encoding,
            organize media chronologically, and copy everything onto your new account.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={onLoadSampleZip}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isLoadingSample ? 'Building sample ZIP...' : 'Try Sample Export ZIP'}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onDownloadSampleZip}
            title="Download a realistic Instagram export ZIP file to test dragging and dropping"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download sample .zip</span>
          </button>
        </div>
      </div>

      {/* Primary Focal Anchor: Drag & Drop ZIP Zone */}
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        data-testid="zip-dropzone"
        className={`relative rounded-xl border-2 border-dashed transition-colors bg-white dark:bg-slate-900 ${
          archive && progress.phase === 'complete' ? 'px-5 py-4' : 'px-6 py-10 text-center'
        } ${
          isDraggingOver
            ? 'border-blue-600 dark:border-blue-400 bg-blue-50/40 dark:bg-blue-500/10'
            : progress.phase === 'error'
            ? 'border-red-300 dark:border-red-500/50 bg-red-50/20 dark:bg-red-950/20'
            : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          onChange={handleFileChange}
          aria-label="Choose Instagram export ZIP file"
          className="sr-only"
          id="instagram-zip-input"
        />

        {archive && progress.phase === 'complete' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-lg border shrink-0 ${
                  isDraggingOver
                    ? 'border-blue-300 dark:border-blue-500/40 bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {isDraggingOver
                    ? 'Release to unpack another Instagram ZIP'
                    : 'Drop another Instagram export .zip here to replace current workspace'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Supports JSON & HTML exports · Automatic UTF-8 & emoji caption repair
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Browse ZIP File</span>
            </button>
          </div>
        ) : (
          <div className="mx-auto flex flex-col items-center max-w-md space-y-4">
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-xl border ${
                isDraggingOver
                  ? 'border-blue-300 dark:border-blue-500/40 bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isDraggingOver
                  ? 'Release to unpack Instagram ZIP'
                  : 'Drag and drop your Instagram export .zip here'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports JSON & HTML exports from Meta Accounts Center · Automatically fixes emoji & UTF-8 captions
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                <span>Browse ZIP File</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Error callout */}
      {progress.phase === 'error' && progress.errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-medium text-red-900 dark:text-red-100">Unable to organize this file</p>
            <p className="text-xs text-red-700 dark:text-red-300">{progress.errorMessage}</p>
          </div>
        </div>
      )}

      {/* Progress Panel */}
      <section
        aria-label="Import progress"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <StatusIcon
              className={`h-4 w-4 shrink-0 ${statusMeta.tone} ${
                isBusy ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            />
            <span className={`text-sm font-semibold ${statusMeta.tone}`}>
              {statusMeta.label}
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-sm text-slate-700 dark:text-slate-300 truncate">
              {progress.currentStepLabel}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums shrink-0">
            {progress.totalEntries > 0 && (
              <span>
                {progress.processedEntries} / {progress.totalEntries} files
              </span>
            )}
            {progress.elapsedMs > 0 && <span>{progress.elapsedMs}ms</span>}
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {progress.percent}%
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div
          className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-label="ZIP organization progress"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full rounded-full transition-transform duration-200 origin-left ${statusMeta.barColor}`}
            style={{ transform: `scaleX(${progress.percent / 100})` }}
          />
        </div>

        {progress.fileName && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate">
              Active file:{' '}
              <strong className="font-medium text-slate-700 dark:text-slate-200">
                {progress.fileName}
              </strong>{' '}
              ({formatBytes(progress.fileSizeBytes)})
            </span>
            {archive && (
              <span className="font-mono tabular-nums">
                Format: {archive.stats.detectedFormat.toUpperCase()} · {archive.stats.encodingFixesCount} encoding fixes
              </span>
            )}
          </div>
        )}
      </section>

      {/* Organized Archive Summary Strip */}
      {archive && progress.phase === 'complete' && (
        <section
          aria-label="Organized archive summary"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Archive Ready for Restoration
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {archive.profile.username
                  ? `Organized export for @${archive.profile.username}`
                  : 'All detected posts, stories, profile fields, and following entries are indexed below.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('posts')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white dark:text-slate-950 bg-slate-900 dark:bg-slate-100 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open Organized Posts</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onNavigateSection('posts')}
              className="text-left pr-4 py-1 hover:opacity-80 transition-opacity"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">Feed Posts</div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                {archive.stats.postsCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {archive.posts.filter((p) => p.isCarousel).length} carousels
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('stories_reels')}
              className="text-left md:px-5 py-1 hover:opacity-80 transition-opacity"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">Stories & Reels</div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                {archive.stats.storiesCount + archive.stats.reelsCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {archive.stats.storiesCount}{' '}
                {archive.stats.storiesCount === 1 ? 'story' : 'stories'} ·{' '}
                {archive.stats.reelsCount}{' '}
                {archive.stats.reelsCount === 1 ? 'reel' : 'reels'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('following')}
              className="text-left md:px-5 py-1 pt-3 md:pt-1 hover:opacity-80 transition-opacity"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">Following List</div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                {archive.stats.followingCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {archive.stats.followersCount} followers indexed
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('profile')}
              className="text-left md:pl-5 py-1 pt-3 md:pt-1 hover:opacity-80 transition-opacity"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">Linked Media</div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-0.5">
                {archive.stats.mediaLinkedCount}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {archive.stats.mediaMissingCount === 0
                  ? 'All references matched'
                  : `${archive.stats.mediaMissingCount} missing files`}
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Status Logs & ZIP File Inspector Console */}
      <section
        aria-label="Processing status logs and ZIP file manifest"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90">
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Activity panel view"
              className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs"
            >
              <button
                type="button"
                onClick={() => setConsoleTab('logs')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  consoleTab === 'logs'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Status Logs ({logs.length})
              </button>
              <button
                type="button"
                disabled={!archive}
                onClick={() => setConsoleTab('files')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  consoleTab === 'files'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                ZIP Files ({archive?.manifest.length ?? 0})
              </button>
            </div>
          </div>

          {consoleTab === 'logs' ? (
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter status logs"
                className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs"
              >
                {(
                  [
                    { id: 'all', label: `All (${logs.length})` },
                    { id: 'warn', label: `Warnings (${warningCount})` },
                    { id: 'error', label: `Errors (${errorCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLogFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                      logFilter === tab.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={filteredLogs.length === 0}
                onClick={handleCopyLogs}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                {copiedLogs ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    <span>Copy Logs</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={logs.length === 0 || isBusy}
                onClick={onClearLogs}
                aria-label="Clear status logs"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          ) : (
            <input
              type="search"
              value={manifestFilter}
              onChange={(e) => setManifestFilter(e.target.value)}
              placeholder="Filter ZIP file paths..."
              aria-label="Filter ZIP file paths"
              className="w-56 px-3 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-2 focus:outline-blue-600"
            />
          )}
        </div>

        {consoleTab === 'logs' ? (
          <div
            data-testid="status-log-list"
            className="max-h-72 overflow-y-auto font-mono text-xs divide-y divide-slate-800/80 bg-slate-950 text-slate-200"
          >
            {filteredLogs.length === 0 ? (
              <div className="px-5 py-8 text-center text-slate-400 font-sans text-xs">
                {logs.length === 0
                  ? 'Drop an Instagram ZIP file or load the sample archive above to watch real-time extraction and organization logs here.'
                  : 'No log entries match the selected filter.'}
              </div>
            ) : (
              filteredLogs.map((entry) => {
                const levelStyle =
                  entry.level === 'success'
                    ? 'text-emerald-400'
                    : entry.level === 'warn'
                    ? 'text-amber-400'
                    : entry.level === 'error'
                    ? 'text-red-400'
                    : 'text-sky-400';

                const LevelIcon =
                  entry.level === 'success'
                    ? CheckCircle2
                    : entry.level === 'warn'
                    ? AlertTriangle
                    : entry.level === 'error'
                    ? AlertCircle
                    : Info;

                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-3 px-5 py-2 hover:bg-slate-900/80 transition-colors"
                  >
                    <span className="text-slate-500 tabular-nums shrink-0">
                      {entry.timestamp}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 uppercase tracking-wide font-semibold w-16 shrink-0 ${levelStyle}`}
                    >
                      <LevelIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{entry.level === 'success' ? 'OK' : entry.level}</span>
                    </span>
                    <span className="text-slate-400 w-20 shrink-0 truncate">{entry.stage}</span>
                    <span className="text-slate-100 break-words flex-1">
                      {entry.message}
                      {entry.detail && (
                        <span className="text-slate-400"> · {entry.detail}</span>
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto bg-white dark:bg-slate-950/60">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-4 font-medium">File Path Inside ZIP</th>
                  <th className="py-2 px-4 font-medium">Type</th>
                  <th className="py-2 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredManifest.map((entry) => (
                  <tr key={entry.actualPath} className="hover:bg-slate-50 dark:hover:bg-slate-900/70">
                    <td className="py-2 px-4 font-mono text-slate-800 dark:text-slate-200 break-all">
                      {entry.normalizedPath}
                    </td>
                    <td className="py-2 px-4 text-slate-500 dark:text-slate-400 uppercase font-mono">
                      {entry.kind}
                    </td>
                    <td className="py-2 px-4 text-right whitespace-nowrap font-medium">
                      {entry.status === 'parsed' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Parsed ({entry.category})
                        </span>
                      ) : entry.status === 'media_linked' ? (
                        <span className="text-blue-700 dark:text-blue-400">Media linked</span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Not used</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
