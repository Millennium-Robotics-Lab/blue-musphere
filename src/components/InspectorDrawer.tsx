import { externalBilibili } from '../../public/bilibili-player.js';
import * as React from 'react';
import { localAudioMode } from '@/lib/local-playback';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Heart,
  ListMusic,
  Repeat,
  RotateCw,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { PassageMatch, PlaybackProvider, SourceEntry, Track, VideoSource, ViewMode } from '@/types';
import type { ViewportLayout } from '@/hooks/useViewportLayout';
import { cn, formatNumber, formatTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

const NO_SOURCE = '__none__';

export function getMobileSheetSplitHeight(viewportWidth: number, viewportHeight: number): number {
  const videoWidth = Math.min(384, Math.max(200, viewportWidth - 24));
  const videoHeight = Math.max(204, Math.round((videoWidth * 9) / 16));
  // Reserve space for the handle, header, touch controls, status and details button.
  return Math.min(viewportHeight - 140, videoHeight + 220);
}

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  viewportLayout: ViewportLayout;
  viewportHeight: number;
  sheetExpanded: boolean;
  onSheetExpandedChange: (expanded: boolean) => void;
  selected: Track | null;
  provider: PlaybackProvider;
  onProviderChange: (provider: PlaybackProvider) => void;
  otherProviderHasDirectSource: boolean;
  sourceEntry: SourceEntry | undefined;
  activeSource: VideoSource | null;
  candidates: VideoSource[];
  playbackStatus: string;
  showRetry: boolean;
  isSaved: boolean;
  loop: boolean;
  autoplay: boolean;
  onToggleSave: () => void;
  onSelectSource: (videoId: string) => void;
  onRetrySource: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onToggleLoop: () => void;
  onToggleAutoplay: () => void;
  view: ViewMode;
  minimumScore: number;
  scoreOptions: number[];
  onMinimumScoreChange: (score: number) => void;
  neighbors: Track[];
  onPlayPassage: (track: Track, start: number) => void;
  onSelectNeighbor: (track: Track) => void;
  videoFrameRef: React.RefObject<HTMLDivElement | null>;
}

