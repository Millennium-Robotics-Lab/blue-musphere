import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { compactProjectionGaps, distance } from '../scripts/analyze-layout.mjs';

test('gap compaction moves remote groups without changing their internal geometry', () => {
  const points = [[0,0],[1,0],[0,1],[1,1],[100,100],[101,100],[100,101],[101,101]];
  const original = structuredClone(points);
  const compact = compactProjectionGaps(points);
  assert.deepEqual(points, original);
  for (const group of [[0,1,2,3],[4,5,6,7]]) {
    for (const i of group) for (const j of group) {
      assert.ok(Math.abs(distance(points[i],points[j])-distance(compact[i],compact[j]))<1e-10);
    }
  }
  assert.ok(distance(compact[3],compact[4]) <= 6 + 1e-10);
  assert.ok(distance(compact[3],compact[4]) >= 1);
  assert.deepEqual(compactProjectionGaps([[0,0],[1,0],[2,0],[3,0]]), [[0,0],[1,0],[2,0],[3,0]]);
  assert.deepEqual(compactProjectionGaps([[1,1],[1,1],[1,1]]), [[1,1],[1,1],[1,1]]);
  assert.deepEqual(compactProjectionGaps([]), []);
});

test('published music map covers matching recordings and uses full embedding neighbors', async () => {
  const read = async path => JSON.parse(await fs.readFile(new URL(path, import.meta.url), 'utf8'));
  const [library, layout] = await Promise.all([
    read('../public/library.json'), read('../public/music-layout.json'),
  ]);
  let analysis = null;
  try {
    analysis = await read('../research/music/full.json');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const records = analysis ? new Map(analysis.tracks.map(t => [t.trackId, t])) : null;
  const byId = new Map(library.tracks.map(t => [t.id, t]));
  const published = new Map(layout.tracks.map(t => [t.trackId, t]));
  assert.equal(published.size, library.tracks.length);
  if (analysis) assert.equal(layout.model.revision, analysis.model.revision);
  assert.equal(layout.selected, layout.candidates[0].id);
  for (const track of library.tracks) {
    const item = published.get(track.id);
    const record = records?.get(track.id);
    assert.equal(item.audioHash, track.audioHash);
    assert.ok(Number.isFinite(item.position.x) && Number.isFinite(item.position.y));
    assert.equal(item.neighbors.length, 20);
    const hashes = new Set([track.audioHash]);
    for (const neighbor of item.neighbors) {
      const targetTrack = byId.get(neighbor.trackId);
      assert.ok(targetTrack && !hashes.has(targetTrack.audioHash));
      hashes.add(targetTrack.audioHash);
      assert.ok(Number.isFinite(neighbor.score) && neighbor.score >= -1 && neighbor.score <= 1.0001);
      if (record) {
        const other = records.get(neighbor.trackId);
        assert.ok(other);
        const cosine = record.embedding.reduce((sum, v, i) => sum + v * other.embedding[i], 0);
        assert.ok(Math.abs(cosine - neighbor.score) < 1e-6);
      }
    }
    assert.ok(item.neighbors.every((n, i, all) => !i || n.score <= all[i - 1].score));
  }
});
