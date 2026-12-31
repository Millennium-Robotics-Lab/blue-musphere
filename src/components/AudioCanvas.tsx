import * as React from 'react';
import { Crosshair, Maximize, Minus, Plus } from 'lucide-react';
import {
  clampPanTransform,
  clampZoom,
  zoomRangeForFit,
  binResolution,
  placeTrackLabels,
} from '../../public/map-layout.js';
import type { CameraTransform, LibraryData, PassageMethod, Point2D, Track, ViewMode } from '@/types';
import type { ViewportLayout } from '@/hooks/useViewportLayout';
import { COMPOSER_GLOW_STOPS, composerColor, composerGlowId } from '@/lib/composer-colors';
import { visibleNeighbors } from '@/lib/passage-layout';
import { cn } from '@/lib/utils';
import { getMobileSheetSplitHeight } from '@/components/InspectorDrawer';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const SVG_NS = 'http://www.w3.org/2000/svg';
const starScale = (zoom: number) => Math.pow(zoom, 0.35);
// Astrolabe Crystal Rose: 8-point faceted compass gem (all straight segments, zero Bézier/filter overhead)
const GEM_ORDINAL_PATH = 'M0 -1.1 L3 -3 L1.1 0 L3 3 L0 1.1 L-3 3 L-1.1 0 L-3 -3 Z';
const GEM_CARDINAL_PATH = 'M0 -6.8 L1.35 -1.35 L6.8 0 L1.35 1.35 L0 6.8 L-1.35 1.35 L-6.8 0 L-1.35 -1.35 Z';
const GEM_SHADE_PATH =
  'M0 0 L0 -6.8 L1.35 -1.35 Z M0 0 L6.8 0 L1.35 1.35 Z M0 0 L0 6.8 L-1.35 1.35 Z M0 0 L-6.8 0 L-1.35 -1.35 Z';
const GEM_LIGHT_PATH =
  'M0 0 L-1.35 -1.35 L0 -6.8 Z M0 0 L1.35 -1.35 L6.8 0 Z M0 0 L1.35 1.35 L0 6.8 Z M0 0 L-1.35 1.35 L-6.8 0 Z';
const GEM_TABLE_PATH = 'M0 -1.65 L1.65 0 L0 1.65 L-1.65 0 Z';

