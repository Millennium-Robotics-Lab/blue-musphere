import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { isCanonicalRecording } from '../public/recording-aliases.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const publicDir = path.join(root, 'public');

const r2 = (n) => Math.round(n * 100) / 100;
const r4 = (n) => Math.round(n * 10000) / 10000;

const [library, music] = await Promise.all([
  fs.readFile(path.join(publicDir, 'library.json'), 'utf8').then(JSON.parse),
  fs.readFile(path.join(publicDir, 'music-layout.json'), 'utf8').then(JSON.parse),
]);

if (library.version !== 2) throw new Error('Unsupported library.json version');
if (music.version !== 1) throw new Error('Unsupported music-layout.json version');

const musicById = new Map(music.tracks.map((t) => [t.trackId, t]));
if (musicById.size !== library.tracks.length) {
  throw new Error('music-layout.json coverage mismatch against library.json');
}

const canonicalTracks = library.tracks.filter((t) => isCanonicalRecording(t.id));
const idToIndex = new Map(canonicalTracks.map((t, i) => [t.id, i]));
const hashToShort = new Map();
const shortHash = (h) => {
  if (!h) return null;
  let id = hashToShort.get(h);
  if (id === undefined) {
    id = String(hashToShort.size);
    hashToShort.set(h, id);
  }
  return id;
};

const tracks = canonicalTracks.map((t) => {
  const m = musicById.get(t.id);
  if (!m || m.audioHash !== t.audioHash || !Number.isFinite(m.position.x) || !Number.isFinite(m.position.y)) {
    throw new Error(`music-layout.json mismatch for track ${t.id}`);
  }
  const f = t.measurement?.features;
  const mn = [];
  for (const n of m.neighbors) {
    const idx = idToIndex.get(n.trackId);
    if (idx !== undefined) mn.push([idx, r4(n.score)]);
  }
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    sourceTitle: t.sourceTitle,
    recordingLabel: t.recordingLabel,
    index: t.index,
    composer: t.composer,
    vocalist: t.vocalist,
    sourceCredit: t.sourceCredit,
    duration: t.duration != null ? r2(t.duration) : null,
    titleStatus: t.titleStatus,
    composerStatus: t.composerStatus,
    sourceUrl: t.sourceUrl,
    context: t.context,
    reviewStatus: t.reviewStatus,
    audioHash: shortHash(t.audioHash),
    measurement: t.measurement
      ? {
          duration: r2(t.measurement.duration),
          codec: t.measurement.codec,
          sampleRate: t.measurement.sampleRate,
          channels: t.measurement.channels,
          excerpts: (t.measurement.excerpts || []).map((e) => ({
            startSeconds: r2(e.startSeconds),
            durationSeconds: r2(e.durationSeconds),
          })),
          features: f
            ? {
                centroidHz: r2(f.centroidHz),
                rolloffHz: r2(f.rolloffHz),
                spectralFlatness: r4(f.spectralFlatness),
                zeroCrossingRate: r4(f.zeroCrossingRate),
                spectralFlux: r4(f.spectralFlux),
                transientRate: r4(f.transientRate),
              }
            : null,
        }
      : null,
    quality: t.quality
      ? {
          hashMatches: t.quality.hashMatches,
          sampleDecode: t.quality.sampleDecode,
        }
      : null,
    layouts: {
      similarity: { x: r2(m.position.x), y: r2(m.position.y) },
    },
    mn,
    identicalFiles: (t.identicalFiles || []).filter(isCanonicalRecording),
  };
});

const atlas = {
  version: 2,
  audit: library.audit,
  layouts: {
    ...library.layouts,
    selected: music.selected,
    candidates: music.candidates,
  },
  tracks,
};

const json = JSON.stringify(atlas);
const outPath = path.join(publicDir, 'atlas.json');
await fs.writeFile(outPath, json);

const gz = zlib.gzipSync(json, { level: 9 }).length;
const br = zlib.brotliCompressSync(json).length;
console.log(
  `Built public/atlas.json (${(json.length / 1024).toFixed(1)} KB raw · ${(gz / 1024).toFixed(1)} KB gzip · ${(br / 1024).toFixed(1)} KB brotli)`,
);
