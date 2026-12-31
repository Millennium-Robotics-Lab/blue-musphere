import * as React from 'react';
import { LocalPlayback, localAudioMode } from '@/lib/local-playback';
import { canUseFullscreen, enterFullscreen, exitFullscreen, getFullscreenElement } from '@/lib/platform';
import { YouTubePlayback } from '../public/youtube-player.js';
import { BilibiliPlayback, externalBilibili } from '../public/bilibili-player.js';
import { canonicalRecordingId, isCanonicalRecording } from '../public/recording-aliases.js';
import type { LibraryData, MusicLayout, PlaybackProvider, SourceEntry, SourceInventory, Track, VideoSource, ViewMode } from '@/types';
import { visibleNeighbors } from '@/lib/passage-layout';
import { usePassageLayout } from '@/hooks/usePassageLayout';
import { useTheme } from '@/hooks/useTheme';
import { useViewportLayout } from '@/hooks/useViewportLayout';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AudioCanvas, type AudioCanvasHandle } from '@/components/AudioCanvas';
import { TopHud } from '@/components/TopHud';
import { LibraryDrawer } from '@/components/LibraryDrawer';
import { InspectorDrawer } from '@/components/InspectorDrawer';
import { TransportDock } from '@/components/TransportDock';
import { InfoDialogs, type InfoDialog } from '@/components/InfoDialogs';

const RETRY_REGEX = /could not|not responded|unavailable|failed|refused|does not allow|Invalid/;

const SCORE_OPTIONS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

function loadMinimumScore() {
  try {
    const saved = Number(localStorage.getItem('musphere-min-score'));
    if (SCORE_OPTIONS.includes(saved)) return saved;
  } catch {}
  return 0.6;
}

function assetUrl(relPath: string): string {
  return new URL(relPath, document.baseURI).href;
}

function loadSavedSet(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem('musphere-saved') || '[]'));
  } catch {
    return new Set();
  }
}

function loadProvider(): PlaybackProvider {
  if (localAudioMode) return 'youtube';
  try {
    return localStorage.getItem('musphere-provider') === 'bilibili' ? 'bilibili' : 'youtube';
  } catch {
    return 'youtube';
  }
}

