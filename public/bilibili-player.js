const BVID_RE = /^BV[0-9A-Za-z]{10}$/;

// Bilibili redirects mobile WebKit user agents (including Chrome on Android)
// to mbplayer.html, which expects a same-origin parent. Rotation doesn't change this.
export const externalBilibili = /AppleWebKit.*Mobile/i.test(globalThis.navigator?.userAgent ?? '');

export function buildBilibiliEmbedUrl(source, { autoplay = false, danmaku = false } = {}) {
  const bvid = source?.bvid || (typeof source?.videoId === 'string' ? source.videoId.replace(/-p\d+$/, '') : '');
  if (!BVID_RE.test(bvid)) {
    throw new Error(`Invalid Bilibili video ID: ${String(bvid)}`);
  }
  const params = new URLSearchParams();
  params.set('bvid', bvid);
  if (source?.cid != null && Number.isFinite(Number(source.cid)) && Number(source.cid) > 0) {
    params.set('cid', String(Number(source.cid)));
  }
  const page = Number(source?.page);
  params.set('p', Number.isInteger(page) && page >= 1 ? String(page) : '1');
  params.set('danmaku', danmaku ? '1' : '0');
  params.set('autoplay', autoplay ? '1' : '0');
  params.set('muted', '0');
  return `https://player.bilibili.com/player.html?${params.toString()}`;
}

// Bilibili's embedded iframe player does not expose a cross-origin JS transport API.
// Playback, seeking, and volume are controlled directly inside the visible Bilibili iframe.
export class BilibiliPlayback extends EventTarget {
  constructor(containerId, report = () => {}) {
    super();
    this.containerId = containerId;
    this.report = report;
    this.source = null;
    this.ready = false;
    this.failed = false;
    this.loaded = false;
    this.generation = 0;
    this.timeout = null;
    this.slowTimeout = null;
  }

  getSlot() {
    if (typeof document === 'undefined') return null;
    return document.getElementById(this.containerId);
  }

  clearTimers() {
    clearTimeout(this.timeout);
    clearTimeout(this.slowTimeout);
    this.timeout = null;
    this.slowTimeout = null;
  }

  armTimeout(generation) {
    this.clearTimers();
    this.slowTimeout = setTimeout(() => {
      if (this.generation === generation && !this.ready) {
        this.report('Bilibili is taking longer to load. Still connecting…');
      }
    }, 8000);
    this.timeout = setTimeout(() => {
      if (this.generation === generation && !this.ready) {
        this.failed = true;
        this.report('Bilibili has not responded. Retry, or open the source on Bilibili.');
      }
    }, 20000);
  }

  load(source, autoplay = false) {
    this.generation++;
    const generation = this.generation;
    this.clearTimers();
    this.source = source || null;
    this.ready = false;
    this.failed = false;

    const slot = this.getSlot();
    if (!source) {
      this.loaded = false;
      if (slot) slot.replaceChildren();
      return;
    }

    if (externalBilibili) {
      this.loaded = false;
      this.report('Playback opens in the Bilibili app or browser.');
      return;
    }

    let embedUrl;
    try {
      embedUrl = buildBilibiliEmbedUrl(source, { autoplay, danmaku: false });
    } catch {
      this.failed = true;
      this.loaded = false;
      if (slot) slot.replaceChildren();
      this.report('Invalid Bilibili video ID. Try another listed source or open it on Bilibili.');
      return;
    }

    if (!slot) {
      this.loaded = false;
      return;
    }

    this.report('Loading Bilibili…');
    const iframe = document.createElement('iframe');
    iframe.id = 'bilibili-player';
    iframe.title = 'Bilibili music player';
    iframe.src = embedUrl;
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('allow', 'autoplay; fullscreen');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    if (source.videoId) iframe.dataset.videoId = source.videoId;
    if (source.bvid) iframe.dataset.bvid = source.bvid;
    if (source.cid != null) iframe.dataset.cid = String(source.cid);
    iframe.dataset.page = String(source.page || 1);

    iframe.onload = () => {
      if (this.generation !== generation) return;
      this.clearTimers();
      this.ready = true;
      this.failed = false;
      this.report(
        autoplay
          ? 'Loaded in Bilibili player. If playback did not start automatically, press Play above.'
          : 'Ready in Bilibili player. Press Play inside the player above.',
      );
      this.dispatchEvent(new Event('ready'));
    };

    iframe.onerror = () => {
      if (this.generation !== generation) return;
      this.clearTimers();
      this.ready = false;
      this.failed = true;
      this.report('Bilibili could not load. Retry, or open the source on Bilibili.');
      this.dispatchEvent(new Event('error'));
    };

    slot.replaceChildren(iframe);
    this.loaded = true;
    this.armTimeout(generation);
  }

  unload(keepSource = true) {
    this.generation++;
    this.clearTimers();
    this.ready = false;
    this.failed = false;
    this.loaded = false;
    if (!keepSource) this.source = null;
    const slot = this.getSlot();
    if (slot) slot.replaceChildren();
  }

  retry() {
    if (!this.source) return;
    this.load(this.source, true);
  }

  destroy() {
    this.unload(false);
  }
}
