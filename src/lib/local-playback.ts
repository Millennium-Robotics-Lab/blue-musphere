import type { VideoSource } from '@/types';

export const localAudioMode = window.location.pathname.endsWith('/listen-local/');

type FastSeekAudio = HTMLAudioElement & { fastSeek?: (time: number) => void };

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return null;
  return navigator.mediaSession ?? null;
}

export class LocalPlayback extends EventTarget {
  private audio: FastSeekAudio = document.createElement('audio');
  private pendingSeek: number | null = null;
  private metadataReady = false;
  source: VideoSource | null = null;
  ready = true;

  constructor(public container: string, public report: (message: string) => void) {
    super();
    this.audio.controls = false;
    this.audio.hidden = true;
    this.audio.preload = 'metadata';
    this.audio.className = 'w-full';
    this.audio.setAttribute('aria-label', 'Original audio playback');
    for (const name of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange', 'seeked']) {
      this.audio.addEventListener(name, () => this.dispatchEvent(new Event(name)));
    }
    this.audio.addEventListener('error', () => report('Local audio unavailable or decoding failed.'));
    this.audio.addEventListener('playing', () => {
      report('Playing original audio.');
      this.setMediaSessionPlaybackState('playing');
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('play', () => {
      this.setMediaSessionPlaybackState('playing');
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('pause', () => {
      this.setMediaSessionPlaybackState(this.source ? 'paused' : 'none');
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('ended', () => {
      this.setMediaSessionPlaybackState('paused');
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('loadedmetadata', () => {
      this.metadataReady = true;
      report('Original audio ready.');
      this.applyPendingSeek();
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('loadeddata', () => {
      this.metadataReady = true;
      this.applyPendingSeek();
      this.syncMediaSessionPosition();
    });
    this.audio.addEventListener('canplay', () => {
      this.metadataReady = true;
      this.applyPendingSeek();
    });
    this.audio.addEventListener('durationchange', () => this.syncMediaSessionPosition());
    this.audio.addEventListener('seeked', () => this.syncMediaSessionPosition());
    this.audio.addEventListener('ratechange', () => this.syncMediaSessionPosition());
  }

  private setMediaSessionPlaybackState(state: MediaSessionPlaybackState) {
    const ms = getMediaSession();
    if (!ms) return;
    try {
      ms.playbackState = state;
    } catch {}
  }

  private clearMediaSessionPosition() {
    const ms = getMediaSession();
    if (!ms || typeof ms.setPositionState !== 'function') return;
    try {
      ms.setPositionState();
    } catch {}
  }

  syncMediaSessionPosition() {
    const ms = getMediaSession();
    if (!ms || typeof ms.setPositionState !== 'function') return;
    const duration = this.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const rawPosition = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    const position = Math.min(Math.max(0, rawPosition), duration);
    const playbackRate =
      Number.isFinite(this.audio.playbackRate) && this.audio.playbackRate > 0 ? this.audio.playbackRate : 1;
    try {
      ms.setPositionState({ duration, playbackRate, position });
    } catch {}
  }

  private applyPendingSeek() {
    if (this.pendingSeek === null) return;
    if (this.audio.readyState < 1) return;
    const target = this.duration > 0 ? Math.min(this.pendingSeek, this.duration) : this.pendingSeek;
    const seekable = this.audio.seekable;
    if (seekable && seekable.length > 0) {
      const maxSeekable = seekable.end(seekable.length - 1);
      if (Number.isFinite(maxSeekable) && maxSeekable > 0 && target > maxSeekable && this.audio.readyState < 3) {
        return;
      }
    }
    try {
      this.audio.currentTime = target;
      this.pendingSeek = null;
      this.syncMediaSessionPosition();
    } catch {
      // Wait for loadeddata / canplay if WebKit still rejects seeking before buffers arrive.
    }
  }

  get paused() { return this.audio.paused; }
  get loop() { return this.audio.loop; }
  set loop(value: boolean) { this.audio.loop = value; }
  get volume() { return this.audio.volume; }
  set volume(value: number) { this.audio.volume = value; }
  get currentTime() { return this.audio.currentTime; }
  set currentTime(value: number) { this.seekTo(value, false); }
  get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }

  seekTo(value: number, fastSeek = false) {
    const target = Math.max(0, Number.isFinite(value) ? value : 0);
    if (this.metadataReady && this.audio.readyState >= 1) {
      const clamped = this.duration > 0 ? Math.min(target, this.duration) : target;
      this.pendingSeek = null;
      try {
        if (fastSeek && typeof this.audio.fastSeek === 'function') {
          this.audio.fastSeek(clamped);
        } else {
          this.audio.currentTime = clamped;
        }
        this.syncMediaSessionPosition();
      } catch {
        this.pendingSeek = target;
      }
      return;
    }
    // iOS Safari throws InvalidStateError or drops seeks before loadedmetadata; queue until ready.
    this.pendingSeek = target;
    try {
      this.audio.currentTime = target;
    } catch {}
  }

  load(source: VideoSource | null, autoplay = false, startTime?: number) {
    this.audio.pause();
    this.source = source;
    this.metadataReady = false;
    this.pendingSeek = startTime !== undefined && Number.isFinite(startTime) ? Math.max(0, startTime) : null;
    this.clearMediaSessionPosition();
    const slot = document.getElementById(this.container);
    if (slot) {
      slot.replaceChildren(this.audio);
    }
    if (!source) {
      this.audio.removeAttribute('src');
      this.audio.load();
      this.setMediaSessionPlaybackState('none');
      this.report('Local audio unavailable.');
      return;
    }
    this.audio.src = source.url;
    this.report('Loading original audio…');
    if (autoplay) this.play();
  }

  play() {
    void this.audio.play().catch((error: unknown) => {
      const name = error instanceof Error ? error.name : (error as { name?: string } | null)?.name;
      if (name === 'AbortError') return;
      this.report(
        name === 'NotAllowedError'
          ? 'Playback was blocked by the browser. Press Play to retry.'
          : 'Playback failed. Press Play to retry.',
      );
    });
  }
  pause() { this.audio.pause(); }
  retry() { this.load(this.source, true); }
  destroy() {
    this.pendingSeek = null;
    this.metadataReady = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio.remove();
    this.setMediaSessionPlaybackState('none');
    this.clearMediaSessionPosition();
  }
}
