import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { contextFeatures, buildRelations, addCuratedRelations } from '../scripts/build-game-context.mjs';

test('editorial settings and superseded lobby labels do not become relationships', () => {
  const features = contextFeatures({ id: 'variant', suitability: { settings: ['beach'], reported_game_context: { lobby_characters: ['Old label'], previous_lobby_reports: ['Old label'], backgrounds: ['BG_Beach'], summary: ['event theme'] } } });
  assert.deepEqual(features, []);
});
test('same episode is reported separately from a weaker character association', () => {
  const source = { id: 'x', suitability: { reported_game_context: { relationship_story_reports: [{ page: 'A/Relationship Story/1', source: 'https://example.test/1', revision: 1, cues: [{ index: 2, asset: 'Theme_1' }] }] } } };
  const features = contextFeatures(source);
  const relations = buildRelations([{ trackId: 'a', features }, { trackId: 'b', features }]);
  assert.deepEqual(relations[0].reasons.map(r => r.kind), ['episode', 'character']);
  assert.equal(relations[0].reasons[1].strength, 'association');
  assert.equal(relations[0].reasons[0].evidence.a[0].revision, 1);
});
test('portable output joins every library ID and every reason resolves to evidence on both tracks', async () => {
  const read = async p => JSON.parse(await fs.readFile(p, 'utf8'));
  const [library, graph, evidence] = await Promise.all(['public/library.json', 'public/game-context.json', 'research/game-context/evidence.json'].map(read));
  assert.deepEqual(graph.tracks.map(t => t.trackId).sort(), library.tracks.map(t => t.id).sort());
  const index = new Map(evidence.tracks.map(t => [t.trackId, new Map(t.features.map(f => [f.key, f]))]));
  for (const r of graph.relations) for (const reason of r.reasons) for (const id of [r.from, r.to]) {
    if (reason.origin === 'curated') {
      assert.ok(reason.evidence.length);
      assert.ok(reason.evidence.every(e => e.url && !e.sourceClass.includes('lead')));
      continue;
    }
    const feature = index.get(id).get(reason.key);
    assert.ok(feature?.evidence.length);
    assert.ok(feature.evidence.every(e => e.source));
  }
});

test('Replica connects directly to Aoharu with qualified evidence, without inherited family links', async () => {
  const graph = JSON.parse(await fs.readFile('public/game-context.json', 'utf8'));
  const replica = graph.relations.filter(r => [r.from, r.to].includes('ba-bgm-324-original'));
  const pair = replica.find(r => [r.from, r.to].includes('ba-bgm-034-original'));
  const reason = pair?.reasons.find(r => r.kind === 'stylistic-narrative-parallel');
  assert.equal(reason?.status, 'community-interpretation');
  assert.match(reason.description, /distinguishes imitation from phrase quotation/);
  assert.ok(reason.evidence.some(e => e.url === 'https://note.com/s_h_in/n/nc02f5f83724e'));
  assert.ok(!replica.some(r => ['ba-bgm-059-original', 'ba-bgm-152-original'].some(id => [r.from, r.to].includes(id))));
});

test('uninspected leads cannot support curated relationships', () => {
  assert.throws(() => addCuratedRelations([], { sources: [{ id: 'x', sourceClass: 'user-supplied-lead' }], relations: [{ id: 'bad', from: 'a', to: 'b', sourceIds: ['x'] }] }, new Set(['a', 'b'])), /uninspected/);
});

test('Eden listening-log relationships resolve to source cells and preserve ambiguous recordings', async () => {
  const eden = JSON.parse(await fs.readFile('research/game-context/eden-treaty-cues.json', 'utf8'));
  const graph = JSON.parse(await fs.readFile('public/game-context.json', 'utf8'));
  assert.equal(eden.cues.length, 338);
  assert.ok(eden.cues.filter(c => c.rawTitle === 'Hue').every(c => c.trackId === null));
  assert.ok(eden.cues.filter(c => c.rawTitle.includes('ミカ歌唱')).every(c => c.trackId === null));
  assert.ok(eden.cues.every(c => !/ショウ|キョクメイ/.test(c.chapter)));
  const ranges = new Map(eden.cues.map(c => [c.sourceRange, c.trackId]));
  const reasons = graph.relations.flatMap(r => r.reasons).filter(r => r.kind === 'reported-story-cooccurrence');
  assert.ok(reasons.length > 0);
  for (const reason of reasons) {
    assert.equal(reason.status, 'community-listening-report');
    for (const [id, references] of Object.entries(reason.sourceRanges)) for (const reference of references) assert.equal(ranges.get(reference), id);
  }
});