export const InspectorDrawer = React.memo(function InspectorDrawer({
  open,
  onClose,
  viewportLayout,
  viewportHeight,
  sheetExpanded,
  onSheetExpandedChange,
  selected,
  provider,
  onProviderChange,
  otherProviderHasDirectSource,
  sourceEntry,
  activeSource,
  candidates,
  playbackStatus,
  showRetry,
  isSaved,
  loop,
  autoplay,
  onToggleSave,
  onSelectSource,
  onRetrySource,
  onPrevious,
  onNext,
  onToggleLoop,
  onToggleAutoplay,
  view,
  minimumScore,
  scoreOptions,
  onMinimumScoreChange,
  neighbors,
  onSelectNeighbor,
  onPlayPassage,
  videoFrameRef,
}: InspectorDrawerProps) {
  const [measurementsOpen, setMeasurementsOpen] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [dragState, setDragState] = React.useState<{
    height: number | null;
    translateY: number;
    revealingDetails: boolean;
  } | null>(null);

  const sheetRef = React.useRef<HTMLElement>(null);
  const handleRef = React.useRef<HTMLDivElement>(null);
  const pinnedRef = React.useRef<HTMLDivElement>(null);
  const suppressNextClickRef = React.useRef(false);
  const prevSheetStateRef = React.useRef<{ open: boolean; expanded: boolean; height: number | null }>({
    open: false,
    expanded: false,
    height: null,
  });

  const isBottomSheet = viewportLayout === 'mobile';
  const isLandscape = viewportLayout === 'landscape';
  const useInlineTransport = isBottomSheet || isLandscape;
  const isDraggingSheet = dragState !== null;

  const dragSessionRef = React.useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    splitHeight: number;
    maxHeight: number;
    moved: boolean;
    deltaY: number;
    wasExpanded: boolean;
  } | null>(null);

  // Reset sheet drag state whenever sheet closes or layout switches
  React.useEffect(() => {
    if (!open || !isBottomSheet) {
      dragSessionRef.current = null;
      suppressNextClickRef.current = false;
      setDragState(null);
    }
  }, [open, isBottomSheet]);

  // Animate mobile bottom-sheet height cleanly between Split (height: auto) and Expanded (dvh length)
  React.useLayoutEffect(() => {
    const el = sheetRef.current;
    const prev = prevSheetStateRef.current;
    if (!el || !isBottomSheet || !open) {
      if (el && !isBottomSheet) {
        el.style.transition = '';
        el.style.height = '';
      }
      prevSheetStateRef.current = { open, expanded: sheetExpanded, height: null };
      return;
    }

    if (isDraggingSheet) {
      prevSheetStateRef.current = {
        open,
        expanded: sheetExpanded,
        height: Math.round(el.getBoundingClientRect().height),
      };
      return;
    }

    const fromHeight = prev.open ? prev.height : null;
    const detentChanged = prev.open && prev.expanded !== sheetExpanded;
    const targetHeight = Math.round(el.getBoundingClientRect().height);

    if (fromHeight !== null && Math.abs(fromHeight - targetHeight) > 2 && (detentChanged || fromHeight !== targetHeight)) {
      const finalCssHeight = sheetExpanded ? 'calc(var(--app-height) - var(--mobile-panel-top))' : `${targetHeight}px`;
      el.style.transition = 'none';
      el.style.height = `${fromHeight}px`;
      // Force reflow so the browser starts the CSS transition from the previous rendered height
      void el.getBoundingClientRect();
      el.style.transition = '';
      el.style.height = finalCssHeight;

      let cleaned = false;
      const finish = () => {
        if (cleaned) return;
        cleaned = true;
        el.removeEventListener('transitionend', onEnd);
        clearTimeout(timer);
        if (!sheetExpanded) el.style.height = '';
        prevSheetStateRef.current = {
          open: true,
          expanded: sheetExpanded,
          height: Math.round(el.getBoundingClientRect().height),
        };
      };
      const onEnd = (ev: TransitionEvent) => {
        if (ev.target === el && ev.propertyName === 'height') finish();
      };
      el.addEventListener('transitionend', onEnd);
      const timer = setTimeout(finish, 260);
      prevSheetStateRef.current = { open: true, expanded: sheetExpanded, height: targetHeight };

      return () => {
        cleaned = true;
        el.removeEventListener('transitionend', onEnd);
        clearTimeout(timer);
        el.style.transition = '';
        if (!sheetExpanded) el.style.height = '';
      };
    }

    prevSheetStateRef.current = { open: true, expanded: sheetExpanded, height: targetHeight };
  }, [isBottomSheet, open, sheetExpanded, isDraggingSheet]);

  const handleSheetPointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isBottomSheet) return;
      if ((event.target as HTMLElement | null)?.closest('button, a, select, input')) return;
      const sheetEl = sheetRef.current;
      if (!sheetEl) return;

      const currentRect = sheetEl.getBoundingClientRect();
      const maxHeight = Math.round(parseFloat(getComputedStyle(sheetEl).maxHeight));
      const handleH = handleRef.current?.getBoundingClientRect().height ?? 16;
      const pinnedH = pinnedRef.current?.getBoundingClientRect().height ?? 310;
      const measuredSplit = sheetExpanded
        ? Math.min(maxHeight, Math.round(handleH + pinnedH + 44))
        : Math.round(currentRect.height);

      dragSessionRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startHeight: Math.round(currentRect.height),
        splitHeight: measuredSplit,
        maxHeight,
        moved: false,
        deltaY: 0,
        wasExpanded: sheetExpanded,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {}
    },
    [isBottomSheet, sheetExpanded],
  );

  const handleSheetPointerMove = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragSessionRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rawDelta = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(rawDelta) > 6) {
      drag.moved = true;
    }
    if (drag.moved) {
      drag.deltaY = rawDelta;
      const targetHeight = drag.startHeight - rawDelta;
      if (targetHeight >= drag.splitHeight) {
        // Smoothly grow/shrink between split and expanded with zero offscreen slide
        const clampedHeight = Math.min(drag.maxHeight, Math.round(targetHeight));
        const overscroll = targetHeight > drag.maxHeight ? -Math.round((targetHeight - drag.maxHeight) * 0.15) : 0;
        setDragState({
          height: clampedHeight,
          translateY: Math.max(-16, overscroll),
          revealingDetails: drag.wasExpanded || clampedHeight > drag.splitHeight + 4,
        });
      } else {
        // Below split height: hold split height and pull sheet down toward dismiss
        setDragState({
          height: drag.splitHeight,
          translateY: Math.round(drag.splitHeight - targetHeight),
          revealingDetails: false,
        });
      }
    }
  }, []);

  const finishSheetDrag = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragSessionRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragSessionRef.current = null;
      const { moved, deltaY, startHeight, splitHeight, wasExpanded } = drag;
      setDragState(null);

      if (!moved) return;
      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);

      const finalHeight = startHeight - deltaY;
      if (!wasExpanded) {
        if (deltaY < -44) onSheetExpandedChange(true);
        else if (deltaY > 72) onClose();
      } else {
        if (finalHeight < splitHeight - 110) onClose();
        else if (deltaY > 44) onSheetExpandedChange(false);
      }
    },
    [onClose, onSheetExpandedChange],
  );

  const isBilibili = provider === 'bilibili';
  const openExternally = isBilibili && externalBilibili;
  const providerName = localAudioMode ? 'Original audio' : isBilibili ? 'Bilibili' : 'YouTube';
  const otherProvider: PlaybackProvider = isBilibili ? 'youtube' : 'bilibili';
  const otherProviderName = isBilibili ? 'YouTube' : 'Bilibili';
  const showSourceChoice = !localAudioMode && (candidates.length >= 2 || !sourceEntry?.selectedSource);
  const embedRefused = !isBilibili && /\(Error (101|150)\)/.test(playbackStatus);
  const showSwitchSuggestion =
    !localAudioMode && otherProviderHasDirectSource && ((showRetry && !isBilibili) || (!activeSource && isBilibili));

  const sourceKindText = localAudioMode ? 'Original audio file' : activeSource
    ? `${activeSource.sourceType === 'official' ? 'Official' : 'Community'}: ${activeSource.channel}${
        isBilibili && activeSource.page && activeSource.page > 1 ? ` · P${activeSource.page}` : ''
      }${activeSource.relatedOnly ? ' · related version' : ''}`
    : sourceEntry?.selectedSource
      ? 'No source selected'
      : 'Related sources only';

  const identityStatusText = !selected
    ? ''
    : selected.titleStatus === 'missing'
      ? 'Missing title; recording ID shown'
      : selected.titleStatus === 'placeholder'
        ? 'Placeholder title; imported credit'
        : 'Title and credit imported; not independently verified';

  const sourceWarningText = localAudioMode ? 'Plays the original audio file directly.' : activeSource
    ? [...(activeSource.warnings || []), 'Audio identity and regional availability are unverified.'].join(' ')
    : sourceEntry?.selectedSource
      ? 'Choose an upload to listen.'
      : `No matching ${providerName} upload for this edit. Choose a related version explicitly${
          otherProviderHasDirectSource ? `, or switch to ${otherProviderName}` : ''
        }.`;

  const sourceNotesText = localAudioMode ? 'Original audio playback.' : [
    ...(sourceEntry?.notes || []),
    `Sources are metadata matches, not verified audio matches. Source labels describe the researched uploader and do not establish upload permission. Measurements describe the original files, not the ${providerName} audio.`,
  ].join(' ');

  const measurement = selected?.measurement;
  const heading = view === 'melody' ? 'Melody matches' : 'Similar music';
  const features = measurement?.features;

  const sheetStyle: React.CSSProperties | undefined = isBottomSheet
    ? {
        maxHeight: 'calc(var(--app-height) - var(--mobile-panel-top))',
        ...(dragState
          ? {
              ...(dragState.height !== null ? { height: `${dragState.height}px` } : undefined),
              ...(dragState.translateY !== 0 ? { translate: `0 ${dragState.translateY}px` } : undefined),
            }
          : sheetExpanded
            ? { height: 'calc(var(--app-height) - var(--mobile-panel-top))' }
            : undefined),
      }
    : undefined;

  // Reveal real details smoothly while dragging upward from Split or shrinking from Expanded
  const showMobileDetails = dragState ? dragState.revealingDetails : sheetExpanded;

  return (
    <aside
      ref={sheetRef}
      id="inspector"
      aria-label={`Track details and ${providerName} player`}
      aria-hidden={!open}
      data-layout={viewportLayout}
      data-sheet-detent={isBottomSheet ? (sheetExpanded ? 'expanded' : 'split') : undefined}
      style={{...sheetStyle, ...(localAudioMode ? {
        bottom: 'var(--dock-clearance, calc(var(--safe-bottom) + 88px))',
        ...(isBottomSheet || isLandscape ? {
          maxHeight: 'calc(var(--app-height) - var(--mobile-panel-top) - var(--dock-clearance, 0px))',
        } : {}),
      } : {})}}
      className={cn(
        'panel-surface fixed z-25 flex flex-col overflow-hidden',
        !isDraggingSheet && 'transition-[transform,translate,opacity,height,visibility] duration-200 ease-out',
        isBottomSheet
          ? cn(
              'inset-x-0 bottom-0 mx-auto w-full max-w-[480px] rounded-t-2xl border-b-0',
              open
                ? 'translate-y-0 opacity-100 pointer-events-auto visible'
                : 'translate-y-[calc(100%+24px)] opacity-0 pointer-events-none invisible',
            )
          : isLandscape
            ? cn(
                'right-[max(0.5rem,var(--safe-right))] top-[var(--mobile-panel-top)] bottom-[max(0.5rem,var(--safe-bottom))] w-[min(360px,calc(50vw-var(--safe-right)))] rounded-2xl',
                open
                  ? 'translate-x-0 opacity-100 pointer-events-auto visible'
                  : 'translate-x-[calc(100%+32px)] opacity-0 pointer-events-none invisible',
              )
            : cn(
                'right-3 top-[60px] bottom-[88px] xl:bottom-[60px] w-[360px] lg:w-[min(380px,calc(100vw-16px))] rounded-2xl',
                open
                  ? 'translate-x-0 opacity-100 pointer-events-auto visible'
                  : 'translate-x-[calc(100%+32px)] opacity-0 pointer-events-none invisible',
              ),
      )}
    >
      {/* Mobile Portrait Bottom-Sheet Grab Handle */}
      <div
        ref={handleRef}
        onPointerDown={handleSheetPointerDown}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={finishSheetDrag}
        onPointerCancel={finishSheetDrag}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (isBottomSheet && !isDraggingSheet) onSheetExpandedChange(!sheetExpanded);
        }}
        className={cn(
          'shrink-0 touch-none select-none cursor-grab active:cursor-grabbing flex flex-col items-center pt-2 pb-1',
          !isBottomSheet && 'hidden',
        )}
      >
        <span aria-hidden="true" className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
      </div>

      {/* Main Content Container (keeps identical React tree path down to #youtube-player across all layouts) */}
      <div
        className={cn(
          'flex-1 min-h-0 flex flex-col',
          isBottomSheet
            ? 'overflow-hidden'
            : cn('subtle-scroll overflow-y-auto', isLandscape ? 'p-2.5' : 'p-3.5'),
        )}
      >
        {/* Top Region: Header + Persistent Player (pinned on mobile portrait so scrolling details never pauses YouTube) */}
        <div
          ref={pinnedRef}
          className={cn(
            isBottomSheet && 'shrink-0 px-3 pb-1',
          )}
        >
          {/* Track Header */}
          <div
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={finishSheetDrag}
            onPointerCancel={finishSheetDrag}
            className={cn('track-header', isBottomSheet && 'touch-none select-none')}
          >
            {useInlineTransport ? (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h1
                    id="title"
                    className={cn(
                      'text-[15px] font-semibold leading-snug tracking-tight text-[var(--ink)]',
                      sheetExpanded || isLandscape ? 'break-words' : 'truncate',
                    )}
                  >
                    {selected?.title || 'Loading…'}
                  </h1>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] leading-tight text-[var(--ink-secondary)]">
                    <p id="artist" className="truncate">
                      {selected ? selected.composer : ''}
                    </p>
                    <span aria-hidden="true" className="text-[var(--ink-muted)]">·</span>
                    <p id="track-number" className="tabular-nums text-[var(--ink-muted)] truncate">
                      {selected
                        ? `OST ${selected.index || selected.number}${
                            selected.recordingLabel ? ` / ${selected.recordingLabel}` : ''
                          } · ${formatTime(selected.duration)}`
                        : 'Loading…'}
                    </p>
                  </div>
                  {selected?.vocalist && (
                    <p id="vocalist" className="mt-0.5 text-[11px] text-[var(--ink-secondary)] truncate">
                      Vocals: {selected.vocalist}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {isBottomSheet && (
                    <Button
                      variant="icon"
                      size="icon"
                      aria-label={sheetExpanded ? 'Collapse track details' : 'Expand track details'}
                      aria-expanded={sheetExpanded}
                      onClick={() => onSheetExpandedChange(!sheetExpanded)}
                      className="h-8 w-8"
                    >
                      {sheetExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                    </Button>
                  )}
                  <Button
                    id="save"
                    variant="icon"
                    size="icon"
                    aria-pressed={isSaved}
                    aria-label={isSaved ? 'Unsave selected track' : 'Save selected track'}
                    onClick={onToggleSave}
                    className={cn(isBottomSheet ? 'h-8 w-8' : 'h-7 w-7', isSaved && 'text-[var(--beacon)]')}
                  >
                    <Heart className={cn('h-4 w-4', isSaved && 'fill-current')} />
                  </Button>
                  <Button
                    id="close-details"
                    variant="icon"
                    size="icon"
                    aria-label="Close track panel"
                    onClick={onClose}
                    className={isBottomSheet ? 'h-8 w-8' : 'h-7 w-7'}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p id="track-number" className="tabular-nums text-[11px] font-medium text-[var(--ink-muted)] truncate">
                    {selected
                      ? `OST ${selected.index || selected.number}${
                          selected.recordingLabel ? ` / ${selected.recordingLabel}` : ''
                        } · ${formatTime(selected.duration)}`
                      : 'Loading…'}
                  </p>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      id="save"
                      variant="icon"
                      size="icon"
                      aria-pressed={isSaved}
                      aria-label={isSaved ? 'Unsave selected track' : 'Save selected track'}
                      onClick={onToggleSave}
                      className={cn('h-7 w-7', isSaved && 'text-[var(--beacon)]')}
                    >
                      <Heart className={cn('h-4 w-4', isSaved && 'fill-current')} />
                    </Button>
                    <Button
                      id="close-details"
                      variant="icon"
                      size="icon"
                      aria-label="Close track panel"
                      onClick={onClose}
                      className="h-7 w-7"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <h1
                  id="title"
                  className={cn(
                    'mt-1 font-semibold leading-snug tracking-tight text-[var(--ink)] break-words',
                    isLandscape ? 'text-[15px]' : 'text-[18px]',
                  )}
                >
                  {selected?.title || 'Loading…'}
                </h1>
                <p id="artist" className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  {selected ? `Composer: ${selected.composer}` : ''}
                </p>
                {selected?.vocalist && (
                  <p id="vocalist" className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                    Vocals: {selected.vocalist}
                  </p>
                )}
              </>
            )}
          </div>

          {/* Persistent Unobstructed Embedded Player (YouTube / Bilibili) */}
          <section className={cn('flex flex-col', isBottomSheet ? 'mt-1' : isLandscape ? 'mt-2' : 'mt-3')} aria-label={`${providerName} playback`}>
            {/* Play Source + Inline Mobile Transport Row (ordered above video on desktop/tablet, directly below video on mobile/landscape) */}
            <div
              className={cn(
                localAudioMode ? 'hidden' : 'flex items-center justify-between gap-2',
                useInlineTransport ? 'order-2 mt-1 flex-wrap gap-1' : 'order-1 mb-2',
              )}
            >
              {!useInlineTransport && (
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">Play source</span>
              )}
              <div
                role="group"
                aria-label="Play source"
                className={cn('provider-switch rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5 shrink-0', localAudioMode ? 'hidden' : 'inline-flex')}
              >
                <button
                  id="provider-youtube"
                  type="button"
                  aria-pressed={!isBilibili}
                  onClick={() => onProviderChange('youtube')}
                  className={cn(
                    'rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                    !isBilibili
                      ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
                  )}
                >
                  YouTube
                </button>
                <button
                  id="provider-bilibili"
                  type="button"
                  aria-pressed={isBilibili}
                  onClick={() => onProviderChange('bilibili')}
                  className={cn(
                    'rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                    isBilibili
                      ? 'bg-[var(--surface-solid)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
                  )}
                >
                  Bilibili
                </button>
              </div>

              {/* Compact Mobile/Landscape Navigation & Playback Mode Controls (replaces stacked TransportDock) */}
              {useInlineTransport && (
                <div className="flex items-center gap-0.5 max-[350px]:gap-0" role="group" aria-label="Track navigation and repeat">
                  <Button
                    variant="icon"
                    size="icon"
                    aria-label="Previous recording" aria-keyshortcuts="P"
                    onClick={onPrevious}
                    className="h-8 w-8"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="icon"
                    size="icon"
                    aria-label="Play similar music" aria-keyshortcuts="N"
                    onClick={onNext}
                    className="h-8 w-8"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="icon"
                    size="icon"
                    active={!isBilibili && loop}
                    disabled={isBilibili}
                    aria-pressed={!isBilibili && loop}
                    aria-label="Loop recording" aria-keyshortcuts="L"
                    onClick={onToggleLoop}
                    className="h-8 w-8"
                  >
                    <Repeat className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="icon"
                    size="icon"
                    active={!isBilibili && autoplay}
                    disabled={isBilibili}
                    aria-pressed={!isBilibili && autoplay}
                    aria-label="Auto-play similar music" aria-keyshortcuts="A"
                    onClick={onToggleAutoplay}
                    className="h-8 w-8"
                  >
                    <ListMusic className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>

            {openExternally && activeSource && (
              <a
                href={activeSource.url}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  'flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-sm font-semibold text-white dark:text-[#08131d] hover:bg-[var(--accent-hover)]',
                  useInlineTransport ? 'order-1' : 'order-2',
                )}
              >
                Open on Bilibili
                {activeSource.page && activeSource.page > 1 ? ` · P${activeSource.page}` : ''}
                <ExternalLink className="size-4" />
              </a>
            )}

            <div
              ref={videoFrameRef}
              className={cn(
                localAudioMode || openExternally ? 'hidden' : 'video-frame',
                useInlineTransport ? 'order-1' : 'order-2',
                isBottomSheet && 'mx-auto max-w-[384px]',
              )}
            >
              <div className={cn('youtube-host', isBilibili && 'hidden')}>
                <div id="youtube-player" />
              </div>
              <div id="bilibili-player-slot" className={cn('bilibili-host', !isBilibili && 'hidden')} />
            </div>

            <div className={cn('order-3 flex items-center justify-between gap-2', isBottomSheet ? (openExternally && 'mt-1') : 'mt-2')}>
              <p
                id="playback-status"
                role="status"
                className={cn('min-w-0 text-xs leading-snug text-[var(--ink-secondary)]', isBottomSheet && !localAudioMode && 'truncate')}
              >
                {playbackStatus}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                {showSwitchSuggestion && (
                  <Button
                    id="switch-provider"
                    variant="default"
                    size="sm"
                    onClick={() => onProviderChange(otherProvider)}
                    className="h-7 px-2.5 text-xs shrink-0"
                  >
                    {isBilibili ? 'YouTube' : 'Try Bilibili'}
                  </Button>
                )}
                {showRetry && (
                  <Button
                    id="retry-source"
                    variant="default"
                    size="sm"
                    disabled={!activeSource}
                    onClick={onRetrySource}
                    className="h-7 px-2.5 text-xs shrink-0"
                  >
                    <RotateCw className="h-3 w-3" />
                    Retry
                  </Button>
                )}
                {isBottomSheet && !showMobileDetails && !openExternally && activeSource && (
                  <a
                    href={activeSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open on ${providerName}`}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--accent-ink)] hover:underline"
                  >
                    <span>{providerName}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Mobile Split-Mode Expand Cue (keeps details discoverable at Split rest without scrolling player offscreen) */}
        {isBottomSheet && !showMobileDetails && (
          <button
            type="button"
            onClick={() => onSheetExpandedChange(true)}
            className="mx-3 mb-[var(--sheet-padding,max(0.5rem,var(--safe-bottom)))] flex shrink-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-left text-xs text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="font-medium text-[var(--ink)] truncate">
                {heading}{neighbors.length > 0 ? ` (${neighbors.length})` : ''} &amp; details
              </span>
            </span>
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
          </button>
        )}

        {/* Lower Details Region (smoothly revealed as sheet grows; independently scrollable when expanded; flows naturally on desktop/tablet/landscape) */}
        <div
          className={cn(
            isBottomSheet
              ? showMobileDetails
                ? 'subtle-scroll flex-1 min-h-0 overflow-y-auto border-t border-[var(--border)] px-3 pt-2.5 pb-[var(--sheet-padding,max(0.75rem,var(--safe-bottom)))]'
                : 'hidden'
              : 'block',
          )}
        >
          {/* Video Source Picker / Badge */}
          {showSourceChoice ? (
            <div className={cn('space-y-1', isBottomSheet ? 'mt-0' : 'mt-2.5')}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {sourceEntry?.selectedSource ? 'Video source' : 'Related sources only'}
                </span>
                {activeSource && !openExternally && (
                  <a
                    id="youtube-link"
                    href={activeSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-ink)] hover:underline"
                  >
                    <span>{embedRefused || showRetry ? `Open on ${providerName}` : providerName}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <Select
                value={activeSource?.videoId || NO_SOURCE}
                onValueChange={(value) => onSelectSource(value === NO_SOURCE ? '' : value)}
              >
                <SelectTrigger id="source-choice" aria-label="Video source" className="w-full">
                  <span id="source-kind" className="truncate">
                    <SelectValue
                      placeholder={sourceEntry?.selectedSource ? 'Choose a source' : 'No matching edit found'}
                    />
                  </span>
                </SelectTrigger>
                <SelectContent align="end" className="w-[min(340px,calc(100vw-1.5rem))]">
                  <SelectItem value={NO_SOURCE}>
                    {sourceEntry?.selectedSource ? 'Choose a source' : 'No matching edit found'}
                  </SelectItem>
                  {candidates.map((candidate) => (
                    <SelectItem key={candidate.videoId} value={candidate.videoId} disabled={candidate.embeddingStatus?.startsWith('blocked')}>
                      {`${candidate.sourceType === 'official' ? 'Official' : 'Community'}: ${candidate.channel}${
                        isBilibili && candidate.page && candidate.page > 1 ? ` · P${candidate.page}` : ''
                      }${candidate.relatedOnly ? ' · related version' : ''}${
                        candidate.embeddingStatus?.startsWith('blocked') ? ' (embedding blocked)' : ''
                      } — ${candidate.title}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className={cn('flex items-center justify-between gap-2 text-xs', isBottomSheet ? 'mt-0' : isLandscape ? 'mt-1' : 'mt-2')}>
              <span
                id="source-kind"
                className={cn(
                  localAudioMode && isLandscape ? 'hidden' : 'inline-flex',
                  'items-center rounded-md px-2 py-0.5 text-[11px] font-medium break-words',
                  activeSource?.sourceType === 'official'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] border border-[var(--border)]',
                )}
              >
                {sourceKindText}
              </span>
              {activeSource && !openExternally && (
                <a
                  id="youtube-link"
                  href={activeSource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-ink)] hover:underline"
                >
                  <span>{embedRefused || showRetry ? `Open on ${providerName}` : providerName}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          {/* Measured Audio Collapsible */}
          <Collapsible open={measurementsOpen} onOpenChange={setMeasurementsOpen} className="mt-4 border-t border-[var(--border)] pt-3">
            <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 py-0.5 text-left text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors cursor-pointer">
              <span>Measured properties of original recording</span>
              <ChevronDown
                className={cn('h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform', measurementsOpen && 'rotate-180')}
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--ink)]">Measured audio</span>
                <span id="measurement-scope">
                  {measurement ? `${measurement.excerpts.length} excerpts` : 'Missing'}
                </span>
              </div>
              <dl id="measurements" className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-xs">
                {features ? (
                  <>
                    <dt className="text-[var(--ink-muted)]">Spectral centroid</dt>
                    <dd className="tabular-nums text-right text-[var(--ink)]">{formatNumber(features.centroidHz)} Hz</dd>
                    <dt className="text-[var(--ink-muted)]">Detected transients</dt>
                    <dd className="tabular-nums text-right text-[var(--ink)]">
                      {formatNumber(features.transientRate, 2)} / s
                    </dd>
                    <dt className="text-[var(--ink-muted)]">Spectral rolloff (85%)</dt>
                    <dd className="tabular-nums text-right text-[var(--ink)]">{formatNumber(features.rolloffHz)} Hz</dd>
                    <dt className="text-[var(--ink-muted)]">Spectral flatness</dt>
                    <dd className="tabular-nums text-right text-[var(--ink)]">
                      {formatNumber(features.spectralFlatness, 3)}
                    </dd>
                  </>
                ) : (
                  <>
                    <dt className="text-[var(--ink-muted)]">Measurement</dt>
                    <dd className="text-right text-[var(--ink-muted)]">Unavailable</dd>
                  </>
                )}
              </dl>
              <p id="measurement-note" className="mt-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                {measurement
                  ? `Median of ${measurement.excerpts.length} sampled excerpts, ${formatNumber(
                      measurement.excerpts.reduce((sum, e) => sum + e.durationSeconds, 0),
                    )} s total. Not emotion, genre, or BPM.`
                  : 'This recording remains in the library but is excluded from the map.'}
              </p>
            </CollapsibleContent>
          </Collapsible>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <label htmlFor="minimum-score" className="text-xs font-medium text-[var(--ink-secondary)]">Minimum score</label>
            <Select value={String(minimumScore)} onValueChange={value => onMinimumScoreChange(Number(value))}>
              <SelectTrigger id="minimum-score" aria-label="Minimum score"
                className="w-24 justify-between tabular-nums pointer-coarse:min-h-11">
                <SelectValue>{minimumScore.toFixed(2)}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {scoreOptions.map(score => (
                  <SelectItem key={score} value={String(score)} className="tabular-nums pointer-coarse:min-h-11">
                    {score.toFixed(2)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="mt-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <h2 className="text-xs font-semibold text-[var(--ink)]">{heading}</h2>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {view === 'melody'
                ? 'Ranked by the stronger match. Lead compares tunes. Arrangement compares chord changes, which different tunes can share.'
                : 'Closest recordings by musical sound. Scores show cosine similarity, not probability.'}
              {view === 'melody' && selected && selected.neighbors.length > neighbors.length &&
                ` Showing the top ${neighbors.length} of ${selected.neighbors.length}.`}
            </p>
            <div id="neighbors" className="mt-2 space-y-1">
              {selected && neighbors.length === 0 && (
                <p role="status" className="rounded-lg bg-[var(--surface-subtle)] p-3 text-xs text-[var(--ink-secondary)]">
                  No matches at or above {minimumScore.toFixed(2)}.
                </p>
              )}
              {selected && neighbors.map(neighbor => (
                <MatchRow key={neighbor.id} selected={selected} neighbor={neighbor}
                  match={selected.passageMatches?.find(n => n.trackId === neighbor.id)}
                  onPlayPassage={onPlayPassage} onSelectNeighbor={onSelectNeighbor} />
              ))}
            </div>
          </div>

          {/* Source Notes & Uncertainty Collapsible */}
          <Collapsible open={notesOpen} onOpenChange={setNotesOpen} className="mt-4 border-t border-[var(--border)] pt-3">
            <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 py-0.5 text-left text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors cursor-pointer">
              <span>Source notes &amp; uncertainty</span>
              <ChevronDown
                className={cn('h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform', notesOpen && 'rotate-180')}
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2.5 space-y-2 text-[11px] leading-relaxed text-[var(--ink-muted)] break-words">
              <p id="identity-status" className="text-[var(--beacon-ink)]">
                {identityStatusText}
              </p>
              <p id="source-warning">{sourceWarningText}</p>
              <p id="youtube-notes">{sourceNotesText}</p>
              <p id="context">
                {selected?.context ? `Imported context: ${selected.context}` : 'No context in the imported source.'}
              </p>
              {selected && (
                <p id="evidence">
                  {`Original-file hash (saved audit): ${
                    selected.quality.hashMatches === true
                      ? 'matches saved metadata'
                      : selected.quality.hashMatches === false
                        ? 'MISMATCH'
                        : 'not checked'
                  }. Sample decode: ${selected.quality.sampleDecode}. Original review status: ${
                    selected.reviewStatus
                  }. Imported title: ${selected.sourceTitle || selected.title}. ${
                    selected.identicalFiles?.length
                      ? `${selected.identicalFiles.length} other library entry has identical file bytes.`
                      : ''
                  }`}
                </p>
              )}
              <a
                id="source"
                href={selected?.sourceUrl || 'https://bluearchive.wiki/wiki/Music'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[var(--accent-ink)] hover:underline"
              >
                <span>Imported source</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </aside>
  );
});

function MatchRow({ selected, neighbor, match, onPlayPassage, onSelectNeighbor }:
  Pick<InspectorDrawerProps, 'onPlayPassage' | 'onSelectNeighbor'> & {
    selected: Track; neighbor: Track; match?: PassageMatch;
  }) {
  const score = selected.musicNeighbors?.find(n => n.trackId === neighbor.id)?.score;
  const subtitle = match?.sameCatalogEntry
    ? `${neighbor.recordingLabel || `OST ${neighbor.index || neighbor.number}`} · Same catalog entry`
    : [neighbor.composer, neighbor.recordingLabel].filter(Boolean).join(' / ');
  return (
    <div>
      <button
        type="button"
        data-track-id={neighbor.id}
        aria-label={`Play ${neighbor.title}, ${neighbor.recordingLabel || `OST ${neighbor.number}`}`}
        onClick={() => onSelectNeighbor(neighbor)}
        className="neighbor flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-transparent px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] hover:border-[var(--border)] transition-colors cursor-pointer"
      >
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-xs font-medium text-[var(--ink)]">{neighbor.title}</strong>
          <small className="mt-0.5 block truncate text-[11px] text-[var(--ink-muted)]">
            {subtitle}
          </small>
        </span>
        <span className="tabular-nums shrink-0 text-[10px] text-[var(--ink-muted)]">
          {!match && <span title="Cosine similarity" className="block text-right font-medium text-[var(--accent-ink)]">{score?.toFixed(3)}</span>}
          #{neighbor.index || neighbor.number}
        </span>
      </button>
      {match?.evidence.map(({ method, score, priority, start, end, otherStart, otherEnd }) => (
        <div key={method} data-method={method} className="px-1.5 pb-2 text-[11px] tabular-nums text-[var(--ink-secondary)]">
          <div className="mb-1 flex items-center gap-1.5 px-1">
            <span aria-hidden="true" className={`link-key ${method}`} />
            <span>{method === 'melody' ? 'Lead' : 'Arrangement'}</span>
            {priority && <span className="truncate text-[var(--ink-muted)]">{method === 'melody' ? 'Strong candidate' : 'Long match'}</span>}
            <span className="ml-auto font-medium text-[var(--accent-ink)]" title={method === 'melody' ? 'Relative alignment score' : 'Chroma alignment score'}>
              {score.toFixed(3)}
            </span>
          </div>
          <div className="flex gap-1">
            {([[selected, start, end], [neighbor, otherStart, otherEnd]] as const)
              .map(([track, start, end], i) => {
                const text = (i ? 'Match ' : 'Here ') + formatTime(start) + '–' + formatTime(end);
                return localAudioMode ? (
                  <button type="button" key={track.id} onClick={() => onPlayPassage(track, start)}
                    aria-label={`Play ${track.title} (${track.recordingLabel || track.number}) from ${formatTime(start)} for ${method === 'melody' ? 'lead' : 'arrangement'} match`}
                    className="flex-1 min-h-11 cursor-pointer rounded-lg bg-[var(--surface-subtle)] text-[var(--accent-ink)] hover:bg-[var(--surface-hover)]">
                    ▶ {text}
                  </button>
                ) : <span className="flex-1 text-center" key={track.id}>{text}</span>;
              })}
          </div>
        </div>
      ))}
    </div>
  );
}
