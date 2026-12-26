export type PassageMethod = 'melody' | 'arrangement';
export type ViewMode = 'similarity' | 'melody';
export type ThemeMode = 'light' | 'dark';
export type PlaybackProvider = 'youtube' | 'bilibili';

export interface AudioFeatures {
  centroidHz: number;
  rolloffHz: number;
  spectralFlatness: number;
  zeroCrossingRate?: number;
  spectralFlux?: number;
  transientRate: number;
  mfccMedian?: number[];
}

export interface TrackMeasurement {
  duration: number;
  codec?: string;
  sampleRate?: number;
  channels?: number;
  excerpts: Array<{ startSeconds: number; durationSeconds: number }>;
  features: AudioFeatures;
}

export interface TrackQuality {
  fileExists: boolean;
  catalogNoteMatch: boolean;
  hashMatches: boolean | null;
  sampleDecode: string;
  durationDifferenceSeconds?: number;
  error?: string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface PassageMatch {
  trackId: string;
  score: number;
  sameCatalogEntry: boolean;
  evidence: PassageEvidence[];
}

export interface PassageEvidence {
  method: PassageMethod;
  score: number;
  priority: boolean;
  start: number;
  end: number;
  otherStart: number;
  otherEnd: number;
}

export interface Track {
  id: string;
  number: string;
  title: string;
  sourceTitle?: string;
  recordingLabel?: string;
  index?: number;
  composer: string;
  vocalist?: string;
  sourceCredit?: string;
  creditSources?: string[];
  duration: number;
  titleStatus: string;
  composerStatus: string;
  sourceUrl?: string;
  context?: string;
  reviewStatus: string;
  note?: string;
  audioHash: string;
  measurement: TrackMeasurement | null;
  quality: TrackQuality;
  x?: number;
  y?: number;
  layouts?: {
    measurements?: Point2D;
    similarity?: Point2D;
    melody?: Point2D;
  };
  neighbors: string[];
  passageMatches?: PassageMatch[];
  musicNeighbors?: Array<{ trackId: string; score: number }>;
  identicalFiles?: string[];
}

export interface LayoutCandidate {
  id: string;
  name: string;
  parameters?: Record<string, unknown>;
  quality: {
    neighbors: number;
    neighborRetention: number;
    defaultLinks?: { pairs: number; nearby: number };
    trustworthiness: number;
  };
}

export interface LibraryAudit {
  checkedAt: string;
  scope: string;
  notes: number;
  recordings: number;
  skippedNotes: Array<{ name: string; reason: string }>;
  measured: number;
  unmeasured: number;
  distinctAudioHashes: number;
  duplicateFileEntries: number;
  fileMissing: number;
  hashMismatches: number;
  staleMeasurements: number;
  catalogNoteMismatches: number;
  missingTitles: number;
  hashComparisonsUnavailable: number;
  placeholderTitles: number;
  unknownComposers: number;
  importedCreditsNotIndependentlyVerified: number;
  durationDifferencesOverOneSecond: number;
  limits: string[];
}

export interface MusicLayout {
  version: number;
  selected: string;
  candidates: LayoutCandidate[];
  tracks: Array<{ trackId: string; audioHash: string; position: Point2D; neighbors: Array<{ trackId: string; score: number }> }>;
}

export interface LibraryData {
  version: number;
  importedAt: string;
  method: string;
  audit: LibraryAudit;
  layouts: {
    selected: string;
    candidates: LayoutCandidate[];
    physicalBounds: {
      centroidHz: [number, number];
      transientRate: [number, number];
    };
  };
  tracks: Track[];
}

export interface VideoSource {
  provider?: PlaybackProvider;
  videoId: string;
  bvid?: string;
  cid?: number | null;
  page?: number;
  url: string;
  title: string;
  channel: string;
  channelId?: string | null;
  sourceType: 'official' | 'community' | string;
  videoDurationSeconds?: number | null;
  matchBasis?: string;
  relatedOnly?: boolean;
  embeddingStatus?: string;
  warnings?: string[];
}

export interface SourceEntry {
  trackId: string;
  number: string;
  title: string;
  status: string;
  selectedSource: VideoSource | null;
  candidates: VideoSource[];
  notes?: string[];
}

export interface SourceInventory {
  version: number;
  provider?: PlaybackProvider;
  tracks: SourceEntry[];
}

export type YouTubeInventory = SourceInventory;

export interface CameraTransform {
  x: number;
  y: number;
  k: number;
}
