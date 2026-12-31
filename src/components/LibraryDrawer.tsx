import * as React from 'react';
import { Search, Shuffle, X } from 'lucide-react';
import type { Track } from '@/types';
import type { ViewportLayout } from '@/hooks/useViewportLayout';
import { cn } from '@/lib/utils';
import { composerColor } from '@/lib/composer-colors';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  viewportLayout: ViewportLayout;
  isCoarsePointer: boolean;
  searchFocusNonce: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (value: string) => void;
  composer: string;
  composers: string[];
  onComposerChange: (value: string) => void;
  savedOnly: boolean;
  onSavedOnlyChange: (value: boolean) => void;
  totalCount: number;
  savedCount: number;
  filtered: Track[];
  selectedId: string | null;
  onSelectTrack: (track: Track) => void;
  onShuffle: () => void;
}

const ALL_COMPOSERS = '__all__';

export const LibraryDrawer = React.memo(function LibraryDrawer({
  open,
  onClose,
  viewportLayout,
  isCoarsePointer,
  searchFocusNonce,
  searchInputRef,
  query,
  onQueryChange,
  composer,
  composers,
  onComposerChange,
  savedOnly,
  onSavedOnlyChange,
  totalCount,
  savedCount,
  filtered,
  selectedId,
  onSelectTrack,
  onShuffle,
}: LibraryDrawerProps) {
  const lastFocusNonceRef = React.useRef(searchFocusNonce);
  React.useEffect(() => {
    const focusRequested = searchFocusNonce !== lastFocusNonceRef.current;
    lastFocusNonceRef.current = searchFocusNonce;
    if (!open) {
      if (document.activeElement === searchInputRef.current) {
        searchInputRef.current?.blur();
      }
      return;
    }
    // Avoid popping up the iOS software keyboard when opening the library via touch; keep focus for desktop and `/`.
    if (isCoarsePointer && !focusRequested) return;
    const input = searchInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, [open, isCoarsePointer, searchFocusNonce, searchInputRef]);

  const resultsRef = React.useRef<HTMLDivElement>(null);
  const navigateResults = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const fromSearch = event.target === searchInputRef.current;
    if (event.key !== 'ArrowDown' && (event.key !== 'ArrowUp' || fromSearch)) return;
    const row = event.target as HTMLElement;
    const next = fromSearch
      ? resultsRef.current?.firstElementChild
      : event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling ?? searchInputRef.current;
    if (!(next instanceof HTMLButtonElement || next instanceof HTMLInputElement)) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  };

  const isMobile = viewportLayout === 'mobile';
  const isLandscape = viewportLayout === 'landscape';

  return (
    <aside
      id="library-drawer"
      aria-label="Recording library"
      aria-hidden={!open}
      inert={!open || undefined}
      className={cn(
        'panel-surface fixed z-25 flex flex-col rounded-2xl p-2.5 md:p-3 transition-[transform,translate,opacity] duration-200 ease-out',
        isMobile
          ? 'left-[max(0.5rem,var(--safe-left))] right-[max(0.5rem,var(--safe-right))] mx-auto top-[var(--mobile-panel-top)] bottom-[max(0.5rem,var(--safe-bottom),calc(var(--keyboard-inset,0px)+0.5rem))] max-w-[480px]'
          : isLandscape
            ? 'subtle-scroll overflow-y-auto [&>*]:shrink-0 left-[max(0.5rem,var(--safe-left))] top-[var(--mobile-panel-top)] bottom-[max(0.5rem,var(--safe-bottom),calc(var(--keyboard-inset,0px)+0.5rem))] w-[min(320px,calc(50vw-var(--safe-left)))]'
            : 'left-3 top-[60px] bottom-[max(88px,calc(var(--keyboard-inset,0px)+12px))] xl:bottom-[max(60px,calc(var(--keyboard-inset,0px)+12px))] w-[min(312px,calc(100vw-24px))]',
        open
          ? 'translate-x-0 opacity-100 pointer-events-auto'
          : '-translate-x-[calc(100%+24px)] opacity-0 pointer-events-none',
      )}
    >
      {/* Search + Close on one row so results get maximum vertical room */}
      <div className="flex items-center gap-1.5">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] transition-all">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
          <input
            ref={searchInputRef}
            id="search"
            aria-controls="track-list"
            onKeyDown={navigateResults}
            onBlur={() => {
              if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
            }}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search title, number, or credit"
            aria-label="Search recordings"
            className="w-full min-w-0 bg-transparent text-[16px] md:text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onQueryChange('')}
              className="rounded p-1 md:p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </label>
        <Button
          id="close-library"
          variant="icon"
          size="icon"
          aria-label="Close library"
          onClick={onClose}
          className="h-9 w-9 md:h-8 md:w-8 shrink-0"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Collection Tabs + Composer Filter on one compact row */}
      <div className="mt-2 flex items-center gap-1.5">
        <Tabs
          value={savedOnly ? 'saved' : 'all'}
          onValueChange={(v) => onSavedOnlyChange(v === 'saved')}
          className="shrink-0"
        >
          <TabsList aria-label="Collection" className="w-auto p-0.5">
            <TabsTrigger id="all-tab" value="all" className="flex-none gap-1 px-2 md:px-2.5">
              <span>OST</span>
              <span id="total" className="tabular-nums text-[10px] text-[var(--ink-muted)]">
                {totalCount || '…'}
              </span>
            </TabsTrigger>
            <TabsTrigger id="saved-tab" value="saved" className="flex-none gap-1 px-2 md:px-2.5">
              <span>Saved</span>
              <span id="saved-count" className="tabular-nums text-[10px] text-[var(--ink-muted)]">
                {savedCount}
              </span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Select
          value={composer || ALL_COMPOSERS}
          onValueChange={(value) => onComposerChange(value === ALL_COMPOSERS ? '' : value)}
        >
          <SelectTrigger id="composer" aria-label="Imported composer" className="min-w-0 flex-1">
            <SelectValue placeholder="All credits" />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL_COMPOSERS}>All credits</SelectItem>
            {composers.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Count + Shuffle */}
      <div className="mt-1 flex items-center justify-between px-1 pb-1">
        <span id="results-count" className="tabular-nums text-[11px] text-[var(--ink-muted)]">
          {filtered.length} {filtered.length === 1 ? 'recording' : 'recordings'}
        </span>
        <Button id="shuffle" variant="ghost" size="sm" onClick={onShuffle} className="h-7 px-2 text-[11px]">
          <Shuffle className="h-3 w-3" />
          Random
        </Button>
      </div>

      {/* Track List */}
      <div ref={resultsRef} onKeyDown={navigateResults} id="track-list" aria-label="OST tracks" className="subtle-scroll min-h-0 flex-1 overflow-y-auto pr-0.5 space-y-0.5">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
            {savedOnly
              ? 'No saved recordings match these filters.'
              : 'No recordings match. Clear a filter or try another title.'}
          </p>
        ) : (
          filtered.map((track) => {
            const isActive = track.id === selectedId;
            return (
              <button
                key={track.id}
                type="button"
                data-track-id={track.id}
                aria-label={`Play ${track.title}, OST ${track.number}`}
                onClick={() => onSelectTrack(track)}
                className={cn(
                  'track-row focus-visible:bg-[var(--surface-active)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 min-h-[44px] md:py-1.5 md:min-h-0 text-left transition-colors cursor-pointer',
                  isActive
                    ? 'active bg-[var(--surface-active)] text-[var(--ink)]'
                    : 'hover:bg-[var(--surface-hover)] text-[var(--ink)]',
                )}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: composerColor(track.composer) }}
                />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-[13px] font-medium leading-snug">{track.title}</strong>
                  <small className="mt-0.5 block truncate text-[11px] text-[var(--ink-muted)]">
                    {track.composer}
                    {track.recordingLabel ? ` / ${track.recordingLabel}` : ''}
                    {!track.measurement ? ' / unmeasured' : ''}
                  </small>
                </span>
                <span className="tabular-nums max-w-[44px] truncate text-[10px] text-[var(--ink-muted)]">
                  {track.index || track.number}
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
});