export function App() {
  const { isDark, toggleTheme } = useTheme();
  const viewport = useViewportLayout();

  const [music, setMusic] = React.useState<LibraryData | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [provider, setProvider] = React.useState<PlaybackProvider>(loadProvider);
  const [youtubeSources, setYoutubeSources] = React.useState<Map<string, SourceEntry>>(() => new Map());
  const [bilibiliSources, setBilibiliSources] = React.useState<Map<string, SourceEntry>>(() => new Map());
  const [chosenSources, setChosenSources] = React.useState<Map<string, VideoSource | null>>(() => new Map());
  const providerCacheRef = React.useRef<Partial<Record<PlaybackProvider, Map<string, SourceEntry>>>>({});
  const providerPromiseRef = React.useRef<Partial<Record<PlaybackProvider, Promise<Map<string, SourceEntry>>>>>({});

  // Canvas-first: all overlay drawers & transport dock hidden by default
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [sheetExpanded, setSheetExpanded] = React.useState(false);
  const [infoDialog, setInfoDialog] = React.useState<InfoDialog | null>(null);
  const [fullscreenSupported, setFullscreenSupported] = React.useState(canUseFullscreen);
  const [isFullscreen, setIsFullscreen] = React.useState(() => Boolean(getFullscreenElement()));
  const [searchFocusNonce, setSearchFocusNonce] = React.useState(0);

  // Filters & view state
  const [requestedView, requestView] = React.useState<ViewMode>(() => {
    const value = new URLSearchParams(location.search).get('view');
    return value === 'melody' || value === 'arrangement' ? 'melody' : 'similarity';
  });
  const setView = React.useCallback((next: ViewMode) => {
    const url = new URL(location.href);
    if (next !== 'similarity') url.searchParams.set('view', next);
    else url.searchParams.delete('view');
    window.history.replaceState(null, '', url.href);
    requestView(next);
  }, []);
  React.useEffect(() => {
    if (new URLSearchParams(location.search).get('view') === 'arrangement') setView('melody');
  }, [setView]);
  const [query, setQuery] = React.useState('');
  const [minimumScore, setMinimumScore] = React.useState(loadMinimumScore);
  const [composer, setComposer] = React.useState('');
  const [savedOnly, setSavedOnly] = React.useState(false);
  const [saved, setSaved] = React.useState<Set<string>>(loadSavedSet);

  // Selection & playback state
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [currentId, setCurrentId] = React.useState<string | null>(null);
  const [playing, setPlaying] = React.useState(false);
  const [loop, setLoop] = React.useState(false);
  const [autoExplore, setAutoExplore] = React.useState(false);
  const [autoplay, setAutoplay] = React.useState(false);
  const [volume, setVolume] = React.useState(0.65);
  const [playbackStatus, setPlaybackStatus] = React.useState(() =>
    localAudioMode ? 'Choose a recording to listen to original audio.' : loadProvider() === 'bilibili'
      ? 'Choose a source to listen on Bilibili.'
      : 'Choose a source to listen on YouTube.',
  );
  const [showRetry, setShowRetry] = React.useState(false);
  const [noticeText, setNoticeText] = React.useState<string | null>(null);

  const canvasRef = React.useRef<AudioCanvasHandle>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const videoFrameRef = React.useRef<HTMLDivElement>(null);
  const audioRef = React.useRef<InstanceType<typeof YouTubePlayback> | null>(null);
  const biliRef = React.useRef<InstanceType<typeof BilibiliPlayback> | null>(null);
  const historyRef = React.useRef<string[]>([]);
  const autoTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = React.useCallback((message: string) => {
    setNoticeText(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNoticeText(null), 4500);
  }, []);

  const handleLayoutFailure = React.useCallback(() => {
    setView('similarity');
    showNotice('Melody data unavailable. Choose Melody similarity to retry.');
  }, [setView, showNotice]);
  const melody = usePassageLayout(music, requestedView === 'melody', handleLayoutFailure);
  const layouts = { similarity: music, melody };
  const view = layouts[requestedView] ? requestedView : 'similarity';
  const library = layouts[view];

  // Keep map positions and raw scores intact. Lines, recommendations, and playback
  // all follow the same filtered neighbor IDs.
  const tracks = React.useMemo<Track[]>(() => (library?.tracks ?? []).map(track => {
    const passageMatches = track.passageMatches
      ?.filter(match => match.score >= minimumScore)
      .map(match => ({ ...match, evidence: match.evidence.filter(e => e.score >= minimumScore) }));
    const matches = passageMatches ?? track.musicNeighbors?.filter(match => match.score >= minimumScore) ?? [];
    return { ...track, passageMatches, neighbors: matches.map(match => match.trackId) };
  }), [library, minimumScore]);
  const byId = React.useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const composers = React.useMemo(
    () => [...new Set(tracks.map((t) => t.composer))].sort(),
    [tracks],
  );

  const selected = selectedId ? byId.get(selectedId) ?? null : null;
  const current = currentId ? byId.get(currentId) ?? null : null;
  const activeSourcesMap = provider === 'bilibili' ? bilibiliSources : youtubeSources;
  const otherSourcesMap = provider === 'bilibili' ? youtubeSources : bilibiliSources;

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter(
      (t) =>
        (!q ||
          `${t.title} ${t.sourceTitle || ''} ${t.recordingLabel || ''} ${t.number} ${t.composer} ${t.vocalist || ''}`
            .toLowerCase()
            .includes(q)) &&
        (!composer || t.composer === composer) &&
        (!savedOnly || saved.has(t.id)),
    );
  }, [tracks, query, composer, savedOnly, saved]);

  const sourceFor = React.useCallback(
    (track: Track | null, targetProvider: PlaybackProvider = provider): VideoSource | null => {
      if (!track) return null;
      const key = `${targetProvider}:${track.id}`;
      if (chosenSources.has(key)) return chosenSources.get(key) ?? null;
      const map = targetProvider === 'bilibili' ? bilibiliSources : youtubeSources;
      return map.get(track.id)?.selectedSource ?? null;
    },
    [chosenSources, provider, bilibiliSources, youtubeSources],
  );

  const selectedSourceEntry = selected ? activeSourcesMap.get(selected.id) : undefined;
  const selectedActiveSource = sourceFor(selected, provider);
  const currentActiveSource = sourceFor(current, provider);
  const otherProviderHasDirectSource = Boolean(selected && otherSourcesMap.get(selected.id)?.selectedSource);

  const selectedCandidates = React.useMemo(() => {
    if (!selectedSourceEntry) return [];
    const list = [selectedSourceEntry.selectedSource, ...(selectedSourceEntry.candidates || [])].filter(
      (s): s is VideoSource => Boolean(s),
    );
    return list.filter((s, idx, arr) => arr.findIndex((c) => c.videoId === s.videoId) === idx);
  }, [selectedSourceEntry]);

  const neighbors = React.useMemo(() => {
    if (!selected) return [];
    return visibleNeighbors(selected)
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [selected, byId]);

  // Refs to keep event handlers fresh
  const stateRef = React.useRef({
    filtered,
    byId,
    selected,
    current,
    autoExplore,
    autoplay,
    provider,
    sourceFor,
  });
  stateRef.current = {
    filtered,
    byId,
    selected,
    current,
    autoExplore,
    autoplay,
    provider,
    sourceFor,
  };

  // Initialize single persistent YouTubePlayback & BilibiliPlayback instances
  React.useEffect(() => {
    const Playback = localAudioMode ? LocalPlayback : YouTubePlayback;
    const player = new Playback('youtube-player', (message: string) => {
      if (stateRef.current.provider !== 'youtube') return;
      setPlaybackStatus(message);
      setShowRetry(RETRY_REGEX.test(message));
    });
    player.volume = 0.65;
    audioRef.current = player;

    const bili = new BilibiliPlayback('bilibili-player-slot', (message: string) => {
      if (stateRef.current.provider !== 'bilibili') return;
      setPlaybackStatus(message);
      setShowRetry(RETRY_REGEX.test(message));
    });
    biliRef.current = bili;

    const onPlay = () => {
      if (stateRef.current.provider !== 'youtube') return;
      setPlaying(true);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      if (stateRef.current.autoExplore) {
        autoTimerRef.current = setTimeout(() => nextTrackRef.current(), 25000);
      }
    };
    const onPause = () => {
      setPlaying(false);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
    const onEnded = () => {
      if (stateRef.current.provider === 'youtube' && (stateRef.current.autoplay || stateRef.current.autoExplore)) {
        nextTrackRef.current();
      }
    };

    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);

    return () => {
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
      player.destroy();
      bili.destroy();
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
  }, []);

  const inspectorOpenRef = React.useRef(inspectorOpen);
  const inspectorOpenedAtRef = React.useRef(0);

  // Pause YouTube playback if <50% of the player is visible within the page
  React.useEffect(() => {
    if (localAudioMode) return;
    const frame = videoFrameRef.current;
    if (!frame) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]) return;
        const settling = inspectorOpenRef.current && Date.now() - inspectorOpenedAtRef.current < 500;
        if (!settling && entries[0].intersectionRatio < 0.5) {
          audioRef.current?.pause();
        }
      },
      { threshold: [0, 0.5] },
    );
    observer.observe(frame);

    return () => observer.disconnect();
  }, []);

  const loadProviderInventory = React.useCallback((target: PlaybackProvider): Promise<Map<string, SourceEntry>> => {
    const cached = providerCacheRef.current[target];
    if (cached) return Promise.resolve(cached);
    const inflight = providerPromiseRef.current[target];
    if (inflight) return inflight;

    const file = localAudioMode ? 'listen-local/sources.json' : target === 'bilibili' ? 'bilibili-sources.json' : 'youtube-sources.json';
    const embeddedSources = localAudioMode ? document.getElementById('local-audio-sources')?.textContent : null;
    const response = embeddedSources
      ? Promise.resolve(new Response(embeddedSources, { headers: { 'Content-Type': 'application/json' } }))
      : fetch(assetUrl(file));
    const promise = response
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            target === 'bilibili' ? 'Bilibili source inventory unavailable' : 'YouTube source inventory unavailable',
          );
        }
        const data: SourceInventory = await res.json();
        const map = new Map(data.tracks.filter((t) => isCanonicalRecording(t.trackId)).map((t) => [t.trackId, t]));
        providerCacheRef.current[target] = map;
        if (target === 'bilibili') setBilibiliSources(map);
        else setYoutubeSources(map);
        return map;
      })
      .catch((error) => {
        delete providerPromiseRef.current[target];
        throw error;
      });
    providerPromiseRef.current[target] = promise;
    return promise;
  }, []);

  // Cue selected source once inspector opens (avoids loading players inside a hidden offscreen iframe on initial page load)
  React.useEffect(() => {
    inspectorOpenRef.current = inspectorOpen;
    if (inspectorOpen) {
      inspectorOpenedAtRef.current = Date.now();
      const track = stateRef.current.current || stateRef.current.selected;
      const activeProvider = stateRef.current.provider;
      const cueWithSource = (source: VideoSource | null) => {
        if (!inspectorOpenRef.current || stateRef.current.provider !== activeProvider) return;
        if (activeProvider === 'bilibili') {
          const bili = biliRef.current;
          if (bili && track && !bili.loaded) {
            if (source) bili.load(source);
            else {
              setPlaybackStatus('No matching Bilibili upload. Choose a related version explicitly, or switch to YouTube.');
              setShowRetry(false);
            }
          }
        } else {
          const player = audioRef.current;
          if (player && track && !player.source) {
            if (source) player.load(source, false);
            else {
              setPlaybackStatus(localAudioMode ? 'Original audio unavailable for this recording.' : 'No matching upload. Choose a related version explicitly to listen.');
              setShowRetry(false);
            }
          }
        }
      };

      if (track && !providerCacheRef.current[activeProvider]) {
        setPlaybackStatus(localAudioMode ? 'Loading original audio…' : activeProvider === 'bilibili' ? 'Loading Bilibili sources…' : 'Loading YouTube sources…');
        setShowRetry(false);
        loadProviderInventory(activeProvider)
          .then((map) => cueWithSource(map.get(track.id)?.selectedSource ?? null))
          .catch(() => {
            if (stateRef.current.provider === activeProvider) {
              setPlaybackStatus(
                activeProvider === 'bilibili'
                  ? 'Bilibili source inventory could not load.'
                  : localAudioMode ? 'Original audio catalog could not load. Reload to retry.' : 'YouTube source inventory could not load.',
              );
            }
          });
      } else {
        cueWithSource(stateRef.current.sourceFor(track, activeProvider));
      }
    } else {
      if (!localAudioMode) audioRef.current?.pause();
      biliRef.current?.unload(true);
    }
  }, [inspectorOpen, loadProviderInventory]);

  const activateTrack = React.useCallback(
    (track: Track, shouldPlay = false, overrideSource?: VideoSource | null, overrideProvider?: PlaybackProvider) => {
      const prevCurrent = stateRef.current.current;
      if (prevCurrent && prevCurrent.id !== track.id) {
        historyRef.current.push(prevCurrent.id);
      }
      setCurrentId(track.id);
      const targetProvider = overrideProvider ?? stateRef.current.provider;
      if (overrideSource === undefined && !providerCacheRef.current[targetProvider]) {
        setPlaybackStatus(localAudioMode ? 'Loading original audio…' : targetProvider === 'bilibili' ? 'Loading Bilibili sources…' : 'Loading YouTube sources…');
        setShowRetry(false);
        loadProviderInventory(targetProvider)
          .then((map) => {
            if (stateRef.current.provider !== targetProvider) return;
            const latest = stateRef.current.current || stateRef.current.selected;
            if (latest?.id !== track.id) return;
            const resolved = map.get(track.id)?.selectedSource ?? null;
            activateTrack(track, shouldPlay, resolved, targetProvider);
          })
          .catch(() => {
            if (stateRef.current.provider === targetProvider) {
              setPlaybackStatus(
                targetProvider === 'bilibili'
                  ? 'Bilibili source inventory could not load.'
                  : localAudioMode ? 'Original audio catalog could not load. Reload to retry.' : 'YouTube source inventory could not load.',
              );
            }
          });
        return;
      }
      const source =
        overrideSource !== undefined ? overrideSource : stateRef.current.sourceFor(track, targetProvider);
      if (targetProvider === 'bilibili') {
        audioRef.current?.pause();
        if (inspectorOpenRef.current || shouldPlay) {
          biliRef.current?.load(source, shouldPlay);
        } else {
          biliRef.current?.unload(false);
        }
        if (!source) {
          setPlaybackStatus('No matching Bilibili upload. Choose a related version explicitly, or switch to YouTube.');
          setShowRetry(false);
        }
      } else {
        biliRef.current?.unload(false);
        audioRef.current?.load(source, shouldPlay);
        if (!source) {
          setPlaybackStatus(localAudioMode ? 'Original audio unavailable for this recording.' : 'No matching upload. Choose a related version explicitly to listen.');
          setShowRetry(false);
        }
      }
    },
    [loadProviderInventory],
  );

  const playTrack = React.useCallback(
    (track: Track | null) => {
      if (!track) return;
      inspectorOpenRef.current = true;
      inspectorOpenedAtRef.current = Date.now();
      setInspectorOpen(true);
      const activeProvider = stateRef.current.provider;
      const source = stateRef.current.sourceFor(track, activeProvider);
      if (activeProvider === 'bilibili') {
        const bili = biliRef.current;
        if (
          stateRef.current.current?.id !== track.id ||
          bili?.source?.videoId !== source?.videoId ||
          !bili?.loaded
        ) {
          activateTrack(track, true, undefined, 'bilibili');
        }
        return;
      }
      const player = audioRef.current;
      if (stateRef.current.current?.id !== track.id || player?.source?.videoId !== source?.videoId) {
        activateTrack(track, true, undefined, 'youtube');
      } else {
        player?.play();
      }
    },
    [activateTrack],
  );

  const selectTrack = React.useCallback(
    (track: Track, shouldPlay = false, openPanel = shouldPlay) => {
      setSelectedId(track.id);
      const trackUrl = new URL(window.location.href);
      trackUrl.hash = encodeURIComponent(track.id);
      window.history.replaceState(null, '', trackUrl.href);
      if (openPanel) {
        inspectorOpenRef.current = true;
        setInspectorOpen(true);
      }
      if (shouldPlay) {
        playTrack(track);
      } else if (stateRef.current.current?.id !== track.id) {
        activateTrack(track, false);
      }
    },
    [activateTrack, playTrack],
  );

  const handleProviderChange = React.useCallback(
    (nextProvider: PlaybackProvider) => {
      if (nextProvider === stateRef.current.provider) return;
      stateRef.current.provider = nextProvider;
      setProvider(nextProvider);
      try {
        localStorage.setItem('musphere-provider', nextProvider);
      } catch {}

      if (nextProvider === 'bilibili') {
        audioRef.current?.pause();
        setPlaying(false);
        setAutoExplore(false);
        setAutoplay(false);
        if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      } else {
        biliRef.current?.unload(false);
      }

      const track = stateRef.current.selected || stateRef.current.current;
      if (track) {
        const cachedMap = providerCacheRef.current[nextProvider];
        if (!cachedMap) {
          setPlaybackStatus(
            nextProvider === 'bilibili' ? 'Loading Bilibili sources…' : 'Loading YouTube sources…',
          );
          setShowRetry(false);
          loadProviderInventory(nextProvider)
            .then((loadedMap) => {
              if (stateRef.current.provider !== nextProvider) return;
              const currentTrack = stateRef.current.selected || stateRef.current.current;
              if (!currentTrack) return;
              const chosenKey = `${nextProvider}:${currentTrack.id}`;
              const source = chosenSources.has(chosenKey)
                ? chosenSources.get(chosenKey) ?? null
                : loadedMap.get(currentTrack.id)?.selectedSource ?? null;
              if (inspectorOpenRef.current) {
                activateTrack(currentTrack, nextProvider === 'bilibili', source, nextProvider);
              } else {
                setPlaybackStatus(
                  nextProvider === 'bilibili'
                    ? 'Choose a source to listen on Bilibili.'
                    : 'Choose a source to listen on YouTube.',
                );
              }
            })
            .catch(() => {
              if (stateRef.current.provider !== nextProvider) return;
              setPlaybackStatus(
                nextProvider === 'bilibili'
                  ? 'Bilibili source inventory could not load.'
                  : localAudioMode ? 'Original audio catalog could not load. Reload to retry.' : 'YouTube source inventory could not load.',
              );
              setShowRetry(false);
            });
          return;
        }
        const source = stateRef.current.sourceFor(track, nextProvider);
        if (inspectorOpenRef.current) {
          activateTrack(track, nextProvider === 'bilibili', source, nextProvider);
        } else {
          setPlaybackStatus(
            nextProvider === 'bilibili'
              ? 'Choose a source to listen on Bilibili.'
              : 'Choose a source to listen on YouTube.',
          );
          setShowRetry(false);
        }
      }
    },
    [activateTrack, chosenSources, loadProviderInventory],
  );

  const nextTrack = React.useCallback(() => {
    const { filtered: list, byId: idMap, current: cur, provider: activeProvider, sourceFor: getSource } = stateRef.current;
    if (!list.length) {
      setAutoExplore(false);
      setAutoplay(false);
      showNotice('Clear a filter to continue.');
      return;
    }
    const playableNeighbors = (cur?.neighbors || [])
      .map((id) => idMap.get(id))
      .filter((t): t is Track => Boolean(t && t.id !== cur?.id && t.audioHash !== cur?.audioHash && list.includes(t) && getSource(t, activeProvider)));
    const candidates = playableNeighbors.filter((t) => !historyRef.current.slice(-6).includes(t.id));
    const choices = (candidates.length ? candidates : playableNeighbors).slice(0, 5);

    if (!choices.length) {
      setAutoExplore(false);
      setAutoplay(false);
      showNotice('No similar recording with a playable source matches these filters.');
      return;
    }
    const chosen = choices[Math.floor(Math.random() * choices.length)];
    selectTrack(chosen, true, true);
  }, [selectTrack, showNotice]);

  const nextTrackRef = React.useRef(nextTrack);
  nextTrackRef.current = nextTrack;

  const previousTrack = React.useCallback(() => {
    const prevId = historyRef.current.pop();
    if (prevId) {
      const target = stateRef.current.byId.get(prevId);
      if (target) {
        setCurrentId(null);
        selectTrack(target, true, true);
        return;
      }
    }
    if (stateRef.current.provider === 'youtube' && audioRef.current && stateRef.current.current) {
      audioRef.current.currentTime = 0;
    }
  }, [selectTrack]);

  const togglePlayback = React.useCallback(() => {
    if (stateRef.current.provider === 'bilibili') {
      const target = stateRef.current.current || stateRef.current.selected;
      if (target) playTrack(target);
      showNotice(externalBilibili ? 'Open the recording on Bilibili to play it.' : 'Use the Bilibili player controls to play or pause.');
      return;
    }
    const player = audioRef.current;
    if (!player) return;
    if (!player.paused) {
      player.pause();
    } else if (localAudioMode && player.source) {
      player.play();
    } else {
      playTrack(stateRef.current.current || stateRef.current.selected);
    }
  }, [playTrack, showNotice]);

  const toggleAutoExplore = React.useCallback(() => {
    if (stateRef.current.provider === 'bilibili') {
      showNotice('Auto-explore uses YouTube playback events. Switch to YouTube to enable.');
      return;
    }
    const next = !stateRef.current.autoExplore;
    setAutoExplore(next);
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    if (next) {
      setAutoplay(false);
      setLoop(false);
      if (audioRef.current) audioRef.current.loop = false;
      if (audioRef.current?.paused) {
        playTrack(stateRef.current.current || stateRef.current.selected);
      } else {
        autoTimerRef.current = setTimeout(() => nextTrackRef.current(), 25000);
      }
    }
  }, [playTrack, showNotice]);

  const toggleAutoplay = React.useCallback(() => {
    if (stateRef.current.provider !== 'youtube') return;
    const next = !stateRef.current.autoplay;
    stateRef.current.autoplay = next;
    setAutoplay(next);
    if (next) {
      setAutoExplore(false);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      setLoop(false);
      if (audioRef.current) audioRef.current.loop = false;
      showNotice(localAudioMode && viewport.useInlineTransport
        ? 'Auto-play similar music is on.'
        : 'Auto-play similar music is on. Each track will play to the end.');
    }
  }, [showNotice, viewport.useInlineTransport]);

  const toggleLoop = React.useCallback(() => {
    const next = !audioRef.current?.loop;
    if (next) {
      setAutoplay(false);
      setAutoExplore(false);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    }
    setLoop(next);
    if (audioRef.current) audioRef.current.loop = next;
  }, []);

  const handleSeek = React.useCallback((percent: number) => {
    if (stateRef.current.provider !== 'youtube') return;
    const player = audioRef.current;
    if (player && Number.isFinite(player.duration) && player.duration > 0) {
      player.currentTime = (percent / 100) * player.duration;
    }
  }, []);

  const handleVolumeChange = React.useCallback((value: number) => {
    setVolume(value);
    if (audioRef.current) audioRef.current.volume = value;
  }, []);

  const handleToggleSave = React.useCallback(() => {
    const sel = stateRef.current.selected;
    if (!sel) return;
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(sel.id)) next.delete(sel.id);
      else next.add(sel.id);
      try {
        localStorage.setItem('musphere-saved', JSON.stringify([...next]));
      } catch {
        showNotice('Saved tracks will last for this session only.');
      }
      return next;
    });
  }, [showNotice]);

  const handleSelectSource = React.useCallback(
    (videoId: string) => {
      const sel = stateRef.current.selected;
      if (!sel) return;
      const activeProvider = stateRef.current.provider;
      const map = activeProvider === 'bilibili' ? bilibiliSources : youtubeSources;
      const entry = map.get(sel.id);
      const list = [entry?.selectedSource, ...(entry?.candidates || [])].filter((s): s is VideoSource => Boolean(s));
      const matched = list.find((s) => s.videoId === videoId) || null;
      setChosenSources((prev) => {
        const next = new Map(prev);
        next.set(`${activeProvider}:${sel.id}`, matched);
        return next;
      });
      activateTrack(sel, activeProvider === 'bilibili', matched, activeProvider);
    },
    [activateTrack, bilibiliSources, youtubeSources],
  );

  const handleRetrySource = React.useCallback(() => {
    inspectorOpenRef.current = true;
    setInspectorOpen(true);
    if (stateRef.current.provider === 'bilibili') {
      biliRef.current?.retry();
    } else {
      audioRef.current?.retry();
    }
  }, []);

  const handleShuffle = React.useCallback(() => {
    if (!filtered.length) {
      showNotice('No matching recording.');
      return;
    }
    const chosen = filtered[Math.floor(Math.random() * filtered.length)];
    selectTrack(chosen, true, true);
  }, [filtered, selectTrack, showNotice]);

  const toggleFullscreen = React.useCallback(async () => {
    if (!fullscreenSupported) return;
    if (getFullscreenElement()) {
      setIsFullscreen(await exitFullscreen());
    } else {
      setIsFullscreen(await enterFullscreen());
    }
  }, [fullscreenSupported]);

  React.useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(getFullscreenElement()));
    const syncSupport = () => setFullscreenSupported(canUseFullscreen());
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    standaloneMq?.addEventListener?.('change', syncSupport);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      standaloneMq?.removeEventListener?.('change', syncSupport);
    };
  }, []);

  // Lock Screen / Dynamic Island MediaSession metadata & transport actions for original audio
  const mediaActionsRef = React.useRef({ playTrack, previousTrack, nextTrack });
  mediaActionsRef.current = { playTrack, previousTrack, nextTrack };

  React.useEffect(() => {
    if (!localAudioMode) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) return;
    const ms = navigator.mediaSession;
    if (!current) {
      try {
        ms.metadata = null;
      } catch {}
      return;
    }
    if (typeof MediaMetadata !== 'undefined') {
      try {
        ms.metadata = new MediaMetadata({
          title: current.title,
          artist: current.composer,
          album: current.recordingLabel
            ? `Blue Archive OST · ${current.recordingLabel}`
            : `Blue Archive OST · #${current.index || current.number}`,
          artwork: [
            { src: assetUrl('apple-touch-icon.png'), sizes: '180x180', type: 'image/png' },
            { src: assetUrl('icon-512.png'), sizes: '512x512', type: 'image/png' },
          ],
        });
      } catch {}
    }
  }, [current]);

  React.useEffect(() => {
    if (!localAudioMode) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession) return;
    const ms = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };
    setHandler('play', () => {
      const player = audioRef.current;
      if (player?.source) player.play();
      else mediaActionsRef.current.playTrack(stateRef.current.current || stateRef.current.selected);
    });
    setHandler('pause', () => {
      audioRef.current?.pause();
    });
    setHandler('previoustrack', () => {
      mediaActionsRef.current.previousTrack();
    });
    setHandler('nexttrack', () => {
      mediaActionsRef.current.nextTrack();
    });
    setHandler('seekto', (details) => {
      if (typeof details.seekTime !== 'number' || !Number.isFinite(details.seekTime)) return;
      const player = audioRef.current;
      if (!player) return;
      if (typeof player.seekTo === 'function') {
        player.seekTo(details.seekTime, Boolean(details.fastSeek));
      } else {
        player.currentTime = details.seekTime;
      }
    });
    return () => {
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as const) {
        setHandler(action, null);
      }
    };
  }, []);

  // Load compact bundled atlas first so the star sky paints immediately; source inventories stream in parallel
  React.useEffect(() => {
    let cancelled = false;
    const initialProvider = stateRef.current.provider;
    const secondaryProvider: PlaybackProvider = initialProvider === 'bilibili' ? 'youtube' : 'bilibili';

    // Start loading active provider sources without blocking the initial star map
    const primarySourcesPromise = loadProviderInventory(initialProvider);
    primarySourcesPromise
      .then(() => {
        if (!cancelled) loadProviderInventory(secondaryProvider).catch(() => {});
      })
      .catch(() => {});

    (async () => {
      try {
        let libData: LibraryData;
        const atlasResponse = await fetch(assetUrl('atlas.json'));
        if (atlasResponse.ok) {
          const compact = await atlasResponse.json();
          if (compact.version !== 2 || !Array.isArray(compact.tracks)) {
            throw new Error('The bundled atlas has an unsupported format.');
          }
          const ids = compact.tracks.map((t: { id: string }) => t.id);
          compact.tracks = compact.tracks.map(
            (t: Track & { mn?: Array<[number, number]> }) => {
              const musicNeighbors = (t.mn || [])
                .filter(([idx]) => idx >= 0 && idx < ids.length)
                .map(([idx, score]) => ({ trackId: ids[idx], score }));
              return {
                ...t,
                neighbors: musicNeighbors.map((n) => n.trackId),
                musicNeighbors,
              };
            },
          );
          libData = compact as LibraryData;
        } else {
          const [libResponse, musicResponse] = await Promise.all([
            fetch(assetUrl('library.json')),
            fetch(assetUrl('music-layout.json')),
          ]);
          if (!libResponse.ok) throw new Error('Library not available');
          libData = await libResponse.json();
          if (libData.version !== 2) throw new Error('The bundled library has an unsupported format.');
          if (!musicResponse.ok) throw new Error('Music similarity layout unavailable');
          const music: MusicLayout = await musicResponse.json();
          const musicTracks = new Map(music.tracks.map((t) => [t.trackId, t]));
          if (music.version !== 1 || musicTracks.size !== libData.tracks.length) {
            throw new Error('Music layout coverage mismatch');
          }
          libData.tracks = libData.tracks.filter((track) => isCanonicalRecording(track.id)).map((track) => {
            const record = musicTracks.get(track.id);
            if (
              !record ||
              record.audioHash !== track.audioHash ||
              !Number.isFinite(record.position.x) ||
              !Number.isFinite(record.position.y)
            ) {
              throw new Error('Music layout does not match this library');
            }
            const neighbors = record.neighbors.filter((n) => isCanonicalRecording(n.trackId));
            return {
              ...track,
              identicalFiles: track.identicalFiles?.filter(isCanonicalRecording),
              layouts: { ...track.layouts, similarity: record.position },
              neighbors: neighbors.map((n) => n.trackId),
              musicNeighbors: neighbors,
            };
          });
          libData.layouts = { ...libData.layouts, selected: music.selected, candidates: music.candidates };
        }
        if (cancelled) return;

        setLoadError(null);
        setMusic(libData);
        const trackMap = new Map(libData.tracks.map((t) => [t.id, t]));
        setSaved((prev) => new Set([...prev].map(canonicalRecordingId).filter((id) => trackMap.has(id))));

        let initial: Track | undefined;
        try {
          initial = trackMap.get(canonicalRecordingId(decodeURIComponent(window.location.hash.slice(1))));
        } catch {}
        const chosen = initial || libData.tracks.find((t) => t.title === 'Constant Moderato') || libData.tracks[0];
        if (chosen) {
          setSelectedId(chosen.id);
          setCurrentId(chosen.id);
        }
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Unable to load bundled data';
        setLoadError(message);
        showNotice(message);
        console.error(error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadProviderInventory, showNotice]);

  // Global keyboard shortcuts
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || infoDialog) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="menu"], [role="listbox"], [role="dialog"]')) return;

      if (event.key === 'Escape') {
        if (libraryOpen) setLibraryOpen(false);
        else if (inspectorOpen) setInspectorOpen(false);
        if (!getFullscreenElement() && isFullscreen) setIsFullscreen(false);
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey || target?.isContentEditable) return;
      if (target?.closest('input, select, textarea, [role="combobox"], [role="slider"]')) return;

      const key = event.key.toLowerCase();
      if (event.repeat && !['+', '=', '-'].includes(key)) return;
      switch (key) {
        case '/':
          if (libraryOpen) {
            searchInputRef.current?.focus({ preventScroll: true });
            searchInputRef.current?.select();
          } else {
            setSearchFocusNonce((n) => n + 1);
            if (isSingleOverlayRef.current) {
              setInspectorOpen(false);
              setSheetExpanded(false);
            }
            setLibraryOpen(true);
          }
          break;
        case '+':
        case '=': canvasRef.current?.zoomIn(); break;
        case '-': canvasRef.current?.zoomOut(); break;
        case '0': canvasRef.current?.fit(); break;
        case 'c': canvasRef.current?.locateSelected(); break;
        case 'k': togglePlayback(); break;
        case 'p': previousTrack(); break;
        case 'n': nextTrack(); break;
        case 'l': if (provider !== 'bilibili') toggleLoop(); break;
        case 'a': if (provider !== 'bilibili') toggleAutoplay(); break;
        case 'f': if (fullscreenSupported) toggleFullscreen(); break;
        case ' ':
          if (target !== document.body && target?.id !== 'map') return;
          togglePlayback();
          break;
        default: return;
      }
      event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [
    fullscreenSupported, infoDialog, inspectorOpen, isFullscreen, libraryOpen, provider, nextTrack, previousTrack,
    toggleAutoplay, toggleFullscreen, toggleLoop, togglePlayback,
  ]);

  const isSingleOverlayRef = React.useRef(viewport.isSingleOverlay);
  isSingleOverlayRef.current = viewport.isSingleOverlay;

  const handleCanvasSelect = React.useCallback(
    (track: Track, play?: boolean) => {
      if (isSingleOverlayRef.current) setLibraryOpen(false);
      selectTrack(track, play, true);
    },
    [selectTrack],
  );
  const handleLibrarySelect = React.useCallback(
    (track: Track) => {
      if (isSingleOverlayRef.current) {
        setLibraryOpen(false);
        setSheetExpanded(false);
      }
      selectTrack(track, true, true);
    },
    [selectTrack],
  );
  const handleNeighborSelect = React.useCallback(
    (track: Track) => {
      selectTrack(track, true, true);
    },
    [selectTrack],
  );
  const handleMobileShuffle = React.useCallback(() => {
    if (isSingleOverlayRef.current) {
      setLibraryOpen(false);
      setSheetExpanded(false);
    }
    handleShuffle();
  }, [handleShuffle]);
  const closeLibrary = React.useCallback(() => setLibraryOpen(false), []);
  const closeInspector = React.useCallback(() => {
    setInspectorOpen(false);
    setSheetExpanded(false);
  }, []);
  const openInspector = React.useCallback(() => {
    if (isSingleOverlayRef.current) setLibraryOpen(false);
    inspectorOpenRef.current = true;
    inspectorOpenedAtRef.current = Date.now();
    setInspectorOpen(true);
  }, []);
  const toggleLibrary = React.useCallback(() => {
    setLibraryOpen((open) => {
      const next = !open;
      if (next && isSingleOverlayRef.current) {
        setInspectorOpen(false);
        setSheetExpanded(false);
      }
      return next;
    });
  }, []);
  const toggleInspector = React.useCallback(() => {
    setInspectorOpen((open) => {
      const next = !open;
      if (next) {
        inspectorOpenRef.current = true;
        inspectorOpenedAtRef.current = Date.now();
        if (isSingleOverlayRef.current) {
          setLibraryOpen(false);
        }
      } else {
        setSheetExpanded(false);
      }
      return next;
    });
  }, []);

  // Keep Library and Inspector mutually exclusive on narrow/short viewports so active video is never obstructed
  React.useEffect(() => {
    if (viewport.isSingleOverlay && libraryOpen && inspectorOpen) {
      setLibraryOpen(false);
    }
    if (!viewport.isBottomSheet && sheetExpanded) {
      setSheetExpanded(false);
    }
  }, [viewport.isSingleOverlay, viewport.isBottomSheet, libraryOpen, inspectorOpen, sheetExpanded]);

  // Show floating TransportDock on desktop & tablet; mobile & landscape fold quick transport into InspectorDrawer
  const transportVisible = localAudioMode ? Boolean(current) : (inspectorOpen || playing) && !viewport.useInlineTransport;

  const inlineNotice = localAudioMode && viewport.useInlineTransport && inspectorOpen && !showRetry && noticeText;

  return (
    <TooltipProvider delayDuration={250}>
      <div
        className="app-shell relative h-[var(--app-height)] w-full overflow-hidden select-none"
        data-audio-dock={localAudioMode && transportVisible ? true : undefined}
      >
        {/* Full-Viewport Interactive Graph Canvas */}
        <AudioCanvas
          ref={canvasRef}
          library={library}
          filtered={filtered}
          byId={byId}
          selected={selected}
          current={current}
          view={view}
          isDark={isDark}
          onSelectTrack={handleCanvasSelect}
          onNotice={showNotice}
          transportVisible={transportVisible}
          libraryOpen={libraryOpen}
          inspectorOpen={inspectorOpen}
          viewportLayout={viewport.layout}
          isCoarsePointer={viewport.isCoarsePointer}
          sheetExpanded={sheetExpanded}
        />

        {/* Minimal Floating Canvas HUD */}
        <TopHud
          view={requestedView}
          onViewChange={setView}
          libraryOpen={libraryOpen}
          onToggleLibrary={toggleLibrary}
          inspectorOpen={inspectorOpen}
          onToggleInspector={toggleInspector}
          autoExplore={autoExplore}
          onToggleAutoExplore={toggleAutoExplore}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          onToggleFullscreen={toggleFullscreen}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenInfo={setInfoDialog}
          filteredCount={filtered.length}
          totalCount={tracks.length}
          selected={selected}
          playing={playing}
          isBottomSheet={viewport.isBottomSheet}
          isCompactLandscape={viewport.layout === 'landscape'}
          onZoomIn={() => canvasRef.current?.zoomIn()}
          onZoomOut={() => canvasRef.current?.zoomOut()}
          onFit={() => canvasRef.current?.fit()}
          onLocateSelected={() => canvasRef.current?.locateSelected()}
        />

        {/* Floating Overlay Layer (clipped to viewport so offscreen drawers never cause scroll overflow) */}
        <div className="pointer-events-none fixed inset-0 z-25 overflow-hidden">
          <LibraryDrawer
            open={libraryOpen}
            onClose={closeLibrary}
            viewportLayout={viewport.layout}
            isCoarsePointer={viewport.isCoarsePointer}
            searchFocusNonce={searchFocusNonce}
            searchInputRef={searchInputRef}
            query={query}
            onQueryChange={setQuery}
            composer={composer}
            composers={composers}
            onComposerChange={setComposer}
            savedOnly={savedOnly}
            onSavedOnlyChange={setSavedOnly}
            totalCount={tracks.length}
            savedCount={saved.size}
            filtered={filtered}
            selectedId={selectedId}
            onSelectTrack={handleLibrarySelect}
            onShuffle={handleMobileShuffle}
          />

          <InspectorDrawer
            open={inspectorOpen}
            onClose={closeInspector}
            viewportLayout={viewport.layout}
            viewportHeight={viewport.height}
            sheetExpanded={sheetExpanded}
            onSheetExpandedChange={setSheetExpanded}
            selected={selected}
            provider={provider}
            onProviderChange={handleProviderChange}
            otherProviderHasDirectSource={otherProviderHasDirectSource}
            sourceEntry={selectedSourceEntry}
            activeSource={selectedActiveSource}
            candidates={selectedCandidates}
            playbackStatus={inlineNotice || playbackStatus}
            showRetry={showRetry}
            isSaved={selected ? saved.has(selected.id) : false}
            loop={loop}
            autoplay={autoplay}
            onToggleSave={handleToggleSave}
            onSelectSource={handleSelectSource}
            onRetrySource={handleRetrySource}
            onPrevious={previousTrack}
            onNext={nextTrack}
            onToggleLoop={toggleLoop}
            onToggleAutoplay={toggleAutoplay}
            view={view}
            minimumScore={minimumScore}
            scoreOptions={SCORE_OPTIONS}
            onMinimumScoreChange={score => {
              setMinimumScore(score);
              try {
                localStorage.setItem('musphere-min-score', String(score));
              } catch {
                showNotice('The minimum score will apply for this session only.');
              }
            }}
            neighbors={neighbors}
            onSelectNeighbor={handleNeighborSelect}
            onPlayPassage={(track, start) => {
              if (!localAudioMode || !sourceFor(track)) return;
              selectTrack(track, true, true);
              const player = audioRef.current;
              if (!player) return;
              if (typeof player.seekTo === 'function') player.seekTo(start);
              else player.currentTime = start;
            }}
            videoFrameRef={videoFrameRef}
          />

          <TransportDock
            visible={transportVisible}
            provider={provider}
            audioRef={audioRef}
            current={current}
            activeSource={currentActiveSource}
            playing={playing}
            loop={loop}
            autoplay={autoplay}
            volume={volume}
            onTogglePlay={togglePlayback}
            onPrevious={previousTrack}
            onNext={nextTrack}
            onToggleLoop={toggleLoop}
            onToggleAutoplay={toggleAutoplay}
            onSeek={handleSeek}
            onVolumeChange={handleVolumeChange}
            onOpenInspector={openInspector}
          />
        </div>

        {/* Initial loading / fatal error overlay */}
        {!library && (
          <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-4">
            <div className="hud-surface pointer-events-auto max-w-sm rounded-2xl px-5 py-4 text-center">
              {loadError ? (
                <>
                  <p className="text-sm font-semibold text-[var(--ink)]">Unable to load atlas data</p>
                  <p className="mt-1 text-xs text-[var(--ink-secondary)]">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="mt-3 inline-flex items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  >
                    Reload
                  </button>
                </>
              ) : (
                <p className="text-xs font-medium text-[var(--ink-secondary)]">Loading Blue Musphere…</p>
              )}
            </div>
          </div>
        )}

        {/* Toast Notice (top on mobile so it never obstructs embedded player; bottom on tablet/desktop) */}
        {noticeText && !inlineNotice && (
          <div
            id="notice"
            role="status"
            className="pointer-events-none fixed top-[var(--mobile-panel-top)] md:top-auto md:bottom-20 left-1/2 z-40 w-max -translate-x-1/2 max-w-[90vw] rounded-xl bg-[var(--tooltip-bg)] px-4 py-2 text-xs font-medium text-[var(--tooltip-ink)] shadow-[var(--shadow-popover)]"
          >
            {noticeText}
          </div>
        )}

        <InfoDialogs view={view} library={library} active={infoDialog} onClose={() => setInfoDialog(null)} />
      </div>
    </TooltipProvider>
  );
}
