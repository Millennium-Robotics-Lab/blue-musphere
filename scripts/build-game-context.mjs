import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Refresh with --catalog <path>; otherwise rebuild from the portable evidence snapshot.
export function contextFeatures(source) {
  const c = source.suitability?.reported_game_context || {};
  const features = [];
  const add = (kind, value, evidence, strength = 'reported') => {
    if (!value || !evidence?.source) return;
    const key = `${kind}:${value}`;
    let feature = features.find(f => f.key === key);
    if (!feature) features.push(feature = { key, kind, value, strength, evidence: [] });
    if (!feature.evidence.some(e => JSON.stringify(e) === JSON.stringify(evidence))) feature.evidence.push(evidence);
  };
  for (const report of c.relationship_story_reports || []) {
    const evidence = { source: report.source, revision: report.revision, cues: report.cues, verification: report.verification };
    add('episode', report.page, evidence);
    const character = report.page?.match(/^(.+)\/Relationship Story\/[^/]+$/)?.[1];
    add('character', character, evidence, 'association');
  }
  for (const report of c.lobby_evidence || []) {
    const evidence = { source: report.source, revision: report.revision, verification: report.verification, basis: report.evidence, gameDataChecks: report.game_data_checks };
    add('memorial-lobby', report.character, evidence);
    add('character', report.character, evidence, 'association');
  }
  // Background lists establish neither simultaneous playback nor a narrative link.
  for (const kind of ['battles', 'uis']) for (const value of c[kind] || []) {
    add(kind === 'battles' ? 'battle' : 'interface', value, { source: c.source, snapshot: c.snapshot, verification: c.evidence_type }, 'association');
  }
  if (source.wiki_parent_id !== undefined || source.recording_kind !== 'arrangement') {
    const parent = source.wiki_parent_id ?? source.id;
    if (typeof parent === 'number') add('composition-family', String(parent), { source: source.source_page, basis: 'Catalog wiki_parent_id or numbered original; imported wiki grouping, not melodic verification' });
  }
  return features;
}

