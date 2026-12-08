import * as React from 'react';

export type ViewportLayout = 'desktop' | 'tablet' | 'mobile' | 'landscape';

export interface ViewportState {
  layout: ViewportLayout;
  width: number;
  height: number;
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
      isCoarsePointer: false,
      isBottomSheet: false,
      useInlineTransport: false,
      isSingleOverlay: false,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isCoarsePointer = Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  let layout: ViewportLayout;
  if (width >= 560 && height <= 500) {
    layout = 'landscape';
  } else if (width >= 1024) {
    layout = 'desktop';
  } else if (width >= 768) {
    layout = 'tablet';
  } else {
    layout = 'mobile';
  }

  return {
    layout,
    width,
    height,
    isCoarsePointer,
    isBottomSheet: layout === 'mobile',
    useInlineTransport: layout === 'mobile' || layout === 'landscape',
    isSingleOverlay: layout === 'mobile' || layout === 'landscape',
  };
}

export function useViewportLayout(): ViewportState {
  const [state, setState] = React.useState<ViewportState>(readViewportState);

  React.useEffect(() => {
    const sync = () => {
      setState((prev) => {
        const next = readViewportState();
        if (
          prev.layout === next.layout &&
          prev.width === next.width &&
          prev.height === next.height &&
          prev.isCoarsePointer === next.isCoarsePointer
        ) {
          return prev;
        }
        return next;
      });
    };

    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    const coarseMq = window.matchMedia?.('(pointer: coarse)');
    coarseMq?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      coarseMq?.removeEventListener?.('change', sync);
    };
  }, []);

  return state;
}
