import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { UMAP } from 'umap-js';
import { distance, neighborhoodQuality, normalizeProjection, compactProjectionGaps } from './analyze-layout.mjs';

const library = JSON.parse(await fs.readFile('public/library.json', 'utf8'));
const music = JSON.parse(await fs.readFile('research/music/full.json', 'utf8'));
const records = new Map(music.tracks.map(t => [t.trackId, t]));
assert.equal(records.size, library.tracks.length, 'Music analysis must cover the full library');
for (const track of library.tracks) {
  const record = records.get(track.id);
  assert.equal(record?.audioHash, track.audioHash, `${track.id}: recording hash mismatch`);
  assert.equal(record.embedding.length, 768);
  assert.ok(record.embedding.every(Number.isFinite));
  assert.ok(Math.abs(Math.hypot(...record.embedding) - 1) < 1e-5);
}
// Unit-vector Euclidean distance preserves cosine neighbor order. Fit aliases once.
const unique = [...new Map(music.tracks.map(t => [t.audioHash, t])).values()];
const vectors = unique.map(t => t.embedding);
const candidates = [10, 15, 30].map(nNeighbors => {
  let seed = 4021;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const parameters = { nNeighbors, minDist: .65 };
  const rawProjection = new UMAP({ ...parameters, nComponents: 2, distanceFn: distance, random }).fit(vectors);
  const projection = compactProjectionGaps(rawProjection);
  return { id: `music-umap-${nNeighbors}`, name: `Music UMAP (${nNeighbors} neighbors)`, parameters,
    quality: neighborhoodQuality(vectors, projection), projection };
}).sort((a, b) => b.quality.neighborRetention - a.quality.neighborRetention);
const selected = candidates[0];
const points = normalizeProjection(selected.projection);
const positions = new Map(unique.map((t, i) => [t.audioHash, { x: points[i][0], y: points[i][1] }]));
const tracks = library.tracks.map(track => {
  const record = records.get(track.id);
  const neighbors = unique.filter(t => t.audioHash !== track.audioHash)
    .map(t => ({ trackId: t.trackId, score: record.embedding.reduce((sum, v, i) => sum + v * t.embedding[i], 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 20);
  return { trackId: track.id, audioHash: track.audioHash, position: positions.get(track.audioHash), neighbors };
});
const output = { version: 1, model: music.model, method: music.method,
  displayAdjustment: { method: 'Compact long minimum-spanning-tree gaps by translating local groups', gapFactor: 6 },
  analysisCreatedAt: music.createdAt, sectionCount: music.tracks.reduce((n, t) => n + t.sections.length, 0),
  selected: selected.id, candidates: candidates.map(({ projection, ...summary }) => summary), tracks };
await fs.writeFile('public/music-layout.tmp', JSON.stringify(output, null, 2) + '\n');
await fs.rename('public/music-layout.tmp', 'public/music-layout.json');
console.log(JSON.stringify({ tracks: tracks.length, selected: output.selected, quality: selected.quality }));
