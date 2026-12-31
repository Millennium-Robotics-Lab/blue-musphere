import * as React from 'react';

export type ViewportLayout = 'desktop' | 'tablet' | 'mobile' | 'landscape';

export interface ViewportState {
  layout: ViewportLayout;
  width: number;
  height: number;
  keyboardInset: number;
  isCoarsePointer: boolean;
  /** Mobile portrait uses a 2-detent bottom sheet for Inspector. */
  isBottomSheet: boolean;
  /** Mobile portrait & compact landscape fold quick transport into Inspector instead of stacking TransportDock. */
  useInlineTransport: boolean;
  /** Narrow/short viewports avoid overlapping Library and Inspector overlays. */
  isSingleOverlay: boolean;
}

function readViewportState(): ViewportState {
  if (typeof window === 'undefined') {
    return {
      layout: 'desktop',
      width: 1440,
      height: 1000,
      keyboardInset: 0,
      isCoarsePointer: false,
      isBottomSheet: false,
      useInlineTransport: false,
      isSingleOverlay: false,
    };
  }
  const layoutWidth = window.innerWidth;
  const layoutHeight = window.innerHeight;
  const vv = window.visualViewport;
  const unzoomedVisual = vv && vv.scale <= 1.05 ? vv : null;
  const width = unzoomedVisual ? Math.round(unzoomedVisual.width) : layoutWidth;
  const height = unzoomedVisual ? Math.round(unzoomedVisual.height) : layoutHeight;
  const rawKeyboardInset = unzoomedVisual
    ? Math.max(0, Math.round(layoutHeight - (unzoomedVisual.height + unzoomedVisual.offsetTop)))
    : 0;
  const keyboardInset = rawKeyboardInset >= 4 ? rawKeyboardInset : 0;
  const isCoarsePointer = Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  // Classify layout using layout viewport dimensions so opening the iOS keyboard doesn't flip portrait tablets to landscape.
  let layout: ViewportLayout;
  if (layoutWidth >= 560 && layoutHeight <= 500) {
    layout = 'landscape';
  } else if (layoutWidth >= 1024) {
    layout = 'desktop';
  } else if (layoutWidth >= 768) {
    layout = 'tablet';
  } else {
    layout = 'mobile';
  }

  return {
    layout,
    width,
    height,
    keyboardInset,
    isCoarsePointer,
    isBottomSheet: layout === 'mobile',
    useInlineTransport: layout === 'mobile' || layout === 'landscape',
    isSingleOverlay: layout === 'mobile' || layout === 'landscape',
  };
}

function applyKeyboardInsetCss(keyboardInset: number) {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--keyboard-inset', `${keyboardInset}px`);
}

export function useViewportLayout(): ViewportState {
  const [state, setState] = React.useState<ViewportState>(readViewportState);

  React.useEffect(() => {
    const sync = () => {
      const next = readViewportState();
      applyKeyboardInsetCss(next.keyboardInset);
      setState((prev) => {
        if (
          prev.layout === next.layout &&
          prev.width === next.width &&
          prev.height === next.height &&
          prev.keyboardInset === next.keyboardInset &&
          prev.isCoarsePointer === next.isCoarsePointer
        ) {
          return prev;
        }
        return next;
      });
    };

    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    const coarseMq = window.matchMedia?.('(pointer: coarse)');
    coarseMq?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      coarseMq?.removeEventListener?.('change', sync);
    };
  }, []);

  return state;
}
