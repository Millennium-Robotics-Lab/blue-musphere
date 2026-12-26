import { useEffect, useState } from 'react';
import type { LibraryData } from '@/types';
import { passageLibrary } from '@/lib/passage-layout';

export function usePassageLayout(music: LibraryData | null, active: boolean, onFailure: () => void) {
  const [library, setLibrary] = useState<LibraryData | null>(null);

  useEffect(() => {
    if (!music || library || !active) return;
    const controller = new AbortController();
    fetch(new URL('melody-layout.json', document.baseURI), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Passage data unavailable');
        const result = passageLibrary(music, await response.json());
        if (!controller.signal.aborted) setLibrary(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) onFailure();
      });
    return () => controller.abort();
  }, [music, library, active, onFailure]);

  return library;
}