export function buildRelations(tracks) {
  const frequency = new Map();
  for (const track of tracks) for (const f of track.features) frequency.set(f.key, (frequency.get(f.key) || 0) + 1);
  const relations = [];
  const weights = { episode: 3, 'memorial-lobby': 3, character: 1, battle: 2, interface: 0.5, 'composition-family': 4 };
  for (let i = 0; i < tracks.length; i++) for (let j = i + 1; j < tracks.length; j++) {
    const a = tracks[i], b = tracks[j], right = new Map(b.features.map(f => [f.key, f]));
    const reasons = a.features.filter(f => right.has(f.key)).map(f => ({
      key: f.key, kind: f.kind, value: f.value, strength: f.strength,
      weight: weights[f.kind] * Math.log(1 + tracks.length / frequency.get(f.key)),
      evidence: { [a.trackId]: f.evidence, [b.trackId]: right.get(f.key).evidence },
    }));
    if (!reasons.length) continue;
    // Avoid counting the same character again for each episode. Score each relation type once.
    const scores = {};
    for (const r of reasons) scores[r.kind] = Math.max(scores[r.kind] || 0, r.weight);
    relations.push({ from: a.trackId, to: b.trackId, score: Object.values(scores).reduce((s, v) => s + v, 0), reasons });
  }
  return relations.sort((a, b) => b.score - a.score || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

export function addCuratedRelations(relations, curated, trackIds) {
  const sources = new Map(curated.sources.map(s => [s.id, s]));
  const result = structuredClone(relations);
  for (const relation of curated.relations) {
    if (!trackIds.has(relation.from) || !trackIds.has(relation.to) || relation.from === relation.to) throw new Error(`Invalid curated endpoints: ${relation.id}`);
    const evidence = relation.sourceIds.map(id => {
      const source = sources.get(id);
      if (!source || source.sourceClass.includes('lead')) throw new Error(`Missing or uninspected evidence: ${id}`);
      return source;
    });
    const reason = { ...relation, key: `curated:${relation.id}`, origin: 'curated', evidence };
    delete reason.from;
    delete reason.to;
    let pair = result.find(r => (r.from === relation.from && r.to === relation.to) || (r.from === relation.to && r.to === relation.from));
    if (!pair) result.push(pair = { from: relation.from, to: relation.to, score: 0, reasons: [] });
    // Curated interpretations are discoverable without pretending to be measured similarity.
    pair.reasons.push(reason);
  }
  return result;
}

async function main() {
  const library = JSON.parse(await fs.readFile('public/library.json', 'utf8'));
  const snapshotPath = 'research/game-context/evidence.json';
  const catalogArg = process.argv.indexOf('--catalog');
  let snapshot;
  if (catalogArg >= 0) {
    const catalogPath = process.argv[catalogArg + 1];
    const raw = await fs.readFile(catalogPath);
    const catalog = JSON.parse(raw);
    const root = path.dirname(catalogPath);
    const tracks = [];
    for (const track of library.tracks) {
      // Match local note identity with exact original path; hashes can legitimately alias recordings.
      if (!process.env.OST_ROOT) throw new Error('Set OST_ROOT to the local OST notes directory when using --catalog.');
      const note = await fs.readFile(path.join(process.env.OST_ROOT, track.note), 'utf8');
      const { parse } = await import('yaml');
      const matter = parse(note.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
      const source = catalog.tracks.find(t => path.resolve(root, t.original) === matter['original-path']);
      if (!source) throw new Error(`No exact catalog path for ${track.id}`);
      tracks.push({ trackId: track.id, catalogId: source.id, features: contextFeatures(source),
        reportedSummary: source.suitability?.reported_game_context?.summary || [],
        unresolvedLobbyReports: source.suitability?.reported_game_context?.unresolved_previous_lobby_reports || [],
        coverage: { events: 'not-structured', mainStoryChapters: 'not-structured', leitmotifs: 'not-researched' } });
    }
    snapshot = { version: 1, catalogSha256: createHash('sha256').update(raw).digest('hex'), catalogUpdatedAt: catalog.updated_at, tracks };
    await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
  } else snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
  const ids = new Set(library.tracks.map(t => t.id));
  if (snapshot.tracks.length !== ids.size || snapshot.tracks.some(t => !ids.has(t.trackId))) throw new Error('Context snapshot and library IDs differ');
  const curated = JSON.parse(await fs.readFile('research/game-context/curated-relations.json', 'utf8'));
  const eden = JSON.parse(await fs.readFile('research/game-context/eden-treaty-cues.json', 'utf8'));
  curated.sources.push({ id: 'eden-community-workbook', url: eden.source, download: eden.download, localSource: eden.localSource, sha256: eden.sha256, sourceClass: eden.sourceClass, inspection: eden.verification });
  const episodes = new Map();
  for (const cue of eden.cues) {
    if (!cue.trackId) continue;
    const key = `${cue.chapter}/${cue.episode}`;
    if (!episodes.has(key)) episodes.set(key, new Map());
    const members = episodes.get(key);
    if (!members.has(cue.trackId)) members.set(cue.trackId, []);
    members.get(cue.trackId).push(cue.sourceRange);
  }
  for (const [episode, members] of episodes) {
    const entries = [...members];
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
      const [from, fromRanges] = entries[i], [to, toRanges] = entries[j];
      curated.relations.push({ id: `eden-${episode}-${from}-${to}`, from, to, kind: 'reported-story-cooccurrence', status: 'community-listening-report', description: `Reported in Eden Treaty ${episode}.`, claimLimit: 'Title-matched compositions in a community ear-identification log; exact recording, timing, and branches unverified. Shared episode does not establish a shared motif.', sourceRanges: { [from]: fromRanges, [to]: toRanges }, sourceIds: ['eden-community-workbook'], spoilers: true });
    }
  }
  const relations = addCuratedRelations(buildRelations(snapshot.tracks), curated, ids);
  // Evidence stays in the portable snapshot; public reasons refer to feature keys there.
  const output = { version: 1, evidencePath: 'research/game-context/evidence.json',
    curatedEvidencePath: 'research/game-context/curated-relations.json',
    trackContexts: curated.trackContexts.map(context => ({ ...context, evidence: context.sourceIds.map(id => {
      const source = curated.sources.find(s => s.id === id);
      if (!source || source.sourceClass.includes('lead')) throw new Error(`Invalid context source: ${id}`);
      return source;
    }) })),
    method: 'Shared sourced entities plus explicit researched pairs. Scores rank extracted shared entities only; curated reasons carry separate status and no numerical similarity claim.',
    limitations: ['Imported community evidence, not independently verified gameplay.', 'Same episode does not imply simultaneous playback or identical narrative role.', 'Character associations do not establish a character theme.', 'No genre, mood, school, event, or leitmotif inferred from names or editorial suggestions.'],
    tracks: snapshot.tracks.map(t => ({ trackId: t.trackId, features: t.features.map(({ evidence, ...f }) => f), coverage: t.coverage })),
    relations: relations.map(r => ({ ...r, reasons: r.reasons.map(({ evidence, ...reason }) => reason.origin === 'curated' ? { ...reason, evidence } : reason) })) };
  await fs.writeFile('public/game-context.json', JSON.stringify(output, null, 2) + '\n');
  console.log(JSON.stringify({ tracks: output.tracks.length, withFeatures: output.tracks.filter(t => t.features.length).length, relations: relations.length, byKind: Object.fromEntries([...new Set(relations.flatMap(r => r.reasons.map(f => f.kind)))].map(k => [k, relations.filter(r => r.reasons.some(f => f.kind === k)).length])) }, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
