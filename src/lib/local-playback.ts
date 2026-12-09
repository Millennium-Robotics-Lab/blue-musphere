import type { VideoSource } from '@/types';

export const localAudioMode = window.location.pathname.endsWith('/listen-local/');

export class LocalPlayback extends EventTarget {
  private audio = document.createElement('audio');
  source: VideoSource | null = null;
  ready = true;

  constructor(public container: string, public report: (message: string) => void) {
    super();
    this.audio.controls = true;
    this.audio.preload = 'metadata';
    this.audio.className = 'w-full';
    this.audio.setAttribute('aria-label', 'Original audio playback');
    for (const name of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata']) {
      this.audio.addEventListener(name, () => this.dispatchEvent(new Event(name)));
    }
    this.audio.addEventListener('error', () => report('Local audio unavailable or decoding failed.'));
    this.audio.addEventListener('playing', () => report('Playing original audio.'));
    this.audio.addEventListener('loadedmetadata', () => report('Original audio ready.'));
  }

  get paused() { return this.audio.paused; }
  get loop() { return this.audio.loop; }
  set loop(value: boolean) { this.audio.loop = value; }
  get volume() { return this.audio.volume; }
  set volume(value: number) { this.audio.volume = value; }
  get currentTime() { return this.audio.currentTime; }
  set currentTime(value: number) { this.audio.currentTime = value; }
  get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }

  load(source: VideoSource | null, autoplay = false) {
    this.audio.pause();
    this.source = source;
    const slot = document.getElementById(this.container);
    if (slot) {
      slot.style.minHeight = '54px';
      slot.replaceChildren(this.audio);
    }
    if (!source) {
      this.audio.removeAttribute('src');
      this.audio.load();
      this.report('Local audio unavailable.');
      return;
    }
    this.audio.src = source.url;
    this.report('Loading original audio…');
    if (autoplay) this.play();
  }

  play() {
    void this.audio.play().catch(() => this.report('Playback failed. Press Play to retry.'));
  }
  pause() { this.audio.pause(); }
  retry() { this.load(this.source, true); }
  destroy() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.audio.remove();
  }
}
