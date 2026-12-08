import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { canonicalRecordingId, isCanonicalRecording } from '../public/recording-aliases.js';

test('confirmed duplicate pairs leave one playable map node per title', async () => {
  const read = async name => JSON.parse(await fs.readFile(new URL(`../public/${name}.json`, import.meta.url), 'utf8'));
  const [library, music, sources] = await Promise.all(['library', 'music-layout', 'youtube-sources'].map(read));
  const visible = library.tracks.filter(t => isCanonicalRecording(t.id));
  const ids = new Set(visible.map(t => t.id));
  assert.equal(visible.length, library.tracks.length - 4);
  for (const title of ['Love Cliché', 'Fruitful Blossom', 'Hue', 'Aira']) {
    const pair = library.tracks.filter(t => t.title === title);
    assert.equal(pair.length, 2);
    const retained = visible.filter(t => t.title === title);
    assert.equal(retained.length, 1);
    for (const track of pair) assert.equal(canonicalRecordingId(track.id), retained[0].id);
    assert.ok(music.tracks.some(t => t.trackId === retained[0].id && t.audioHash === retained[0].audioHash));
    assert.ok(sources.tracks.find(t => t.trackId === retained[0].id)?.selectedSource);
  }
  for (const track of music.tracks.filter(t => ids.has(t.trackId))) {
    for (const neighbor of track.neighbors.filter(n => isCanonicalRecording(n.trackId))) {
      assert.ok(ids.has(neighbor.trackId));
      assert.notEqual(neighbor.trackId, track.trackId);
    }
  }
  assert.equal(visible.filter(t => t.title === 'Undefined Behavior').length, 2);
});
