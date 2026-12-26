import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { isCanonicalRecording } from '../public/recording-aliases.js';

const read = async name => JSON.parse(await fs.readFile(new URL('../public/' + name + '.json', import.meta.url)));
const graph = await read('melody-layout');
const ranking = method => graph.tracks.map(t => ({ ...t, ...t[method] }));
const melody = { tracks: ranking('melody') };
const arrangement = { tracks: ranking('arrangement') };
const library = (await read('library')).tracks.filter(t => isCanonicalRecording(t.id));

for (const [method, layout, minimumSeconds] of [['melody', melody, 8], ['arrangement', arrangement, 20]]) {
  const { tracks } = layout;
  test(`${method} rankings and matched passages cover the canonical library`, () => {
    assert.deepEqual(tracks.map(t => t.id), library.map(t => t.id));
    for (const [i, t] of tracks.entries()) {
      assert.equal(t.audioHash, library[i].audioHash);
      assert.ok(Number.isFinite(t.position.x) && Number.isFinite(t.position.y));
      assert.ok(t.matches.length >= 20);
      const seen = new Set([i]);
      let prev = 1;
      const priority = [];
      for (const [j,score,a,b,c,d] of t.matches) {
        assert.ok(Number.isInteger(j) && tracks[j] && !seen.has(j));
        assert.ok(score <= prev && score > 0);
        assert.ok(a >= 0 && a < b && b <= library[i].duration + .2);
        assert.ok(c >= 0 && c < d && d <= library[j].duration + .2);
        const reverse = tracks[j].matches.find(([k]) => k === i);
        if (score >= .4) assert.ok(reverse);
        if (reverse) assert.deepEqual(reverse, [i,score,c,d,a,b]);
        if (score >= .6 && seen.size <= 4 && Math.min(b-a,d-c) >= minimumSeconds &&
            tracks[j].matches.slice(0,4).includes(reverse)) priority.push(j);
        seen.add(j);
        prev = score;
      }
      assert.deepEqual(t.priority, priority);
    }
  });
}

const { tracks } = melody;
test('melody retrieval stays useful on repeated titles and contrasting arrangements', () => {
  const repeated = library.flatMap((t,i) => library.some(u => t !== u && t.title === u.title) ? [i] : []);
  const top = i => tracks[i].matches.slice(0,4).map(([j]) => library[j].title);
  const hits = repeated.filter(i => top(i).includes(library[i].title));
  assert.ok(hits.length >= .75 * repeated.length);
  assert.ok(top(tracks.findIndex(t => t.id === 'ba-bgm-001-original')).includes('Constant Moderato ~Piano Arrange~'));
  assert.ok(top(tracks.findIndex(t => t.id === 'ba-bgm-034-original')).includes('Aoharu Band Arrange'));
});

test('Burning love has independent lead and arrangement rankings in both directions', () => {
  const rows = arrangement.tracks;
  const original = rows.findIndex(t => t.id === 'ba-bgm-077-original');
  const live = rows.findIndex(t => t.id === 'ba-bgm-variant-abd2cff12b0a5d15-original');
  for (const [i,j] of [[live,original],[original,live]]) {
    const [first, score, a, b, c, d] = rows[i].matches[0];
    assert.equal(first, j);
    assert.ok(score > .75 && b-a >= 90 && d-c >= 90);
    assert.ok(rows[i].priority.includes(j));
    assert.notDeepEqual(rows[i].matches.slice(0,4), melody.tracks[i].matches.slice(0,4));
  }
});

test('arrangements retrieve imported versions across the library', () => {
  const queries = library.flatMap((t,i) => t.sourceUrl?.includes('#track') &&
    library.some(u => u !== t && u.sourceUrl === t.sourceUrl) ? [i] : []);
  assert.ok(queries.length >= 97);
  for (const i of queries) {
    assert.ok(arrangement.tracks[i].matches.slice(0,4)
      .some(([j]) => library[i].sourceUrl === library[j].sourceUrl), library[i].id);
  }
});

test('the force layout separates stars and preserves direct links from both methods', () => {
  assert.equal(graph.version, 2);
  assert.equal(graph.selected, 'melody-force');
  assert.equal(graph.selected, graph.candidates[0].id);
  const linked = new Set(), distant = new Set();
  for (const [j,t] of graph.tracks.entries()) {
    const dist = u => Math.hypot(t.position.x - u.position.x, t.position.y - u.position.y);
    const nearest = graph.tracks.filter(u => u !== t).sort((a,b) => dist(a) - dist(b)).slice(0,10);
    assert.ok(dist(nearest[0]) > 12);
    const ids = new Set([...t.melody.matches, ...t.arrangement.matches]
      .filter(([,score]) => score >= .6).map(([i]) => i));
    for (const i of ids) {
      const pair = [i,j].sort().join('/');
      linked.add(pair);
      if (!nearest.includes(graph.tracks[i])) distant.add(pair);
      assert.ok(dist(graph.tracks[i]) < 60);
    }
  }
  assert.ok(linked.size >= 150 && distant.size / linked.size < .05);
  assert.deepEqual(graph.candidates[0].quality.defaultLinks, { pairs: linked.size, nearby: linked.size - distant.size });
});
