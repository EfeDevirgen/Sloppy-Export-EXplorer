import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  FolderArchive,
  Image as ImageIcon,
  Layers,
  MapPin,
  Search,
} from 'lucide-react';
import type { HashtagStat, MediaAsset, OrganizedPost } from '../types/archive';
import {
  formatIsoDatePrefix,
  formatTimestamp,
  formatTimestampDateTime,
  slugifyFilename,
} from '../utils/encoding';
import { copyTextToClipboard, triggerBlobDownload } from '../utils/clipboardAndDownload';
import { buildSinglePostZip } from '../utils/exportOrganizer';

interface PostsWorkspaceProps {
  posts: OrganizedPost[];
  archivedPosts: OrganizedPost[];
  hashtags: HashtagStat[];
  restoredPostIds: Record<string, boolean>;
  onToggleRestored: (postId: string) => void;
}

type PostFilter = 'all' | 'pending' | 'restored' | 'carousel' | 'archived';
type PostSort = 'newest' | 'oldest';

function MediaThumbnail({
  asset,
  alt,
  className = '',
}: {
  asset: MediaAsset;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (asset.objectUrl && asset.kind === 'video') {
    return (
      <div className={`relative bg-slate-900 flex items-center justify-center ${className}`}>
        <video
          src={asset.objectUrl}
          className="h-full w-full object-cover"
          muted
          playsInline
        />
        <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
          <Film className="h-3 w-3" aria-hidden="true" />
          Video
        </span>
      </div>
    );
  }

  if (asset.objectUrl && !failed) {
    return (
      <img
        src={asset.objectUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 p-4 text-center ${className}`}
    >
      <ImageIcon className="h-6 w-6 mb-1.5" aria-hidden="true" />
      <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-full">
        {asset.fileName}
      </span>
    </div>
  );
}

export function PostsWorkspace({
  posts,
  archivedPosts,
  hashtags,
  restoredPostIds,
  onToggleRestored,
}: PostsWorkspaceProps) {
  const allPosts = useMemo(() => [...posts, ...archivedPosts], [posts, archivedPosts]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<PostFilter>('all');
  const [sortOrder, setSortOrder] = useState<PostSort>('newest');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(
    () => allPosts[0]?.id ?? null
  );
  const [slideIndex, setSlideIndex] = useState(0);
  const [copiedMode, setCopiedMode] = useState<'caption' | 'with_meta' | 'hashtags' | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allPosts.filter((post) => {
      if (filter === 'pending' && restoredPostIds[post.id]) return false;
      if (filter === 'restored' && !restoredPostIds[post.id]) return false;
      if (filter === 'carousel' && !post.isCarousel) return false;
      if (filter === 'archived' && post.category !== 'archived_post') return false;
      if (q) {
        const hay = `${post.caption} ${post.location || ''} ${formatTimestamp(
          post.creationTimestamp
        )}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      sortOrder === 'newest'
        ? b.creationTimestamp - a.creationTimestamp
        : a.creationTimestamp - b.creationTimestamp
    );
  }, [allPosts, filter, searchQuery, sortOrder, restoredPostIds]);

  const selectedPost = useMemo(() => {
    if (filteredPosts.length === 0) return null;
    const found = filteredPosts.find((p) => p.id === selectedPostId);
    return found || filteredPosts[0];
  }, [filteredPosts, selectedPostId]);

  const safeSlideIndex = selectedPost
    ? Math.min(slideIndex, Math.max(0, selectedPost.media.length - 1))
    : 0;
  const activeAsset = selectedPost?.media[safeSlideIndex] ?? null;

  const handleSelectPost = (postId: string) => {
    setSelectedPostId(postId);
    setSlideIndex(0);
    setCopiedMode(null);
  };

  const handleMarkRestoredAndNext = () => {
    if (!selectedPost) return;
    if (!restoredPostIds[selectedPost.id]) {
      onToggleRestored(selectedPost.id);
    }
    const curIdx = filteredPosts.findIndex((p) => p.id === selectedPost.id);
    const nextUnrestored =
      filteredPosts
        .slice(curIdx + 1)
        .find((p) => !restoredPostIds[p.id] && p.id !== selectedPost.id) ||
      filteredPosts.find((p) => !restoredPostIds[p.id] && p.id !== selectedPost.id);
    if (nextUnrestored) {
      handleSelectPost(nextUnrestored.id);
    }
  };

  const handleCopyAllHashtags = async () => {
    const tagString = hashtags
      .slice(0, 20)
      .map((h) => h.tag)
      .join(' ');
    if (!tagString) return;
    const ok = await copyTextToClipboard(tagString);
    if (ok) {
      setCopiedMode('hashtags');
      setTimeout(() => setCopiedMode(null), 1800);
    }
  };

  const handleCopyCaption = async (includeMeta: boolean) => {
    if (!selectedPost) return;
    let payload = selectedPost.caption || '';
    if (includeMeta) {
      const metaParts = [formatTimestamp(selectedPost.creationTimestamp)];
      if (selectedPost.location) metaParts.push(selectedPost.location);
      const footer = `Originally posted ${metaParts.join(' · ')}`;
      payload = payload ? `${payload}\n\n${footer}` : footer;
    }
    const ok = await copyTextToClipboard(payload);
    if (ok) {
      setCopiedMode(includeMeta ? 'with_meta' : 'caption');
      setTimeout(() => setCopiedMode(null), 1800);
    }
  };

  const handleDownloadCurrentMedia = () => {
    if (!activeAsset?.blob) return;
    const datePrefix = formatIsoDatePrefix(
      selectedPost?.creationTimestamp || activeAsset.creationTimestamp
    );
    triggerBlobDownload(activeAsset.blob, `${datePrefix}_${activeAsset.fileName}`);
  };

  const handleDownloadPostBundle = async () => {
    if (!selectedPost) return;
    setDownloadingZip(true);
    try {
      const idx = filteredPosts.findIndex((p) => p.id === selectedPost.id);
      const blob = await buildSinglePostZip(selectedPost, Math.max(0, idx));
      const datePrefix = formatIsoDatePrefix(selectedPost.creationTimestamp);
      const slug = slugifyFilename(selectedPost.caption, 'post', 24);
      triggerBlobDownload(blob, `${datePrefix}_${slug}.zip`);
    } finally {
      setDownloadingZip(false);
    }
  };

  const restoredCount = useMemo(
    () => allPosts.filter((p) => restoredPostIds[p.id]).length,
    [allPosts, restoredPostIds]
  );

  if (allPosts.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-2">
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          No feed posts found in this archive
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          This export ZIP did not contain any entries in posts_1.json or posts_1.html. Check Stories
          & Reels or the ZIP Files inspector in Import & Activity to inspect what was inside the ZIP.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col xl:flex-row xl:h-full xl:min-h-0">
      {/* Left: Filter bar + scrollable post grid */}
      <div className="flex-1 min-w-0 flex flex-col xl:min-h-0">
        {/* Toolbar */}
        <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Organized Posts
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {allPosts.length} posts total · {restoredCount} marked restored · Click any post to
                copy caption & download slides
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="posts-sort-select"
                className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Order:
              </label>
              <select
                id="posts-sort-select"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as PostSort)}
                className="text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-2 focus:outline-blue-600"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first (repost order)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search captions, hashtags, or locations..."
                aria-label="Search posts"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div
              role="group"
              aria-label="Filter posts"
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'restored', label: 'Restored' },
                  { id: 'carousel', label: 'Carousels' },
                  ...(archivedPosts.length > 0
                    ? [{ id: 'archived' as const, label: `Archived (${archivedPosts.length})` }]
                    : []),
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {hashtags.length > 0 && (
            <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex items-center gap-2 overflow-x-auto min-w-0">
                <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap shrink-0">
                  Top hashtags:
                </span>
                {hashtags.slice(0, 8).map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => setSearchQuery(item.tag)}
                    className="font-mono text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    {item.tag}
                    <span className="text-slate-400 dark:text-slate-500 ml-0.5 tabular-nums">
                      ({item.count})
                    </span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopyAllHashtags}
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium whitespace-nowrap shrink-0"
              >
                {copiedMode === 'hashtags' ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied Hashtags</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Hashtag Set</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Grid */}
        <div className="xl:flex-1 xl:overflow-y-auto p-6">
          {filteredPosts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No posts match your filter
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try clearing your search query or switching back to All posts.
              </p>
            </div>
          ) : (
            <div
              data-testid="posts-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              {filteredPosts.map((post, idx) => {
                const isSelected = selectedPost?.id === post.id;
                const isRestored = Boolean(restoredPostIds[post.id]);
                const cover = post.media[0];
                const captionPreview = post.caption || 'No caption';

                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => handleSelectPost(post.id)}
                    aria-label={`Select post ${idx + 1}: ${captionPreview.slice(0, 50)}`}
                    className={`group text-left rounded-xl border bg-white dark:bg-slate-900 overflow-hidden transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      isSelected
                        ? 'border-blue-600 dark:border-blue-500 ring-1 ring-blue-600 dark:ring-blue-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <MediaThumbnail
                        asset={cover}
                        alt={captionPreview.slice(0, 80)}
                        className="h-full w-full group-hover:scale-[1.02] transition-transform duration-200"
                      />
                      {post.isCarousel && (
                        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md bg-slate-900/80 px-2 py-0.5 text-[11px] font-mono tabular-nums text-white">
                          <Layers className="h-3 w-3" aria-hidden="true" />
                          <span>{post.media.length}</span>
                        </div>
                      )}
                      {isRestored && (
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-md bg-emerald-700/90 px-2 py-0.5 text-[11px] font-medium text-white">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Restored</span>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{formatTimestamp(post.creationTimestamp)}</span>
                        {post.location && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{post.location}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-slate-900 dark:text-slate-100 font-medium line-clamp-2 leading-snug">
                        {captionPreview}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Repost-Ready Inspector */}
      {selectedPost && (
        <aside
          aria-label="Selected post repost inspector"
          className="w-full xl:w-[410px] shrink-0 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col xl:min-h-0"
        >
          <div className="flex items-center justify-between gap-2 px-5 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Repost Inspector
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                {formatTimestampDateTime(selectedPost.creationTimestamp)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onToggleRestored(selectedPost.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  restoredPostIds[selectedPost.id]
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/25'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {restoredPostIds[selectedPost.id] ? 'Restored' : 'Mark as Restored'}
                </span>
              </button>
              {!restoredPostIds[selectedPost.id] && filteredPosts.length > 1 && (
                <button
                  type="button"
                  onClick={handleMarkRestoredAndNext}
                  title="Mark this post restored and jump to the next pending post"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  Done & Next
                </button>
              )}
            </div>
          </div>

          <div className="xl:flex-1 xl:overflow-y-auto p-4 space-y-4">
            {/* Media Preview + Carousel Controls */}
            {activeAsset && (
              <div className="space-y-2">
                <div className="relative aspect-[16/10] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                  {activeAsset.objectUrl && activeAsset.kind === 'video' ? (
                    <video
                      src={activeAsset.objectUrl}
                      controls
                      className="h-full w-full object-contain bg-slate-950"
                    />
                  ) : (
                    <MediaThumbnail
                      asset={activeAsset}
                      alt={selectedPost.caption || activeAsset.fileName}
                      className="h-full w-full"
                    />
                  )}

                  {selectedPost.media.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous slide"
                        disabled={safeSlideIndex === 0}
                        onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 disabled:opacity-30 transition-opacity"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Next slide"
                        disabled={safeSlideIndex === selectedPost.media.length - 1}
                        onClick={() =>
                          setSlideIndex((i) => Math.min(selectedPost.media.length - 1, i + 1))
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 disabled:opacity-30 transition-opacity"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <div className="absolute bottom-2.5 right-2.5 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-mono tabular-nums text-white">
                        {safeSlideIndex + 1} / {selectedPost.media.length}
                      </div>
                    </>
                  )}
                </div>

                {selectedPost.media.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {selectedPost.media.map((slide, sIdx) => (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setSlideIndex(sIdx)}
                        aria-label={`View slide ${sIdx + 1}`}
                        className={`relative h-12 w-12 rounded-md overflow-hidden border shrink-0 transition-opacity ${
                          sIdx === safeSlideIndex
                            ? 'border-blue-600 dark:border-blue-400 ring-1 ring-blue-600 dark:ring-blue-400 opacity-100'
                            : 'border-slate-200 dark:border-slate-700 opacity-65 hover:opacity-100'
                        }`}
                      >
                        <MediaThumbnail
                          asset={slide}
                          alt={`Slide ${sIdx + 1}`}
                          className="h-full w-full"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Metadata line */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              {selectedPost.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                  <span>{selectedPost.location}</span>
                </span>
              )}
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {selectedPost.media.length}{' '}
                {selectedPost.media.length === 1 ? 'file' : 'slides'}
              </span>
              {selectedPost.category === 'archived_post' && (
                <span className="text-slate-500 dark:text-slate-400">Archived post</span>
              )}
            </div>

            {/* Caption copy section */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Caption
                </span>
                <span className="text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                  {selectedPost.caption.length} chars
                </span>
              </div>

              <div
                data-testid="inspector-caption"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-3.5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed select-all max-h-40 overflow-y-auto"
              >
                {selectedPost.caption || (
                  <span className="italic text-slate-400 dark:text-slate-500">
                    No caption recorded for this post.
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!selectedPost.caption}
                  onClick={() => handleCopyCaption(false)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  {copiedMode === 'caption' ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copied Caption</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Caption</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyCaption(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  {copiedMode === 'with_meta' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>Copied with Date</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span>Copy + Date</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Download actions */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Save Media for Upload
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={!activeAsset?.blob}
                  onClick={handleDownloadCurrentMedia}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>
                    {selectedPost.media.length > 1
                      ? `Download Slide ${safeSlideIndex + 1} (${activeAsset?.fileName})`
                      : `Download Media File`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={downloadingZip}
                  onClick={handleDownloadPostBundle}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <FolderArchive className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                  <span>
                    {downloadingZip
                      ? 'Bundling post ZIP...'
                      : 'Download Post Folder (.zip with caption.txt)'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