function svgEl(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

interface HexBin {
  key: string;
  x: number;
  y: number;
  members: Array<Point2D & { track: Track }>;
}

interface BinNodeEntry {
  group: SVGGElement;
  hitTarget: SVGCircleElement;
  lastK: number;
  lastBaseHit: number;
}

interface SceneState {
  isDark: boolean;
  view: ViewMode;
  filtered: Track[];
  filteredIds: Set<string>;
  level: number;
  bins: HexBin[];
  nodes: Map<string, BinNodeEntry>;
  isolation: Map<string, number>;
  links: Array<{ from: string; to: string; method: PassageMethod; segment: string }>;
}

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AudioCanvasHandle {
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  locateSelected: () => void;
  focusCanvas: () => void;
}

interface AudioCanvasProps {
  library: LibraryData | null;
  filtered: Track[];
  byId: Map<string, Track>;
  selected: Track | null;
  current: Track | null;
  view: ViewMode;
  isDark: boolean;
  onSelectTrack: (track: Track, play?: boolean) => void;
  onNotice: (message: string) => void;
  transportVisible?: boolean;
  libraryOpen?: boolean;
  inspectorOpen?: boolean;
  viewportLayout?: ViewportLayout;
  isCoarsePointer?: boolean;
  sheetExpanded?: boolean;
}

export const AudioCanvas = React.memo(
  React.forwardRef<AudioCanvasHandle, AudioCanvasProps>(function AudioCanvas(
    {
      library,
      filtered,
      byId,
      selected,
      current,
      view,
      isDark,
      onSelectTrack,
      onNotice,
      transportVisible = false,
      libraryOpen = false,
      inspectorOpen = false,
      viewportLayout = 'desktop',
      isCoarsePointer = false,
      sheetExpanded = false,
    },
    ref,
  ) {
    const wrapRef = React.useRef<HTMLDivElement>(null);
    const skyRef = React.useRef<HTMLImageElement>(null);
    const svgRef = React.useRef<SVGSVGElement>(null);
    const connectionsRef = React.useRef<SVGGElement>(null);
    const pointsRef = React.useRef<SVGGElement>(null);
    const ambientLabelsRef = React.useRef<SVGGElement>(null);
    const skipLabelsAfter = React.useRef(Infinity);
    const labelsRef = React.useRef<SVGGElement>(null);
    const tooltipRef = React.useRef<HTMLDivElement>(null);
    const toolsRef = React.useRef<HTMLDivElement>(null);
    const captionRef = React.useRef<HTMLDivElement>(null);

    // Precompute title duplicate counts only when filtered tracks change
    const duplicates = React.useMemo(() => {
      const map = new Map<string, number>();
      for (const t of filtered) {
        map.set(t.title, (map.get(t.title) || 0) + 1);
      }
      return map;
    }, [filtered]);

    const fullWorldExtent = React.useMemo(() => {
      if (!library) {
        return { width: 1040, height: 740, xmin: 80, xmax: 1120, ymin: 80, ymax: 820 };
      }
      let xmin = Infinity;
      let xmax = -Infinity;
      let ymin = Infinity;
      let ymax = -Infinity;
      for (const track of library.tracks) {
        const p = track.layouts?.[view];
        if (!p) continue;
        if (p.x < xmin) xmin = p.x;
        if (p.x > xmax) xmax = p.x;
        if (p.y < ymin) ymin = p.y;
        if (p.y > ymax) ymax = p.y;
      }
      if (!Number.isFinite(xmin)) return { width: 1040, height: 740, xmin: 80, xmax: 1120, ymin: 80, ymax: 820 };
      return {
        width: Math.max(120, xmax - xmin),
        height: Math.max(120, ymax - ymin),
        xmin,
        xmax,
        ymin,
        ymax,
      };
    }, [library, view]);

    const activeWorldBounds = React.useMemo(() => {
      let xmin = Infinity;
      let xmax = -Infinity;
      let ymin = Infinity;
      let ymax = -Infinity;
      for (const track of filtered) {
        const p = track.layouts?.[view];
        if (!p) continue;
        if (p.x < xmin) xmin = p.x;
        if (p.x > xmax) xmax = p.x;
        if (p.y < ymin) ymin = p.y;
        if (p.y > ymax) ymax = p.y;
      }
      if (!Number.isFinite(xmin)) {
        return {
          xmin: fullWorldExtent.xmin,
          xmax: fullWorldExtent.xmax,
          ymin: fullWorldExtent.ymin,
          ymax: fullWorldExtent.ymax,
        };
      }
      return { xmin, xmax, ymin, ymax };
    }, [filtered, fullWorldExtent, view]);

    // Keep latest props in refs so imperatively-managed SVG listeners never go stale
    const propsRef = React.useRef({
      library,
      filtered,
      byId,
      selected,
      current,
      view,
      isDark,
      duplicates,
      fullWorldExtent,
      activeWorldBounds,
      libraryOpen,
      inspectorOpen,
      viewportLayout,
      isCoarsePointer,
      sheetExpanded,
      onSelectTrack,
      onNotice,
    });
    propsRef.current = {
      library,
      filtered,
      byId,
      selected,
      current,
      view,
      isDark,
      duplicates,
      fullWorldExtent,
      activeWorldBounds,
      libraryOpen,
      inspectorOpen,
      viewportLayout,
      isCoarsePointer,
      sheetExpanded,
      onSelectTrack,
      onNotice,
    };

    // Mutable canvas camera, caches, and scene refs — zero React re-renders during pan/zoom
    const textMeasureRef = React.useRef<CanvasRenderingContext2D | null>(null);
    const textCacheRef = React.useRef<Map<string, { text: string; width: number }>>(new Map());
    const labelOffsetsRef = React.useRef<Map<string, { dx: number; dy: number; k: number; selected: boolean }>>(new Map());
    const titleNodesRef = React.useRef<Map<string, SVGTextElement>>(new Map());
    const sceneRef = React.useRef<SceneState | null>(null);
    const sceneLevelRef = React.useRef<number | null>(null);
    const transformRef = React.useRef<CameraTransform>({ x: 0, y: 0, k: 1 });
    const sizeRef = React.useRef<{ w: number; h: number }>({ w: 1, h: 1 });
    const wrapOriginRef = React.useRef<{ left: number; top: number }>({ left: 0, top: 0 });
    const headerBottomRef = React.useRef(0);
    const safeInsetsRef = React.useRef<{ left: number; right: number }>({ left: 0, right: 0 });
    const hudObstaclesRef = React.useRef<RectBox[]>([]);
    const dragRef = React.useRef<{ id: number; x: number; y: number; tx: number; ty: number } | null>(null);
    const pinchRef = React.useRef<{ distance: number; midX: number; midY: number } | null>(null);
    const pointersRef = React.useRef<Map<number, { x: number; y: number }>>(new Map());
    const suppressClickRef = React.useRef(false);
    const rafIdRef = React.useRef<number | null>(null);
    const wheelFrameRef = React.useRef<number | null>(null);
    const wheelTargetRef = React.useRef<{ k: number; cx: number; cy: number } | null>(null);
    const stopWheelZoom = React.useCallback(() => {
      if (wheelFrameRef.current !== null) cancelAnimationFrame(wheelFrameRef.current);
      wheelFrameRef.current = null;
      wheelTargetRef.current = null;
    }, []);

    const refreshHudGeometry = React.useCallback(() => {
      const wrapEl = wrapRef.current;
      if (!wrapEl) return;
      const mapRect = wrapEl.getBoundingClientRect();
      wrapOriginRef.current = { left: mapRect.left, top: mapRect.top };
      const headerEl = document.querySelector('header');
      headerBottomRef.current = headerEl
        ? Math.max(0, headerEl.getBoundingClientRect().bottom - mapRect.top)
        : 0;
      const headerStyle = headerEl ? getComputedStyle(headerEl) : null;
      safeInsetsRef.current = {
        left: headerStyle ? parseFloat(headerStyle.paddingLeft) || 0 : 0,
        right: headerStyle ? parseFloat(headerStyle.paddingRight) || 0 : 0,
      };
      const boxes: RectBox[] = [];
      const toolsEl = toolsRef.current ?? document.querySelector<HTMLElement>('.map-tools');
      for (const el of [toolsEl, captionRef.current]) {
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          boxes.push({
            x: r.left - mapRect.left - 6,
            y: r.top - mapRect.top - 6,
            w: r.width + 12,
            h: r.height + 12,
          });
        }
      }
      hudObstaclesRef.current = boxes;
    }, []);

    const positionOf = React.useCallback((track: Track): Point2D | undefined => {
      return track.layouts?.[propsRef.current.view];
    }, []);

    const plotBounds = React.useCallback(() => {
      const { w, h } = sizeRef.current;
      return {
        left: Math.max(16, Math.ceil(safeInsetsRef.current.left) + 8),
        right: w - Math.max(16, Math.ceil(safeInsetsRef.current.right) + 8),
        top: Math.max(66, Math.ceil(headerBottomRef.current) + 6),
        bottom: h - 72,
      };
    }, []);

    // In portrait the original-audio dock stays visible when the track panel closes.
    // Anchor the legend to the uppermost panel and keep the selected star above it.
    const [audioMapBottom, setAudioMapBottom] = React.useState<number | null>(null);
    React.useLayoutEffect(() => {
      const caption = captionRef.current;
      const wrap = wrapRef.current;
      if (!caption || !wrap || viewportLayout !== 'mobile' || !transportVisible || sheetExpanded) return;
      const panel = document.querySelector<HTMLElement>(inspectorOpen ? '#inspector' : 'footer.player');
      if (!panel) return;
      const sync = () => {
        caption.style.bottom = `${wrap.clientHeight - panel.offsetTop + 8}px`;
        setAudioMapBottom(panel.offsetTop - caption.offsetHeight - 16);
        refreshHudGeometry();
      };
      sync();
      const observer = new ResizeObserver(sync);
      observer.observe(panel);
      observer.observe(wrap);
      return () => {
        observer.disconnect();
        setAudioMapBottom(null);
        caption.style.bottom = '';
      };
    }, [viewportLayout, transportVisible, inspectorOpen, sheetExpanded, refreshHudGeometry]);

    const visibleCanvasBounds = React.useCallback(() => {
      const bounds = plotBounds();
      const { w, h } = sizeRef.current;
      const {
        libraryOpen: libOpen,
        inspectorOpen: inspOpen,
        viewportLayout: vpLayout,
        sheetExpanded: expanded,
      } = propsRef.current;
      let left = bounds.left;
      let right = bounds.right;
      const top = bounds.top;
      let bottom = bounds.bottom;

      if (vpLayout === 'mobile') {
        if (audioMapBottom !== null) {
          bottom = Math.max(top + 120, audioMapBottom);
        } else if (inspOpen && !expanded) {
          const sheetH = getMobileSheetSplitHeight(w, h);
          bottom = Math.max(top + 120, h - sheetH - 12);
        }
      } else if (vpLayout === 'landscape') {
        if (libOpen) left += Math.min(320, w * 0.5) + 8;
        if (inspOpen) right -= Math.min(360, w * 0.5) + 8;
      } else {
        const leftInset = libOpen && w >= 720 ? 320 : 0;
        const rightInset = inspOpen && w >= 720 ? 392 : 0;
        left += leftInset;
        right -= rightInset;
      }

      if (right - left < 160) {
        left = bounds.left;
        right = bounds.right;
      }
      return { left, right, top, bottom };
    }, [plotBounds, audioMapBottom]);

    const showTooltip = React.useCallback((message: string, event: PointerEvent) => {
      const tip = tooltipRef.current;
      if (!tip) return;
      const { left, top } = wrapOriginRef.current;
      const { w, h } = sizeRef.current;
      tip.textContent = message;
      tip.hidden = false;
      tip.style.left = `${Math.max(10, Math.min(event.clientX - left + 14, w - 310))}px`;
      tip.style.top = `${Math.max(64, Math.min(event.clientY - top - 72, h - 115))}px`;
    }, []);

    const hideTooltip = React.useCallback(() => {
      if (tooltipRef.current && !tooltipRef.current.hidden) {
        tooltipRef.current.hidden = true;
      }
    }, []);

    const currentScene = React.useCallback((): SceneState => {
      const { view: currentView, filtered: currentFiltered } = propsRef.current;
      const transform = transformRef.current;
      const resolution = binResolution(transform.k, sceneLevelRef.current);
      sceneLevelRef.current = resolution.level;

      const existing = sceneRef.current;
      if (existing && existing.isDark === isDark && existing.view === currentView && existing.filtered === currentFiltered) {
        existing.level = resolution.level;
        return existing;
      }

      const filteredIds = new Set(currentFiltered.map((t) => t.id));
      const worldPoints = currentFiltered
        .filter((t) => Boolean(positionOf(t)))
        .map((track) => ({ ...positionOf(track)!, track }));
      const bins: HexBin[] = worldPoints.map((point) => ({
        key: point.track.id,
        x: point.x,
        y: point.y,
        members: [point],
      }));
      pointsRef.current?.replaceChildren();

      const nodes = new Map<string, BinNodeEntry>();

      // Precompute world-space nearest-neighbor isolation ONCE per scene (zero allocations during pan/zoom)
      const isolation = new Map<string, number>();
      for (let i = 0; i < bins.length; i++) {
        const px = bins[i].x;
        const py = bins[i].y;
        let minD2 = 1e12;
        for (let j = 0; j < bins.length; j++) {
          if (i === j) continue;
          const dx = bins[j].x - px;
          const dy = bins[j].y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 > 0.01 && d2 < minD2) minD2 = d2;
        }
        isolation.set(bins[i].members[0].track.id, minD2);
      }

      // Transparent padding can overlap another marker. Resolve those hits in map coordinates.
      function nearestTrack(event: MouseEvent, fallback: Track) {
        const { x, y, k } = transformRef.current;
        const px = (event.clientX - x) / k;
        const py = (event.clientY - y) / k;
        let nearest = fallback;
        let distance = Infinity;
        for (const point of worldPoints) {
          const d = (point.x - px) ** 2 + (point.y - py) ** 2;
          if (d < distance) {
            nearest = point.track;
            distance = d;
          }
        }
        return nearest;
      }

      for (const bin of bins) {
        const track = bin.members[0].track;
        const group = svgEl('g', {
          'data-count': 1,
          'data-cell-key': `${resolution.level}:${bin.key}`,
          'data-member-ids': track.id,
          class: 'data-bin',
        }) as SVGGElement;

        const composer = track.composer;
        const hitTarget = svgEl('circle', { cx: 0, cy: 0, r: 12, class: 'hit-target' }) as SVGCircleElement;
        const marker = svgEl('path', {
          d: isDark ? GEM_CARDINAL_PATH : 'M0 -4.8 4.8 0 0 4.8 -4.8 0Z',
          class: 'single-point',
          style: `--composer-color:${composerColor(composer)}`,
          'data-track-id': track.id,
        });
        group.append(hitTarget);
        if (isDark) {
          group.append(
            svgEl('circle', { r: 9.5, class: 'star-glow', fill: `url(#${composerGlowId(composer)})` }),
            svgEl('path', { d: GEM_ORDINAL_PATH, class: 'star-ordinal', fill: composerColor(composer) }),
            marker,
            svgEl('path', { d: GEM_SHADE_PATH, class: 'star-facet-shade' }),
            svgEl('path', { d: GEM_LIGHT_PATH, class: 'star-facet-light' }),
            svgEl('path', { d: GEM_TABLE_PATH, class: 'star-table' }),
          );
        } else {
          group.append(
            svgEl('circle', { r: 6.6, class: 'node-rim', stroke: composerColor(composer) }),
            marker,
          );
        }

        const resolveTrack = (event: MouseEvent) =>
          event.target === hitTarget ? nearestTrack(event, track) : track;
        group.addEventListener('click', (event) => {
          if (!suppressClickRef.current) propsRef.current.onSelectTrack(resolveTrack(event), true);
        });

        group.addEventListener('pointermove', (event) => {
          if (event.pointerType === 'touch') return;
          if (dragRef.current && suppressClickRef.current) return;
          const hovered = resolveTrack(event);
          showTooltip(
            `${hovered.title}\n${hovered.composer}\nSelect to hear this recording and explore similar music.`,
            event,
          );
        });

        group.addEventListener('pointerleave', hideTooltip);
        nodes.set(bin.key, { group, hitTarget, lastK: NaN, lastBaseHit: NaN });
      }

      // Cache unique world-space segments. Grouping them into two paths keeps
      // panning cheap even when the entire library is visible.
      const links: SceneState['links'] = [];
      if (currentView === 'melody') {
        const positions = new Map(worldPoints.map(p => [p.track.id, p]));
        for (const { x, y, track } of worldPoints) {
          for (const { trackId, evidence } of track.passageMatches ?? []) {
            const to = positions.get(trackId);
            if (!to || track.id >= trackId) continue;
            for (const { method, score } of evidence) {
              if (score < .6) continue;
              links.push({ from: track.id, to: trackId, method, segment: `M${x} ${y}L${to.x} ${to.y}` });
            }
          }
        }
      }

      const nextScene: SceneState = {
        links,
        isDark,
        view: currentView,
        filtered: currentFiltered,
        filteredIds,
        level: resolution.level,
        bins,
        nodes,
        isolation,
      };
      sceneRef.current = nextScene;
      return nextScene;
    }, [hideTooltip, isDark, positionOf, showTooltip]);

    const measureLabel = React.useCallback((track: Track, isSelected: boolean, hasDuplicate: boolean, maxWidth: number) => {
      const bucket = Math.floor(maxWidth / 20) * 20;
      const cacheKey = `${track.id}:${isSelected ? 1 : 0}:${hasDuplicate ? 1 : 0}:${bucket}`;
      const cached = textCacheRef.current.get(cacheKey);
      if (cached) return cached;

      if (!textMeasureRef.current) {
        textMeasureRef.current = document.createElement('canvas').getContext('2d');
      }
      const ctx = textMeasureRef.current;
      const title = track.title + (hasDuplicate && track.recordingLabel ? ' / ' + track.recordingLabel : '');
      if (!ctx) {
        const fallback = { text: title, width: title.length * 8 };
        textCacheRef.current.set(cacheKey, fallback);
        return fallback;
      }

      const trackingPx = isSelected ? 0.14 : 0.21;
      const measureTextWidth = (sample: string) =>
        ctx.measureText(sample).width + Math.max(0, sample.length - 1) * trackingPx;
      ctx.font = `${isSelected ? 600 : 400} 14px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Zen Kaku Gothic New", "Hiragino Sans", "PingFang SC", system-ui, sans-serif`;
      let text = title;
      let width = measureTextWidth(text);
      if (width > maxWidth) {
        const chars = [...text];
        while (chars.length) {
          chars.pop();
          const candidate = chars.join('') + '…';
          width = measureTextWidth(candidate);
          if (width <= maxWidth) {
            text = candidate;
            break;
          }
        }
      }
      const entry = { text, width };
      textCacheRef.current.set(cacheKey, entry);
      return entry;
    }, []);

    const drawTrackLabels = React.useCallback(
      (
        scene: SceneState,
        bins: Array<HexBin & { radius: number }>,
        bounds: { left: number; right: number; top: number; bottom: number },
      ) => {
        const { filtered: currentFiltered, selected: sel, current: cur, byId: idMap, duplicates: dupMap } =
          propsRef.current;
        const connectionsEl = connectionsRef.current;
        const labelsEl = labelsRef.current;
        const ambient = ambientLabelsRef.current;
        if (!connectionsEl || !labelsEl || !ambient) return;

        const transform = transformRef.current;
        const screenPosition = (t: Track) => {
          const p = positionOf(t);
          return p ? { x: p.x * transform.k + transform.x, y: p.y * transform.k + transform.y } : null;
        };
        const inLabelBounds = (p: Point2D) =>
          p.x >= bounds.left && p.x <= bounds.right && p.y >= bounds.top && p.y <= bounds.bottom;

        const markers = bins.map((bin) =>
          bin.members.length === 1 ? { ...bin.members[0], radius: bin.radius } : { x: bin.x, y: bin.y, radius: bin.radius },
        );
        const candidates: Array<Point2D & { track: Track; isolation: number }> = [];
        // Once the fade finishes, only the selected label needs placement.
        const selectedOnly = performance.now() >= skipLabelsAfter.current;
        for (const bin of bins) {
          if (bin.members.length === 1 && !selectedOnly) {
            const m = bin.members[0];
            candidates.push({ ...m, isolation: scene.isolation.get(m.track.id) ?? 1e12 });
          }
        }

        if (scene.links.length) {
          const paths = { melody: '', arrangement: '' };
          for (const { from, to, method, segment } of scene.links) {
            if (from !== sel?.id && to !== sel?.id) paths[method] += segment;
          }
          for (const [method, d] of Object.entries(paths)) {
            if (d) connectionsEl.append(svgEl('path', {
              d, class: `map-link ${method}-ray`, 'vector-effect': 'non-scaling-stroke',
              transform: `translate(${transform.x} ${transform.y}) scale(${transform.k})`,
            }));
          }
        }

        // Selected track beacon + subtle neighbor affinity rays
        if (sel && scene.filteredIds.has(sel.id) && positionOf(sel)) {
          const point = screenPosition(sel);
          if (point) {
            // Let the SVG viewport clip the lines. Either endpoint can be
            // offscreen while part of the connection is still visible.
            const markerVisible = (id: string) => scene.nodes.get(id)?.group.isConnected;
            const connFrag = document.createDocumentFragment();
            for (const neighborId of visibleNeighbors(sel)) {
              if (!scene.filteredIds.has(neighborId)) continue;
              const neighbor = idMap.get(neighborId);
              if (!neighbor) continue;
              const np = screenPosition(neighbor);
              if (np) {
                const methods = sel.passageMatches?.find(m => m.trackId === neighborId)?.evidence.map(e => e.method) ?? ['music'];
                const dx = np.x - point.x, dy = np.y - point.y;
                // Separate parallel lines by four screen pixels at every zoom.
                methods.forEach((method, index) => {
                  const offset = methods.length === 1 ? 0 : (index ? 2 : -2) / (Math.hypot(dx, dy) || 1);
                  connFrag.append(svgEl('line', {
                    x1: point.x - dy * offset, y1: point.y + dx * offset,
                    x2: np.x - dy * offset, y2: np.y + dx * offset,
                    class: method === 'music' ? 'neighbor-ray' : `neighbor-ray ${method}-ray`,
                    'data-target': neighborId, 'data-method': method,
                  }));
                });
                if (!markerVisible(neighborId)) continue;
                const endpoint = svgEl('g', {
                  transform: `translate(${np.x} ${np.y}) scale(${starScale(transform.k)})`,
                });
                endpoint.append(svgEl('circle', { cx: 0, cy: 0, r: 7.8, class: 'neighbor-ring' }));
                connFrag.append(endpoint);
              }
            }

            if (markerVisible(sel.id)) {
              const beacon = svgEl('g', { transform: `translate(${point.x} ${point.y}) scale(${starScale(transform.k)})` });
              beacon.append(
                svgEl('circle', { cx: 0, cy: 0, r: 12, class: 'selected-halo', fill: `url(#${composerGlowId(sel.composer)})` }),
                svgEl('circle', { cx: 0, cy: 0, r: 10.2, class: 'selected-ring' }),
                svgEl('path', { d: 'M0 -8.4 V-10.8 M8.4 0 H10.8 M0 8.4 V10.8 M-8.4 0 H-10.8', class: 'selected-ticks' }),
              );
              connFrag.append(beacon);
            }
            connectionsEl.append(connFrag);

            if (inLabelBounds(point) && !candidates.some((p) => p.track.id === sel.id)) {
              candidates.push({ ...point, track: sel, isolation: 1e12 });
            }
          }
        }

        const obstacles: RectBox[] = markers.map((p) => ({
          x: p.x - p.radius - 2,
          y: p.y - p.radius - 2,
          w: 2 * (p.radius + 2),
          h: 2 * (p.radius + 2),
        }));
        for (const box of hudObstaclesRef.current) obstacles.push(box);

        const hasValidPref = (id: string) => {
          const entry = labelOffsetsRef.current.get(id);
          return Boolean(entry && entry.k === transform.k && entry.selected === (id === sel?.id));
        };

        const linkedIds = sel?.passageMatches ? new Set(visibleNeighbors(sel)) : undefined;
        candidates.sort(
          (a, b) =>
            Number(b.track.id === sel?.id) - Number(a.track.id === sel?.id) ||
            Number(b.track.id === cur?.id) - Number(a.track.id === cur?.id) ||
            (linkedIds && Number(linkedIds.has(b.track.id)) - Number(linkedIds.has(a.track.id))) ||
            Number(hasValidPref(b.track.id)) - Number(hasValidPref(a.track.id)) ||
            b.isolation - a.isolation ||
            (a.track.id < b.track.id ? -1 : a.track.id > b.track.id ? 1 : 0),
        );

        const labelPool = candidates.length > 140 ? candidates.slice(0, 140) : candidates;
        const availWidth = bounds.right - bounds.left - 20;

        const labels = labelPool.map((p) => {
          const isSelected = p.track.id === sel?.id;
          const maxWidth = Math.min(isSelected ? 340 : 250, availWidth);
          const hasDup = (dupMap.get(p.track.title) || 0) > 1;
          const measured = measureLabel(p.track, isSelected, hasDup, maxWidth);
          const cached = labelOffsetsRef.current.get(p.track.id);
          const pref = cached && cached.k === transform.k && cached.selected === isSelected ? cached : undefined;
          return {
            ...p,
            id: p.track.id,
            text: measured.text,
            width: measured.width,
            height: 18,
            selected: isSelected,
            preferred: pref,
            preferredOnly: Boolean(pref),
            gap: 7.5 * starScale(transform.k) + 8,
          };
        });

        const placed = placeTrackLabels(labels, { bounds, obstacles, padding: 3 });
        const visibleIds = new Set(placed.map((label) => label.id));

        for (const [id, entry] of labelOffsetsRef.current) {
          if (entry.k !== transform.k) labelOffsetsRef.current.delete(id);
        }

        for (const [id, textNode] of titleNodesRef.current) {
          if (!visibleIds.has(id) && textNode.parentNode) textNode.remove();
        }

        for (const label of placed) {
          labelOffsetsRef.current.set(label.id, {
            dx: label.left - label.x,
            dy: label.top - label.y,
            k: transform.k,
            selected: Boolean(label.selected),
          });
          const anchor = {
            x: Math.max(label.left, Math.min(label.left + label.width, label.x)),
            y: Math.max(label.top, Math.min(label.top + label.height, label.y)),
          };

          if (label.selected && Math.hypot(anchor.x - label.x, anchor.y - label.y) > 26) {
            connectionsEl.append(
              svgEl('line', {
                x1: label.x,
                y1: label.y,
                x2: anchor.x,
                y2: anchor.y,
                class: 'label-leader',
              }),
            );
          }

          let textNode = titleNodesRef.current.get(label.id);
          if (!textNode) {
            textNode = svgEl('text', { 'data-track-id': label.id }) as SVGTextElement;
            textNode.addEventListener('click', () => {
              if (!suppressClickRef.current) {
                const target = propsRef.current.byId.get(label.id);
                if (target) propsRef.current.onSelectTrack(target, true);
              }
            });
            titleNodesRef.current.set(label.id, textNode);
          }

          textNode.setAttribute('x', String(label.left));
          textNode.setAttribute('y', String(label.top + 14));
          const cls = `track-label${label.selected ? ' selected-label' : ''}`;
          if (textNode.getAttribute('class') !== cls) textNode.setAttribute('class', cls);

          if (textNode.dataset.caption !== label.text) {
            textNode.dataset.caption = label.text;
            textNode.textContent = label.text;
            const full = svgEl('title');
            full.textContent = label.track.title;
            textNode.append(full);
          }

          const layer = label.selected ? labelsEl : ambient;
          if (textNode.parentNode !== layer) {
            layer.append(textNode);
          }
        }
      },
      [measureLabel, positionOf],
    );

    const renderMap = React.useCallback(() => {
      const { library: lib, view: currentView } = propsRef.current;
      const svgElNode = svgRef.current;
      const pointsEl = pointsRef.current;
      const connectionsEl = connectionsRef.current;
      if (!lib || sizeRef.current.w <= 1 || !svgElNode || !pointsEl || !connectionsEl) return;

      const scene = currentScene();
      const bounds = plotBounds();
      const transform = transformRef.current;

      svgElNode.dataset.camera = JSON.stringify({
        transform,
        size: sizeRef.current,
        view: currentView,
        level: scene.level,
      });

      connectionsEl.replaceChildren();

      const labelBins: Array<HexBin & { radius: number }> = [];
      const k = transform.k;
      const tx = transform.x;
      const ty = transform.y;
      const scale = starScale(k);
      const { w, h } = sizeRef.current;
      // The selection halo extends 12 marker units beyond the center.
      const margin = 12 * scale;
      const baseHitRadius = propsRef.current.isCoarsePointer || propsRef.current.viewportLayout === 'mobile' ? 17 : 11;
      const hitRadiusStr = String(Math.max(8, baseHitRadius / scale));

      // Translate the entire #points group in one attribute write so pure pans mutate zero interior star nodes
      pointsEl.setAttribute('transform', `translate(${tx} ${ty})`);

      // Couple the night sky backdrop to camera pan & zoom (smooth depth parallax, never exposes edges)
      const skyEl = skyRef.current;
      if (skyEl) {
        const ext = propsRef.current.fullWorldExtent;
        const availW = Math.max(120, bounds.right - bounds.left - 48);
        const availH = Math.max(120, bounds.bottom - bounds.top - 48);
        const baseFitScale = Math.max(0.05, Math.min(availW / ext.width, availH / ext.height));
        const relZoom = k / baseFitScale;
        const skyScale = Math.max(0.92, Math.min(2.2, Math.pow(Math.max(0.2, relZoom), 0.32)));
        const worldCenterX = (w / 2 - tx) / k;
        const worldCenterY = (h / 2 - ty) / k;
        const worldMidX = (ext.xmin + ext.xmax) / 2;
        const worldMidY = (ext.ymin + ext.ymax) / 2;
        const rawShiftX = -(worldCenterX - worldMidX) * baseFitScale * 0.45 * skyScale;
        const rawShiftY = -(worldCenterY - worldMidY) * baseFitScale * 0.45 * skyScale;
        const maxShiftX = Math.max(0, (w * 1.36 * skyScale - w) / 2);
        const maxShiftY = Math.max(0, (h * 1.36 * skyScale - h) / 2);
        const shiftX = maxShiftX > 0 ? maxShiftX * Math.tanh(rawShiftX / maxShiftX) : 0;
        const shiftY = maxShiftY > 0 ? maxShiftY * Math.tanh(rawShiftY / maxShiftY) : 0;
        skyEl.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px, 0) scale(${skyScale.toFixed(4)})`;
      }

      for (const bin of scene.bins) {
        const sx = bin.x * k;
        const sy = bin.y * k;
        const x = sx + tx;
        const y = sy + ty;
        const entry = scene.nodes.get(bin.key)!;
        const group = entry.group;

        if (x < -margin || x > w + margin || y < -margin || y > h + margin) {
          if (group.parentNode) group.remove();
          continue;
        }

        if (entry.lastK !== k || entry.lastBaseHit !== baseHitRadius) {
          entry.lastK = k;
          entry.lastBaseHit = baseHitRadius;
          group.setAttribute('transform', `translate(${sx} ${sy}) scale(${scale})`);
          // Keep a usable tap/click target when zoomed out; visible stars scale with the map.
          entry.hitTarget.setAttribute('r', hitRadiusStr);
        }

        if (group.parentNode !== pointsEl) {
          pointsEl.append(group);
        }

        // Reserve toolbar and player space for labels only.
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) continue;
        labelBins.push({
          ...bin,
          x,
          y,
          radius: 6 * scale,
          members: [{ ...bin.members[0], x, y }],
        });
      }

      const labelBounds = visibleCanvasBounds();
      drawTrackLabels(scene, labelBins, labelBounds);
    }, [currentScene, drawTrackLabels, plotBounds, visibleCanvasBounds]);

    const applyTransform = React.useCallback(
      (deferToFrame = false) => {
        hideTooltip();
        if (deferToFrame) {
          if (rafIdRef.current !== null) return;
          rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            renderMap();
          });
          return;
        }
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        renderMap();
      },
      [hideTooltip, renderMap],
    );

    const clampCamera = React.useCallback(
      (next: { x: number; y: number; k: number }) => {
        if (!propsRef.current.library || sizeRef.current.w <= 1) return next;
        return clampPanTransform(next, propsRef.current.activeWorldBounds, visibleCanvasBounds());
      },
      [visibleCanvasBounds],
    );

    const getZoomBounds = React.useCallback(() => {
      const bounds = plotBounds();
      const { width, height } = propsRef.current.fullWorldExtent;
      const availW = Math.max(120, bounds.right - bounds.left - 48);
      const availH = Math.max(120, bounds.bottom - bounds.top - 48);
      const baseFitScale = Math.min(availW / width, availH / height);
      return zoomRangeForFit(baseFitScale);
    }, [plotBounds]);

    const fit = React.useCallback(() => {
      stopWheelZoom();
      sceneLevelRef.current = null;
      const { filtered: currentFiltered } = propsRef.current;
      const points = currentFiltered.map(positionOf).filter((p): p is Point2D => Boolean(p));
      if (!points.length) {
        applyTransform(false);
        return;
      }

      const bounds = visibleCanvasBounds();
      const xmin = Math.min(...points.map((p) => p.x));
      const xmax = Math.max(...points.map((p) => p.x));
      const ymin = Math.min(...points.map((p) => p.y));
      const ymax = Math.max(...points.map((p) => p.y));

      const { min, max } = getZoomBounds();
      const padX = bounds.right - bounds.left > 320 ? 48 : 24;
      const padY = bounds.bottom - bounds.top > 280 ? 48 : 24;
      const k = clampZoom(
        Math.min(
          (bounds.right - bounds.left - padX) / Math.max(120, xmax - xmin),
          (bounds.bottom - bounds.top - padY) / Math.max(120, ymax - ymin),
        ),
        min,
        max,
      );
      transformRef.current = clampCamera({
        k,
        x: (bounds.left + bounds.right) / 2 - ((xmin + xmax) / 2) * k,
        y: (bounds.top + bounds.bottom) / 2 - ((ymin + ymax) / 2) * k,
      });
      applyTransform(false);
    }, [applyTransform, clampCamera, getZoomBounds, positionOf, stopWheelZoom, visibleCanvasBounds]);

    const zoom = React.useCallback(
      (factor: number, cx = sizeRef.current.w / 2, cy = sizeRef.current.h / 2, deferToFrame = false) => {
        stopWheelZoom();
        const prev = transformRef.current;
        const { min, max } = getZoomBounds();
        const k = clampZoom(prev.k * factor, min, max);
        if (k === prev.k) return;
        transformRef.current = clampCamera({
          k,
          x: cx - ((cx - prev.x) * k) / prev.k,
          y: cy - ((cy - prev.y) * k) / prev.k,
        });
        applyTransform(deferToFrame);
      },
      [applyTransform, clampCamera, getZoomBounds, stopWheelZoom],
    );

    const locateSelected = React.useCallback(() => {
      stopWheelZoom();
      const sel = propsRef.current.selected;
      const p = sel ? positionOf(sel) : undefined;
      if (!p) {
        propsRef.current.onNotice('No measured map position for this recording.');
        return;
      }
      const { min, max } = getZoomBounds();
      // Spread closely linked stars far enough apart to inspect both lines.
      const focusZoom = sel?.passageMatches?.length ? 3.5 : 1.35;
      const k = clampZoom(Math.max(transformRef.current.k, focusZoom), min, max);
      const vis = visibleCanvasBounds();
      transformRef.current = clampCamera({
        k,
        x: (vis.left + vis.right) / 2 - p.x * k,
        y: (vis.top + vis.bottom) / 2 - p.y * k,
      });
      applyTransform(false);
    }, [applyTransform, clampCamera, getZoomBounds, positionOf, stopWheelZoom, visibleCanvasBounds]);

    React.useImperativeHandle(
      ref,
      () => ({
        fit,
        zoomIn: () => zoom(1.5),
        zoomOut: () => zoom(1 / 1.5),
        locateSelected,
        focusCanvas: () => svgRef.current?.focus(),
      }),
      [fit, locateSelected, zoom],
    );

    // Refresh cached HUD obstacle rects when layout or overlays shift HUD controls
    React.useEffect(() => {
      refreshHudGeometry();
    }, [transportVisible, viewportLayout, inspectorOpen, sheetExpanded, refreshHudGeometry]);

    // ResizeObserver for full-viewport canvas
    React.useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect) return;
        stopWheelZoom();
        const prior = sizeRef.current;
        sizeRef.current = { w: rect.width, h: rect.height };
        refreshHudGeometry();
        if (prior.w <= 1 && propsRef.current.library) {
          fit();
          return;
        }
        const prev = transformRef.current;
        const shiftedX = prev.x + (rect.width - prior.w) / 2;
        const shiftedY = prev.y + (rect.height - prior.h) / 2;
        const { min, max } = getZoomBounds();
        const nextK = clampZoom(prev.k, min, max);
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        transformRef.current = clampCamera({
          k: nextK,
          x: cx - ((cx - shiftedX) * nextK) / prev.k,
          y: cy - ((cy - shiftedY) * nextK) / prev.k,
        });
        applyTransform(false);
      });
      observer.observe(wrap);
      return () => {
        observer.disconnect();
        if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
      };
    }, [applyTransform, clampCamera, fit, getZoomBounds, refreshHudGeometry, stopWheelZoom]);

    // Initial fit once library loads
    const didInitialFitRef = React.useRef(false);
    React.useEffect(() => {
      if (library && !didInitialFitRef.current && sizeRef.current.w > 1) {
        didInitialFitRef.current = true;
        refreshHudGeometry();
        fit();
      }
    }, [library, fit, refreshHudGeometry]);

    // Refit cleanly on view switch
    const prevViewRef = React.useRef<ViewMode>(view);
    React.useEffect(() => {
      if (prevViewRef.current !== view) {
        prevViewRef.current = view;
        refreshHudGeometry();
        labelOffsetsRef.current.clear();
        sceneLevelRef.current = null;
        fit();
      }
    }, [view, fit, refreshHudGeometry]);

    // Re-measure track labels once web fonts finish loading
    React.useEffect(() => {
      let cancelled = false;
      document.fonts?.ready.then(() => {
        if (cancelled) return;
        textCacheRef.current.clear();
        if (!dragRef.current && propsRef.current.library) {
          renderMap();
        }
      });
      return () => {
        cancelled = true;
      };
    }, [renderMap]);

    // Keep stars visible when opening/closing drawers, bottom sheet, or narrowing filters
    React.useEffect(() => {
      if (!library || !didInitialFitRef.current || sizeRef.current.w <= 1) return;
      const prev = transformRef.current;
      let next = clampCamera(prev);
      // On mobile split sheet, gently bring a selected star above the sheet if it would be covered
      if (viewportLayout === 'mobile' && inspectorOpen && !sheetExpanded && selected) {
        const p = positionOf(selected);
        if (p) {
          const vis = visibleCanvasBounds();
          const sy = p.y * next.k + next.y;
          if (sy > vis.bottom - 20 || sy < vis.top + 20) {
            const targetY = (vis.top + vis.bottom) / 2 - p.y * next.k;
            next = clampCamera({ ...next, y: targetY });
          }
        }
      }
      if (next.x !== prev.x || next.y !== prev.y) {
        transformRef.current = next;
        applyTransform(false);
      }
    }, [
      library,
      libraryOpen,
      inspectorOpen,
      sheetExpanded,
      viewportLayout,
      selected,
      activeWorldBounds,
      clampCamera,
      visibleCanvasBounds,
      positionOf,
      applyTransform,
    ]);

    // Re-render map when filters, selection, active track, overlay bounds, pointer mode, or dark mode changes
    React.useEffect(() => {
      renderMap();
    }, [filtered, selected, current, isDark, library, viewportLayout, isCoarsePointer, inspectorOpen, libraryOpen, sheetExpanded, renderMap]);

    // Wheel input accumulates a target; direct pan and pinch keep tracking the pointer.
    React.useEffect(() => {
      const svg = svgRef.current;
      if (!svg) return;

      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

      const ambient = ambientLabelsRef.current!;
      let restoreTimer: number | undefined;
      let sampleStart = 0;
      let travel = 0;
      const trackZoom = (previous: number, next: number) => {
        if (previous === next || reducedMotion.matches) return;
        const now = performance.now();
        // Measure relative scale changes so both directions use the same threshold.
        if (now - sampleStart > 100) {
          sampleStart = now;
          travel = 0;
        }
        travel += Math.abs(Math.log(next / previous));
        if (restoreTimer === undefined) {
          if (travel < 0.18) return;
          ambient.classList.add('zoom-hidden');
          skipLabelsAfter.current = now + 80;
        }
        window.clearTimeout(restoreTimer);
        restoreTimer = window.setTimeout(() => {
          restoreTimer = undefined;
          skipLabelsAfter.current = Infinity;
          renderMap();
          ambient.classList.remove('zoom-hidden');
        }, 150);
      };

      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        const { left, top } = wrapOriginRef.current;
        const deltaPx =
          event.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? event.deltaY * 32
            : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
              ? event.deltaY * sizeRef.current.h
              : event.deltaY;
        if (!Number.isFinite(deltaPx) || deltaPx === 0) return;
        const cx = event.clientX - left;
        const cy = event.clientY - top;
        const factor = Math.exp(-deltaPx * 0.0015);
        if (reducedMotion.matches) {
          zoom(factor, cx, cy);
          return;
        }
        const { min, max } = getZoomBounds();
        wheelTargetRef.current = {
          k: clampZoom((wheelTargetRef.current?.k ?? transformRef.current.k) * factor, min, max),
          cx,
          cy,
        };
        if (wheelFrameRef.current !== null) return;
        let lastTime = performance.now();
        const step = (time: number) => {
          const target = wheelTargetRef.current;
          if (!target) return;
          const prev = transformRef.current;
          // Damping in log scale gives equal timing to zoom-in and zoom-out.
          // Use elapsed time so 60 Hz and 120 Hz displays follow the same path.
          const remaining = Math.log(target.k / prev.k);
          const settled = reducedMotion.matches || Math.abs(remaining) < 0.0005;
          const blend = 1 - Math.exp(-Math.max(0, time - lastTime) / 40);
          const k = settled ? target.k : prev.k * Math.exp(remaining * blend);
          lastTime = time;
          trackZoom(prev.k, k);
          transformRef.current = clampCamera({
            k,
            x: target.cx - ((target.cx - prev.x) * k) / prev.k,
            y: target.cy - ((target.cy - prev.y) * k) / prev.k,
          });
          applyTransform(false);
          if (settled) {
            wheelFrameRef.current = null;
            wheelTargetRef.current = null;
          } else {
            wheelFrameRef.current = requestAnimationFrame(step);
          }
        };
        wheelFrameRef.current = requestAnimationFrame(step);
      };

      const onPointerDown = (event: PointerEvent) => {
        stopWheelZoom();
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointersRef.current.size === 2) {
          const [a, b] = [...pointersRef.current.values()];
          pinchRef.current = {
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            midX: (a.x + b.x) / 2,
            midY: (a.y + b.y) / 2,
          };
          suppressClickRef.current = true;
          dragRef.current = null;
        } else if (pointersRef.current.size === 1) {
          suppressClickRef.current = false;
          dragRef.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            tx: transformRef.current.x,
            ty: transformRef.current.y,
          };
        }
      };

      const onPointerMove = (event: PointerEvent) => {
        if (!pointersRef.current.has(event.pointerId)) return;
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

        if (pointersRef.current.size === 2 && pinchRef.current) {
          const [a, b] = [...pointersRef.current.values()];
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          const midX = (a.x + b.x) / 2;
          const midY = (a.y + b.y) / 2;
          const prevPinch = pinchRef.current;
          const { left, top } = wrapOriginRef.current;
          const prev = transformRef.current;
          const { min, max } = getZoomBounds();
          const factor = prevPinch.distance > 1 ? distance / prevPinch.distance : 1;
          const k = clampZoom(prev.k * factor, min, max);
          trackZoom(prev.k, k);
          const cx = midX - left;
          const cy = midY - top;
          const panDx = midX - prevPinch.midX;
          const panDy = midY - prevPinch.midY;
          const translatedX = prev.x + panDx;
          const translatedY = prev.y + panDy;
          transformRef.current = clampCamera({
            k,
            x: cx - ((cx - translatedX) * k) / prev.k,
            y: cy - ((cy - translatedY) * k) / prev.k,
          });
          pinchRef.current = { distance, midX, midY };
          applyTransform(event.isTrusted);
          return;
        }

        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        const dragThreshold = event.pointerType === 'touch' ? 8 : 4;
        if (Math.hypot(dx, dy) > dragThreshold) {
          suppressClickRef.current = true;
          if (event.isTrusted && !svg.hasPointerCapture(event.pointerId)) {
            try {
              svg.setPointerCapture(event.pointerId);
            } catch {}
          }
        }
        if (suppressClickRef.current) {
          const rawX = drag.tx + dx;
          const rawY = drag.ty + dy;
          const clamped = clampCamera({
            ...transformRef.current,
            x: rawX,
            y: rawY,
          });
          if (clamped.x !== rawX || clamped.y !== rawY) {
            drag.x = event.clientX;
            drag.y = event.clientY;
            drag.tx = clamped.x;
            drag.ty = clamped.y;
          }
          transformRef.current = clamped;
          applyTransform(event.isTrusted);
        }
      };

      const endPointer = (event: PointerEvent) => {
        const wasPinching = Boolean(pinchRef.current);
        const wasPanning = Boolean(dragRef.current && suppressClickRef.current && !wasPinching);
        pointersRef.current.delete(event.pointerId);
        pinchRef.current = null;

        if (pointersRef.current.size === 1) {
          // Seamless handoff from 2-finger pinch to 1-finger pan without triggering an accidental tap
          const [[remainingId, pt]] = [...pointersRef.current.entries()];
          dragRef.current = {
            id: remainingId,
            x: pt.x,
            y: pt.y,
            tx: transformRef.current.x,
            ty: transformRef.current.y,
          };
          suppressClickRef.current = true;
          if (wasPinching) applyTransform(false);
          return;
        }

        dragRef.current = null;
        if (wasPanning || wasPinching) {
          applyTransform(false);
        }
        if (pointersRef.current.size === 0) {
          setTimeout(() => {
            suppressClickRef.current = false;
          }, 0);
        }
      };

      const onBlur = () => {
        stopWheelZoom();
        const wasPanning = Boolean(dragRef.current && suppressClickRef.current && !pinchRef.current);
        pointersRef.current.clear();
        dragRef.current = null;
        pinchRef.current = null;
        suppressClickRef.current = false;
        if (wasPanning) {
          applyTransform(false);
        }
      };

      const onLostCapture = (event: PointerEvent) => {
        // Ignore bubbled lostpointercapture from child stars/labels when svg takes capture on touch.
        if (event.target !== svg) return;
        const wasPanning = Boolean(dragRef.current?.id === event.pointerId && suppressClickRef.current && !pinchRef.current);
        pointersRef.current.delete(event.pointerId);
        if (dragRef.current?.id === event.pointerId) dragRef.current = null;
        pinchRef.current = null;
        if (wasPanning) {
          applyTransform(false);
        }
        if (pointersRef.current.size === 0) {
          setTimeout(() => {
            suppressClickRef.current = false;
          }, 0);
        }
      };

      const preventSafariGesture = (event: Event) => {
        event.preventDefault();
      };

      svg.addEventListener('wheel', onWheel, { passive: false });
      svg.addEventListener('gesturestart', preventSafariGesture, { passive: false });
      svg.addEventListener('gesturechange', preventSafariGesture, { passive: false });
      svg.addEventListener('gestureend', preventSafariGesture, { passive: false });
      svg.addEventListener('pointerdown', onPointerDown);
      svg.addEventListener('lostpointercapture', onLostCapture);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', endPointer);
      window.addEventListener('pointercancel', endPointer);
      window.addEventListener('blur', onBlur);

      return () => {
        stopWheelZoom();
        window.clearTimeout(restoreTimer);
        skipLabelsAfter.current = Infinity;
        ambient.classList.remove('zoom-hidden');
        svg.removeEventListener('wheel', onWheel);
        svg.removeEventListener('gesturestart', preventSafariGesture);
        svg.removeEventListener('gesturechange', preventSafariGesture);
        svg.removeEventListener('gestureend', preventSafariGesture);
        svg.removeEventListener('pointerdown', onPointerDown);
        svg.removeEventListener('lostpointercapture', onLostCapture);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', endPointer);
        window.removeEventListener('pointercancel', endPointer);
        window.removeEventListener('blur', onBlur);
      };
    }, [applyTransform, clampCamera, getZoomBounds, renderMap, stopWheelZoom, zoom]);

    const skySrc = React.useMemo(() => new URL('images/sky-night.jpg', document.baseURI).href, []);
    const isIconOnlyFit = viewportLayout === 'mobile' || viewportLayout === 'landscape';

    return (
      <div id="map-wrap" ref={wrapRef} className="canvas-surface fixed inset-0 w-full h-full overflow-hidden">
        {isDark ? (
          <>
            <img ref={skyRef} src={skySrc} alt="" aria-hidden="true" decoding="async" className="sky-backdrop" />
            <div aria-hidden="true" className="sky-vignette" />
          </>
        ) : (
          <svg className="orbit-guides" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
            <g transform="translate(242 225)">
              <circle r="164" />
              <circle r="172" strokeDasharray="70 12 3 12" />
              <circle r="456" />
              <circle r="463" strokeDasharray="120 22 15 8" />
            </g>
            <g transform="translate(1040 370)">
              <circle r="352" />
              <circle r="496" strokeDasharray="285 15 45 15" />
              <circle r="646" />
            </g>
          </svg>
        )}
        <svg
          id="map"
          ref={svgRef}
          tabIndex={0}
          role="img"
          aria-label={`${view === 'melody' ? 'Melody similarity' : 'Music similarity'} map. Each point represents one recording. Click a point to select and listen.`}
        >
          <defs>
            {COMPOSER_GLOW_STOPS.map(({ id, color }) => (
              <radialGradient key={id} id={id} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={color} stopOpacity="0.46" />
                <stop offset="38%" stopColor={color} stopOpacity="0.2" />
                <stop offset="72%" stopColor={color} stopOpacity="0.05" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </radialGradient>
            ))}
          </defs>
          <g id="connections" ref={connectionsRef} />
          <g id="points" ref={pointsRef} />
          <g id="labels" ref={labelsRef}>
            <g className="ambient-labels" ref={ambientLabelsRef} />
          </g>
        </svg>

        {/* Hover Tooltip */}
        <div
          id="tooltip"
          ref={tooltipRef}
          hidden
          className="pointer-events-none absolute z-30 max-w-[300px] whitespace-pre-line rounded-xl bg-[var(--tooltip-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--tooltip-ink)] shadow-[var(--shadow-popover)]"
        />

        <div
          ref={captionRef}
          className={cn(
            'composer-key absolute z-10 transition-none max-w-[calc(100vw-var(--safe-left)-var(--safe-right)-16px)]',
            viewportLayout === 'desktop'
              ? 'left-3 top-[66px]'
              : viewportLayout === 'landscape'
                ? 'left-[max(0.5rem,var(--safe-left))] bottom-[var(--dock-clearance,max(0.5rem,var(--safe-bottom)))] flex flex-wrap items-end gap-1.5'
                : viewportLayout === 'tablet'
                  ? cn('left-3', transportVisible ? 'bottom-[78px]' : 'bottom-3')
                  : 'left-[max(0.5rem,var(--safe-left))] bottom-[max(0.75rem,var(--safe-bottom))]',
          )}
        >
          {view === 'melody' && (
            <div className={cn('composer-legend flex w-fit items-center gap-1.5 text-xs text-[var(--ink)]', viewportLayout !== 'landscape' && 'mb-1.5')}>
              <span className="link-key melody" aria-hidden="true" />Lead
              <span className="link-key arrangement ml-2" aria-hidden="true" />Arrangement
            </div>
          )}
          <details className="composer-legend w-fit text-xs">
            <summary className="w-fit cursor-pointer select-none text-[var(--ink)]">Composer colors</summary>
            <div className={cn('subtle-scroll mt-3 grid grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto pr-1', viewportLayout === 'landscape' ? 'max-h-[30dvh]' : 'max-h-[42dvh]')}>
              {[...new Set((library?.tracks ?? []).map(t => t.composer))].sort().map(composer => (
                <span key={composer} className="flex items-center gap-2 text-[var(--ink-secondary)]">
                  <span className="composer-swatch" style={{ backgroundColor: composerColor(composer) }} />{composer}
                </span>
              ))}
            </div>
          </details>
        </div>

        {/* Always-horizontal Spatial Zoom Toolbar (rendered in TopHud on compact landscape so it never piles over the bottom dock) */}
        {viewportLayout !== 'landscape' && (
          <div
            ref={toolsRef}
            className={cn(
              'map-tools hud-surface pointer-events-auto absolute flex items-center gap-0.5 rounded-2xl p-1',
              viewportLayout === 'desktop'
                ? 'top-3 left-1/2 -translate-x-1/2 z-30'
                : viewportLayout === 'tablet'
                  ? 'left-3 top-[60px] z-20'
                  : 'right-[max(0.5rem,var(--safe-right))] top-[var(--mobile-panel-top)] z-20',
            )}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button id="zoom-out" aria-keyshortcuts="-" variant="hud" size="icon" aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>
                  <Minus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Zoom out (-)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button id="zoom-in" aria-keyshortcuts="+ =" variant="hud" size="icon" aria-label="Zoom in" onClick={() => zoom(1.5)}>
                  <Plus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Zoom in (+)</TooltipContent>
            </Tooltip>

            <span className="mx-0.5 h-4 w-px bg-[var(--border)]" />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  id="fit" aria-keyshortcuts="0"
                  variant="hud"
                  size={isIconOnlyFit ? 'icon' : 'sm'}
                  aria-label="Fit recordings"
                  onClick={fit}
                  className={cn(!isIconOnlyFit && 'px-2.5 text-xs')}
                >
                  <Maximize className="h-3.5 w-3.5" />
                  {!isIconOnlyFit && <span>Fit</span>}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Fit all filtered tracks (0)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button id="locate" aria-keyshortcuts="C" variant="hud" size="icon" aria-label="Locate selection" onClick={locateSelected}>
                  <Crosshair className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Locate selected track (C)</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
    );
  }),
);
