import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { isCanonicalRecording } from '../public/recording-aliases.js';
import { neighborhoodQuality, normalizeProjection, quantile } from './analyze-layout.mjs';

const read = async path => JSON.parse(await fs.readFile(path, 'utf8'));
const library = (await read('public/library.json')).tracks.filter(t => isCanonicalRecording(t.id));
const n = library.length;
const round = x => +x.toFixed(4);
const scores = library.map(() => new Float64Array(n));

async function rankings(method) {
  const minimumSeconds = method === 'melody' ? 8 : 20;
  const { ids, hashes, pairs, version, method: sourceMethod = 'melody' } = await read(`research/${method}/full.json`);
  assert.equal(sourceMethod, method);
  assert.equal(version, 1);
  assert.deepEqual(ids, library.map(t => t.id));
  assert.deepEqual(hashes, library.map(t => t.audioHash));
  assert.equal(new Set(hashes).size, n);
  assert.equal(pairs.length, n * (n - 1) / 2);
  const rows = ids.map(() => []);
  const validTime = (i, from, to) => from >= 0 && from < to && to <= library[i].duration + .2;
  for (const [i, j, raw, a, b, c, d] of pairs) {
    assert.ok(i < j && raw > 0 && Number.isFinite(raw));
    assert.ok(validTime(i, a, b) && validTime(j, c, d), 'Invalid match times for ' + ids[i] + ' / ' + ids[j]);
    rows[i].push({ j, raw, times: [a,b,c,d] });
    rows[j].push({ j: i, raw, times: [c,d,a,b] });
  }
  // Adjust for tracks that align easily with much of the library. The ratio
  // compares this pair to both typical matches, independent of title metadata.
  const typical = rows.map(row => quantile(row.map(r => r.raw), .5));
  for (const [i, row] of rows.entries()) {
    assert.equal(new Set(row.map(r => r.j)).size, n - 1);
    for (const r of row) {
      const baseline = Math.sqrt(typical[i] * typical[r.j]);
      r.score = r.raw / (r.raw + 3 * baseline);
      scores[i][r.j] = Math.max(scores[i][r.j], round(r.score));
    }
    row.sort((a,b) => b.score - a.score || a.j - b.j);
  }

  // Keep the evaluation rankings and both directions of every displayable pair.
  const tracks = rows.map(row => ({
    matches: row.filter((r,k) => k < 20 || round(r.score) >= .40)
      .map(r => [r.j, round(r.score), ...r.times]),
  }));
  // Prioritize direct, reciprocal matches for listening review. Do not infer
  // transitive relations or assign names from imported credits.
  for (const [i, track] of tracks.entries()) {
    track.priority = track.matches.slice(0, 4)
      .filter(([j, score, a, b, c, d]) => score >= .60 && Math.min(b-a,d-c) >= minimumSeconds &&
        tracks[j].matches.slice(0, 4).some(([k]) => k === i))
      .map(([j]) => j);
  }
  return tracks;
}

const melody = await rankings('melody');
const arrangement = await rankings('arrangement');
// Only one spring per pair, even when both methods find the same recording.
// Below the default cutoff, only mutual best matches get a weak spring.
// Otherwise the large number of weak pairs collapses the center of the graph.
const best = scores.map(row => row.indexOf(Math.max(...row)));
const springs = [];
for (let i = 0; i < n; i++) {
  for (let j = i + 1; j < n; j++) {
    const score = scores[i][j];
    if (score < .4 || (score < .6 && (best[i] !== j || best[j] !== i))) continue;
    const strength = score >= .6 ? .08 + .3 * (score - .6) : .01 * ((score - .4) / .2) ** 3;
    springs.push({ i, j, length: 19 + 46 * (1 - score), strength });
  }
}

// Settle once offline. Zooming, filtering, and selection never move the stars.
function forceLayout() {
  let seed = 4021;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const nodes = library.map(() => ({ x: 900 * (random() - .5), y: 640 * (random() - .5), vx: 0, vy: 0 }));
  function push(a, b, dx, dy, factor) {
    a.vx += dx * factor;
    a.vy += dy * factor;
    b.vx -= dx * factor;
    b.vy -= dy * factor;
  }
  for (let tick = 0; tick < 800; tick++) {
    for (const { i, j, length, strength } of springs) {
      const a = nodes[i], b = nodes[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      push(a, b, dx, dy, strength * (1 - length / (Math.hypot(dx,dy) || 1)));
    }
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = 0; j < i; j++) {
        const b = nodes[j], dx = a.x - b.x, dy = a.y - b.y;
        const r2 = dx * dx + dy * dy || .01;
        const collision = r2 < 25 ** 2 ? .5 * (25 / Math.sqrt(r2) - 1) : 0;
        push(a, b, dx, dy, 1.6 / r2 + collision);
      }
    }
    const limit = Math.min(10, (800 - tick) / 20);
    for (const node of nodes) {
      node.vx = .7 * (node.vx - .0022 * node.x);
      node.vy = .7 * (node.vy - .0032 * node.y);
      const step = limit / Math.max(limit, Math.hypot(node.vx, node.vy));
      node.x += step * node.vx;
      node.y += step * node.vy;
    }
  }
  return normalizeProjection(nodes.map(({ x, y }) => [x, y]));
}

const points = forceLayout();
const tracks = library.map(({ id, audioHash },i) => ({
  id, audioHash, position: { x: round(points[i][0]), y: round(points[i][1]) },
  melody: melody[i], arrangement: arrangement[i],
}));
const quality = neighborhoodQuality(library.map((_,i) => [i]), points, 10, ([i],[j]) => 1 - scores[i][j]);
// Full-ranking retention includes many weak pairs. Also audit how many
// default links are among the ten closest stars from both endpoints.
const nearest = points.map(([x,y],i) => {
  const distances = points.map(([u,v],j) => ({ j, d: i === j ? Infinity : Math.hypot(x-u,y-v) }));
  return new Set(distances.sort((a,b) => a.d - b.d).slice(0,quality.neighbors).map(p => p.j));
});
const links = springs.filter(({ i, j }) => scores[i][j] >= .6);
quality.defaultLinks = {
  pairs: links.length,
  nearby: links.filter(({ i,j }) => nearest[i].has(j) && nearest[j].has(i)).length,
};
const selected = 'melody-force';
const candidates = [{ id: selected, name: 'Force-directed melody map', quality }];
const output = { version: 2, selected, candidates, tracks };
await fs.writeFile('public/melody-layout.tmp', JSON.stringify(output) + '\n');
await fs.rename('public/melody-layout.tmp', 'public/melody-layout.json');
console.log(candidates, tracks.length);
