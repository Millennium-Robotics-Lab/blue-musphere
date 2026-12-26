import type { LayoutCandidate, LibraryData, PassageMatch, Point2D, Track } from '@/types';

interface Ranking {
  priority: number[];
  matches: Array<[number, number, number, number, number, number]>;
}

interface PassageData {
  version: number;
  selected: string;
  candidates: LayoutCandidate[];
  tracks: Array<{
    id: string;
    audioHash: string;
    position: Point2D;
    melody: Ranking;
    arrangement: Ranking;
  }>;
}

export function passageLibrary(library: LibraryData, data: PassageData): LibraryData {
  const rows = data.tracks;
  if (data.version !== 2 || rows.length !== library.tracks.length ||
      data.selected !== 'melody-force' || !data.candidates.some(c => c.id === data.selected)) {
    throw new Error('Passage layout coverage mismatch');
  }
  const tracks = library.tracks.map((track, i) => {
    const { id, audioHash, position } = rows[i];
    // The compact atlas substitutes numeric labels for full file hashes.
    if (track.id !== id || (track.audioHash.length === 64 && track.audioHash !== audioHash) ||
        !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      throw new Error('Passage layout does not match this library');
    }
    const merged = new Map<number, PassageMatch>();
    for (const method of ['melody', 'arrangement'] as const) {
      const { matches, priority } = rows[i][method];
      if (matches.length < 20) throw new Error('Incomplete passage ranking');
      const seen = new Set([i]);
      for (const [index, score, start, end, otherStart, otherEnd] of matches) {
        if (!Number.isInteger(index) || !rows[index] || seen.has(index) || !(score >= 0 && score <= 1) ||
            ![score, start, end, otherStart, otherEnd].every(Number.isFinite) ||
            !(start >= 0 && start < end && end <= track.duration + .2) ||
            !(otherStart >= 0 && otherStart < otherEnd && otherEnd <= library.tracks[index].duration + .2)) {
          throw new Error('Invalid passage match');
        }
        seen.add(index);
        let match = merged.get(index);
        if (!match) {
          const sameCatalogEntry = Boolean(track.sourceUrl?.includes('#track') &&
            track.sourceUrl === library.tracks[index].sourceUrl);
          match = { trackId: rows[index].id, sameCatalogEntry, score, evidence: [] };
          merged.set(index, match);
        }
        match.score = Math.max(match.score, score);
        match.evidence.push({ method, score, priority: priority.includes(index), start, end, otherStart, otherEnd });
      }
    }
    const passageMatches = [...merged.values()].sort((a,b) => b.score - a.score || a.trackId.localeCompare(b.trackId));
    return {
      ...track, layouts: { ...track.layouts, melody: position },
      neighbors: passageMatches.map(n => n.trackId), passageMatches,
    };
  });
  return { ...library, tracks, layouts: { ...library.layouts, selected: data.selected, candidates: data.candidates } };
}

// Bound the number of rays and inspector rows at exploratory cutoffs.
export function visibleNeighbors(track: Track) {
  return track.neighbors.slice(0, track.passageMatches ? 8 : 4);
}
