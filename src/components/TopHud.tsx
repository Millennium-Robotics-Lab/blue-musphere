import {
  Compass,
  Database,
  Ellipsis,
  Expand,
  HelpCircle,
  Info,
  ListMusic,
  Minimize2,
  Moon,
  PanelBottom,
  PanelRight,
  Sun,
} from 'lucide-react';
import type { InfoDialog } from './InfoDialogs';
import type { Track, ViewMode } from '@/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface TopHudProps {
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  libraryOpen: boolean;
  onToggleLibrary: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  autoExplore: boolean;
  onToggleAutoExplore: () => void;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  onToggleFullscreen: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenInfo: (dialog: InfoDialog) => void;
  filteredCount: number;
  totalCount: number;
  selected: Track | null;
  playing: boolean;
  isBottomSheet?: boolean;
  isCompactLandscape?: boolean;
}

export function TopHud({
  view,
  onViewChange,
  libraryOpen,
  onToggleLibrary,
  inspectorOpen,
  onToggleInspector,
  autoExplore,
  onToggleAutoExplore,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
  isDark,
  onToggleTheme,
  onOpenInfo,
  filteredCount,
  totalCount,
  selected,
  playing,
  isBottomSheet = false,
  isCompactLandscape = false,
}: TopHudProps) {
  const isFiltered = totalCount > 0 && filteredCount < totalCount;

  return (
    <header
      className={cn(
        'pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-1.5 sm:gap-2',
        'pt-[max(0.5rem,var(--safe-top))] pl-[max(0.5rem,var(--safe-left))] pr-[max(0.5rem,var(--safe-right))] pb-1',
        !isCompactLandscape && 'sm:pt-[max(0.75rem,var(--safe-top))] sm:pl-[max(0.75rem,var(--safe-left))] sm:pr-[max(0.75rem,var(--safe-right))]',
      )}
    >
      {/* Top-Left Floating Capsule: Brand + Library Trigger + View Mode */}
      <div className="hud-surface pointer-events-auto flex min-w-0 items-center gap-0.5 sm:gap-1 rounded-2xl p-1">
        <a
          href="./"
          aria-label="Blue Musphere home"
          className="flex items-center gap-2 rounded-xl px-1.5 sm:px-2.5 py-1.5 text-[13px] font-semibold tracking-tight text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors no-underline shrink-0"
        >
          <span
            aria-hidden="true"
            className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--accent)]/50 bg-[var(--accent-soft)]"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
          </span>
          <span className="hidden sm:inline">Blue Musphere</span>
        </a>

        <span className="hidden min-[360px]:block h-4 w-px bg-[var(--border)] shrink-0" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              id="library-toggle"
              variant="hud"
              size="sm"
              active={libraryOpen}
              aria-expanded={libraryOpen}
              aria-controls="library-drawer"
              aria-label={isFiltered ? `Library (${filteredCount} recordings)` : 'Open library'}
              onClick={onToggleLibrary}
              className="gap-1.5 px-2 sm:px-2.5 shrink-0"
            >
              <ListMusic className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Library</span>
              {isFiltered && (
                <span className="hidden min-[400px]:inline tabular-nums rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-ink)]">
                  {filteredCount}
                </span>
              )}
              <kbd className="hidden md:inline-block rounded border border-[var(--border)] px-1 text-[10px] font-normal text-[var(--ink-muted)]">
                /
              </kbd>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Browse & search tracks (/)</TooltipContent>
        </Tooltip>

        <Select value={view} onValueChange={(v) => onViewChange(v as ViewMode)}>
          <SelectTrigger
            id="view"
            aria-label="Map view"
            className="h-8 min-w-0 flex-1 max-[360px]:justify-center max-[360px]:gap-0 border-transparent bg-transparent hover:bg-[var(--surface-hover)] max-w-[144px] sm:max-w-[205px] px-1.5 sm:px-2.5"
          >
            {isBottomSheet ? (
              <>
                <span className="hidden min-[360px]:inline min-[450px]:hidden">Map</span>
                <span className="hidden min-[450px]:inline"><SelectValue /></span>
              </>
            ) : <SelectValue />}
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value="similarity">Music similarity</SelectItem>
            <SelectItem value="melody">Melody similarity</SelectItem>
            <SelectItem value="game-context" disabled>Game context (researching)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Top-Right Floating Capsule: Track Player/Inspector + Auto-Explore + Dark Mode + More */}
      <div className="hud-surface pointer-events-auto flex items-center gap-0.5 rounded-2xl p-1 shrink-0">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              id="inspector-toggle"
              variant="hud"
              size="sm"
              active={inspectorOpen}
              aria-expanded={inspectorOpen}
              aria-controls="inspector"
              aria-label={inspectorOpen ? 'Hide track player' : 'Open track player'}
              onClick={onToggleInspector}
              className="gap-1.5 px-2 sm:px-2.5 max-w-[170px] sm:max-w-[210px]"
            >
              <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                {isBottomSheet ? <PanelBottom className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
                {playing && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--surface-solid)]"
                  />
                )}
              </span>
              <span className="hidden md:inline truncate">
                {selected ? selected.title : 'Player'}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{inspectorOpen ? 'Hide track player' : 'Open track player & details'}</TooltipContent>
        </Tooltip>

        <span className="mx-0.5 h-4 w-px bg-[var(--border)]" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              id="autopilot"
              variant="hud"
              size="icon"
              active={autoExplore}
              aria-pressed={autoExplore}
              aria-label="Auto-explore: preview tracks every 25 seconds"
              onClick={onToggleAutoExplore}
              className="hidden sm:inline-flex"
            >
              <Compass className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {autoExplore ? 'Stop auto-explore previews (25s)' : 'Auto-explore: preview a similar track every 25 seconds'}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              id="theme-toggle"
              variant="hud"
              size="icon"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              onClick={onToggleTheme}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isDark ? 'Switch to light mode' : 'Switch to dark mode'}</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button id="more-menu" variant="hud" size="icon" aria-label="Atlas options and info" className="relative">
                  <Ellipsis className="h-4 w-4" />
                  {autoExplore && (
                    <span
                      aria-hidden="true"
                      className="sm:hidden absolute right-1 top-1 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--surface-solid)]"
                    />
                  )}
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Atlas info & view</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onToggleAutoExplore} className="sm:hidden">
              <Compass className={cn('h-3.5 w-3.5', autoExplore && 'text-[var(--accent)]')} />
              <span>{autoExplore ? 'Stop auto-explore' : 'Auto-explore (25s)'}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="sm:hidden" />
            {fullscreenSupported && (
              <>
                <DropdownMenuItem id="fullscreen" onSelect={onToggleFullscreen}>
                  {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
                  <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
                  <kbd className="hidden sm:inline-block ml-auto rounded border border-[var(--border)] px-1 text-[10px] text-[var(--ink-muted)]">
                    F
                  </kbd>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem id="audit-button" onSelect={() => onOpenInfo('audit')}>
              <Database className="h-3.5 w-3.5" />
              <span>Data quality</span>
            </DropdownMenuItem>
            <DropdownMenuItem id="method-button" onSelect={() => onOpenInfo('method')}>
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Method & shortcuts</span>
            </DropdownMenuItem>
            <DropdownMenuItem id="about-button" onSelect={() => onOpenInfo('about')}>
              <Info className="h-3.5 w-3.5" />
              <span>About</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
