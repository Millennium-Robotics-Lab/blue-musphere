import { externalBilibili } from '../../public/bilibili-player.js';
import * as React from 'react';
import { localAudioMode } from '@/lib/local-playback';
import { supportsProgrammaticVolume } from '@/lib/platform';
import { ListMusic, Pause, Play, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { YouTubePlayback } from '../../public/youtube-player.js';
import type { PlaybackProvider, Track, VideoSource } from '@/types';
import { cn, formatTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface TransportDockProps {
  visible: boolean;
  provider: PlaybackProvider;
  audioRef: React.RefObject<InstanceType<typeof YouTubePlayback> | null>;
  current: Track | null;
  activeSource: VideoSource | null;
  playing: boolean;
  loop: boolean;
  autoplay: boolean;
  volume: number;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onToggleLoop: () => void;
  onToggleAutoplay: () => void;
  onSeek: (percent: number) => void;
  onVolumeChange: (value: number) => void;
  onOpenInspector: () => void;
}

export const TransportDock = React.memo(function TransportDock({
  visible,
  provider,
  audioRef,
  current,
  activeSource,
  playing,
  loop,
  autoplay,
  volume,
  onTogglePlay,
  onPrevious,
  onNext,
  onToggleLoop,
  onToggleAutoplay,
  onSeek,
  onVolumeChange,
  onOpenInspector,
}: TransportDockProps) {
  const [elapsed, setElapsed] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const isBilibili = provider === 'bilibili';
  const showVolumeControl = React.useMemo(supportsProgrammaticVolume, []);

  React.useEffect(() => {
    if (isBilibili) {
      setElapsed(0);
      setDuration(activeSource?.videoDurationSeconds || 0);
      return;
    }
    const player = audioRef.current;
    if (!player) return;
    const sync = () => {
      setElapsed(player.currentTime);
      setDuration(player.duration);
    };
    sync();
    player.addEventListener('timeupdate', sync);
    player.addEventListener('loadedmetadata', sync);
    player.addEventListener('durationchange', sync);
    player.addEventListener('seeked', sync);
    return () => {
      player.removeEventListener('timeupdate', sync);
      player.removeEventListener('loadedmetadata', sync);
      player.removeEventListener('durationchange', sync);
      player.removeEventListener('seeked', sync);
    };
  }, [audioRef, current, isBilibili, activeSource]);

  const progress = !isBilibili && duration > 0 ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;
  const providerLabel = localAudioMode ? 'Original audio' : isBilibili ? 'Bilibili' : 'YouTube';

  return (
    <footer
      aria-label="Playback controls"
      aria-hidden={!visible}
      className={cn(
        'player hud-surface fixed bottom-[max(0.75rem,var(--safe-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-2xl px-3.5 py-2 transition-[transform,translate,opacity,visibility] duration-200 ease-out',
        'w-[min(600px,calc(100vw-max(1.5rem,var(--safe-left)+var(--safe-right)+1rem)))] [@media(max-height:500px)]:w-[min(680px,calc(100vw-max(1rem,var(--safe-left)+var(--safe-right)+1rem)))]',
        visible
          ? 'translate-y-0 opacity-100 pointer-events-auto visible'
          : 'translate-y-[calc(100%+28px)] opacity-0 pointer-events-none invisible',
      )}
    >
      {/* Current track info */}
      <button
        type="button"
        onClick={onOpenInspector}
        className="flex min-w-0 max-w-[140px] sm:max-w-[175px] items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
      >
        <span
          id="playing-dot"
          className={cn(
            'h-2 w-2 shrink-0 rounded-full transition-colors',
            playing ? 'playing bg-[var(--accent)]' : 'bg-[var(--border-strong)]',
          )}
        />
        <span className="min-w-0">
          <strong id="player-title" className="block truncate text-xs font-medium text-[var(--ink)]">
            {current?.title || 'Choose a recording'}
          </strong>
          <small id="player-artist" className="block truncate text-[10px] text-[var(--ink-muted)]">
            {activeSource ? (localAudioMode ? providerLabel : `${providerLabel} · ${activeSource.channel}`) : current ? 'No matching source' : 'Not playing'}
          </small>
        </span>
      </button>

      {/* Transport + Progress */}
      <div className="transport-controls flex min-w-0 flex-1 flex-col items-center gap-0.5">
        <div className="transport-buttons flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button id="previous" variant="icon" size="icon" aria-label="Previous recording" aria-keyshortcuts="P" onClick={onPrevious} className="h-7 w-7">
                <SkipBack className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous (P)</TooltipContent>
          </Tooltip>

          <Button
            id="play"
            aria-keyshortcuts="K"
            variant="primary"
            size="icon"
            disabled={isBilibili}
            aria-label={isBilibili ? 'Play or pause inside the Bilibili player' : playing ? 'Pause' : 'Play'}
            onClick={onTogglePlay}
            className="play-button h-8 w-8 rounded-full"
          >
            {playing && !isBilibili ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />}
          </Button>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button id="next" variant="icon" size="icon" aria-label="Play similar music" aria-keyshortcuts="N" onClick={onNext} className="h-7 w-7">
                <SkipForward className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next similar track (N)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="loop"
                variant="icon"
                size="icon"
                active={!isBilibili && loop}
                disabled={isBilibili}
                aria-pressed={!isBilibili && loop}
                aria-label="Loop recording" aria-keyshortcuts="L"
                onClick={onToggleLoop}
                className="h-7 w-7"
              >
                <Repeat className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{isBilibili ? 'Controlled in Bilibili player' : loop ? 'Disable loop (L)' : 'Loop track (L)'}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="autoplay"
                variant="icon"
                size="icon"
                active={!isBilibili && autoplay}
                disabled={isBilibili}
                aria-pressed={!isBilibili && autoplay}
                aria-label="Auto-play similar music" aria-keyshortcuts="A"
                onClick={onToggleAutoplay}
                className="h-7 w-7"
              >
                <ListMusic className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {isBilibili ? 'Auto-play requires YouTube' : autoplay ? 'Auto-play on: play similar music when this track ends (A)' : 'Auto-play similar music when this track ends (A)'}
            </TooltipContent>
          </Tooltip>
        </div>

        {isBilibili ? (
          <p id="bilibili-transport-note" className="truncate text-[10px] text-[var(--ink-muted)]">
            {externalBilibili ? 'Open the recording on Bilibili to play it.' : 'Use the Bilibili player in the track panel to play, seek, and adjust volume.'}
          </p>
        ) : (
          <div className="transport-progress flex w-full items-center gap-2">
            <span id="elapsed" className="tabular-nums min-w-[28px] text-right text-[10px] text-[var(--ink-muted)]">
              {formatTime(elapsed)}
            </span>
            <Slider
              id="seek"
              thumbLabel="Playback position"
              min={0}
              max={100}
              step={0.1}
              value={[progress]}
              onValueChange={([value]) => {
                if (duration > 0) setElapsed((value / 100) * duration);
                onSeek(value);
              }}
              className="flex-1"
            />
            <span id="duration" className="tabular-nums min-w-[28px] text-left text-[10px] text-[var(--ink-muted)]">
              {formatTime(duration)}
            </span>
          </div>
        )}
      </div>

      {/* Volume (hidden on iOS where WebKit ignores programmatic HTMLMediaElement.volume) */}
      {showVolumeControl && (
        <div className={cn('hidden sm:flex items-center gap-1.5 w-[96px] shrink-0', isBilibili && 'opacity-45 pointer-events-none')}>
          <Button
            variant="icon"
            size="icon"
            disabled={isBilibili}
            aria-label={volume === 0 ? 'Unmute' : 'Mute'}
            onClick={() => onVolumeChange(volume === 0 ? 0.65 : 0)}
            className="h-7 w-7 shrink-0"
          >
            {volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </Button>
          <Slider
            id="volume"
            thumbLabel="Volume"
            disabled={isBilibili}
            min={0}
            max={1}
            step={0.01}
            value={[volume]}
            onValueChange={([value]) => onVolumeChange(value)}
            className="w-16"
          />
        </div>
      )}
    </footer>
  );
});
