/// <reference types="vite/client" />

declare module '*/map-layout.js' {
  export const MIN_ZOOM: number;
  export const MAX_ZOOM: number;
  export function clampZoom(scale: number, min?: number, max?: number): number;
  export function zoomRangeForFit(fitScale: number): { min: number; max: number };
  export function clampPanTransform(
    transform: { x: number; y: number; k: number },
    worldBounds: { xmin: number; xmax: number; ymin: number; ymax: number },
    visibleBounds: { left: number; right: number; top: number; bottom: number },
  ): { x: number; y: number; k: number };
  export function hexbinScreen<T extends { x: number; y: number }>(
    points: T[],
    radius?: number,
  ): Array<{ key: string; x: number; y: number; members: T[] }>;
  export function hexagonPath(x: number, y: number, radius?: number): string;
  export function densityColor(count: number, max: number, dark?: boolean): string;
  export function ticksInRange(min: number, max: number, target?: number): number[];
  export function relativeLuminance(color: string): number;
  export function countTextColor(fill: string): string;
  export function placeTrackLabels<
    T extends {
      id: string;
      x: number;
      y: number;
      width: number;
      height?: number;
      selected?: boolean;
      gap?: number;
      preferred?: { dx: number; dy: number };
      preferredOnly?: boolean;
    },
  >(
    candidates: T[],
    options: {
      bounds: { left: number; right: number; top: number; bottom: number };
      obstacles?: Array<{ x: number; y: number; w: number; h: number }>;
      padding?: number;
    },
  ): Array<T & { left: number; top: number; box: { x: number; y: number; w: number; h: number } }>;
  export function binResolution(
    scale: number,
    previousLevel?: number | null,
  ): { level: number; radius: number };
}

declare module '*/youtube-player.js' {
  export class YouTubePlayback extends EventTarget {
    container: string;
    report: (message: string) => void;
    paused: boolean;
    loop: boolean;
    ready: boolean;
    source: { videoId: string; url: string; title: string; channel: string } | null;
    currentTime: number;
    readonly duration: number;
    volume: number;
    constructor(container: string, report: (message: string) => void);
    load(source: { videoId: string; url: string; title: string; channel: string } | null, autoplay?: boolean, startTime?: number): void;
    seekTo?(value: number, fastSeek?: boolean): void;
    retry(): void;
    play(): void;
    pause(): void;
    destroy(): void;
  }
  export function playerError(code: number): string;
}
declare module '*/bilibili-player.js' {
  export const externalBilibili: boolean;
  export interface BilibiliSourceLike {
    videoId?: string;
    bvid?: string;
    cid?: number | null;
    page?: number;
    url?: string;
    title?: string;
    channel?: string;
  }
  export function buildBilibiliEmbedUrl(
    source: BilibiliSourceLike,
    options?: { autoplay?: boolean; danmaku?: boolean },
  ): string;
  export class BilibiliPlayback extends EventTarget {
    containerId: string;
    report: (message: string) => void;
    source: BilibiliSourceLike | null;
    ready: boolean;
    failed: boolean;
    loaded: boolean;
    constructor(containerId: string, report?: (message: string) => void);
    load(source: BilibiliSourceLike | null, autoplay?: boolean): void;
    unload(keepSource?: boolean): void;
    retry(): void;
    destroy(): void;
  }
}
declare module '*/recording-aliases.js' {
  export function canonicalRecordingId(id: string): string;
  export function isCanonicalRecording(id: string): boolean;
}
