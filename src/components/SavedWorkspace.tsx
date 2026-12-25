import { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Search } from 'lucide-react';
import type { SavedItem } from '../types/archive';
import { formatTimestamp } from '../utils/encoding';
import { copyTextToClipboard } from '../utils/clipboardAndDownload';

interface SavedWorkspaceProps {
  items: SavedItem[];
}

export function SavedWorkspace({ items }: SavedWorkspaceProps) {
  const [selectedCollection, setSelectedCollection] = useState<string>('__all__');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const collections = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.collectionName, (counts.get(item.collectionName) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCollection !== '__all__' && item.collectionName !== selectedCollection) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.collectionName} ${item.href}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCollection, search]);

  const handleCopy = async (id: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const handleCopyAllLinks = async () => {
    const links = filtered
      .map((item) => item.href)
      .filter(Boolean)
      .join('\n');
    if (!links) return;
    await handleCopy('__all_links__', links);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Saved Posts & Links
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {items.length} bookmarked posts across {collections.length}{' '}
            {collections.length === 1 ? 'collection' : 'collections'}
          </p>
        </div>

        {filtered.some((i) => i.href) && (
          <button
            type="button"
            onClick={handleCopyAllLinks}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors whitespace-nowrap"
          >
            {copiedId === '__all_links__' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied All Links</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Copy All Links</span>
              </>
            )}
          </button>
        )}
      </div>

      {items.length > 0 && (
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
              placeholder="Search saved creators or collections..."
              aria-label="Search saved items"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-2 focus:outline-blue-500"
            />
          </div>

          {collections.length > 1 && (
            <div
              role="group"
              aria-label="Filter by saved collection"
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setSelectedCollection('__all__')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedCollection === '__all__'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                All ({items.length})
              </button>
              {collections.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSelectedCollection(name)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedCollection === name
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {name} ({count})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2 max-w-lg mx-auto">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {items.length === 0
                ? 'No saved posts or collections found in this export ZIP'
                : 'No saved items match your search'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {items.length === 0
                ? 'Meta includes saved_posts and saved_collections when "Saved" is selected under Your Instagram Activity in Download Your Information. Check Import & Activity → ZIP Files to inspect included files.'
                : 'Try clearing your search or switching back to All collections.'}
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
              {filtered.map((item) => (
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
                            aria-label={`Copy saved link for ${item.title}`}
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
                            aria-label={`Open saved post by ${item.title}`}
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
    </div>
  );
}
