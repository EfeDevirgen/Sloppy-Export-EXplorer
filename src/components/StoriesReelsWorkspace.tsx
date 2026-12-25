import { useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, Download, Film, Image as ImageIcon } from 'lucide-react';
import type { OrganizedPost } from '../types/archive';
import { formatIsoDatePrefix, formatTimestampDateTime } from '../utils/encoding';
import { copyTextToClipboard, triggerBlobDownload } from '../utils/clipboardAndDownload';

interface StoriesReelsWorkspaceProps {
  stories: OrganizedPost[];
  reels: OrganizedPost[];
  restoredPostIds: Record<string, boolean>;
  onToggleRestored: (postId: string) => void;
}

export function StoriesReelsWorkspace({
  stories,
  reels,
  restoredPostIds,
  onToggleRestored,
}: StoriesReelsWorkspaceProps) {
  const [tab, setTab] = useState<'all' | 'stories' | 'reels'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const items = useMemo(() => {
    if (tab === 'stories') return stories;
    if (tab === 'reels') return reels;
    return [...stories, ...reels].sort((a, b) => b.creationTimestamp - a.creationTimestamp);
  }, [tab, stories, reels]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Stories & Reels
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {stories.length} stories · {reels.length} reels extracted for highlight restoration and re-uploads
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter stories and reels"
          className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
        >
          {(
            [
              { id: 'all', label: `All (${stories.length + reels.length})` },
              { id: 'stories', label: `Stories (${stories.length})` },
              { id: 'reels', label: `Reels (${reels.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-1.5">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No stories or reels in this view
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Meta exports include stories.json and reels.json when Stories or Reels are selected in your export request.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => {
            const asset = item.media[0];
            const isRestored = Boolean(restoredPostIds[item.id]);
            const kindLabel = item.category === 'reel' ? 'Reel' : 'Story';

            return (
              <article
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  {asset?.objectUrl && asset.kind === 'video' ? (
                    <video
                      src={asset.objectUrl}
                      controls
                      className="h-full w-full object-cover bg-slate-950"
                    />
                  ) : asset?.objectUrl ? (
                    <img
                      src={asset.objectUrl}
                      alt={item.caption || `${kindLabel} media`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
                      {asset?.kind === 'video' ? (
                        <Film className="h-6 w-6 mb-1" />
                      ) : (
                        <ImageIcon className="h-6 w-6 mb-1" />
                      )}
                      <span className="text-xs">{asset?.fileName || 'Media unavailable'}</span>
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {kindLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestampDateTime(item.creationTimestamp)}</span>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                      {item.caption || (
                        <span className="italic text-slate-400 dark:text-slate-500">
                          No text caption
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {item.caption && (
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, item.caption)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                            <span>Copy Text</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!asset?.blob}
                      onClick={() => {
                        if (asset?.blob) {
                          triggerBlobDownload(
                            asset.blob,
                            `${formatIsoDatePrefix(item.creationTimestamp)}_${asset.fileName}`
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-40 transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span>Download</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleRestored(item.id)}
                      className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        isRestored
                          ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isRestored ? 'Restored' : 'Mark Done'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
