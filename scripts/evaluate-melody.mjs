import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const read = async path => JSON.parse(await fs.readFile(path, 'utf8'));
const { tracks } = await read('public/atlas.json');
const method = process.argv[2] ?? 'melody';
assert.ok(['melody', 'arrangement'].includes(method));
const name = method === 'melody' ? 'Melody' : 'Arrangement';
const layout = await read('public/melody-layout.json');
const rows = layout.tracks.map(t => ({ id: t.id, ...t[method] }));
assert.deepEqual(rows.map(t => t.id), tracks.map(t => t.id));
const counts = new Map();
for (const { title } of tracks) counts.set(title, (counts.get(title) ?? 0) + 1);
const queries = tracks.flatMap((t, i) => counts.get(t.title) > 1 ? [i] : []);
function hits(matches, k, indices = queries) {
  return indices.filter(i => matches[i].slice(0,k).some(([j]) => tracks[i].title === tracks[j].title)).length;
}
const ranking = [1,4,10,20].map(k => ({
  k, [method]: hits(rows.map(t => t.matches), k), music: hits(tracks.map(t => t.mn), k),
}));
const pilot = new Set((await read('scripts/melody-pilot.json')).trackIds);
const outside = queries.filter(i => !pilot.has(tracks[i].id) &&
  !tracks.some(t => t.title === tracks[i].title && pilot.has(t.id)));
const outsidePilot = {
  queries: outside.length,
  [method]: hits(rows.map(t => t.matches), 4, outside),
  music: hits(tracks.map(t => t.mn), 4, outside),
};
const groups = new Map();
const visited = new Set();
for (const [i, row] of rows.entries()) {
  if (!row.priority.length || visited.has(i)) continue;
  const group = new Set([i]);
  for (const j of group) {
    visited.add(j);
    for (const k of rows[j].priority) group.add(k);
  }
  const edges = [];
  for (const j of group) {
    for (const match of rows[j].matches) {
      if (j < match[0] && rows[j].priority.includes(match[0])) edges.push([j,...match]);
    }
  }
  groups.set(i, edges.sort((a,b) => b[2] - a[2]));
}
const pairs = [...groups.values()].flat();
// Imported catalog entries remain evaluation labels only. Keep the track fragment.
const catalogPairs = [];
for (const [i, t] of tracks.entries()) {
  for (let j = i + 1; j < tracks.length; j++) {
    if (t.sourceUrl?.includes('#track') && t.sourceUrl === tracks[j].sourceUrl) catalogPairs.push([i,j]);
  }
}
const catalogQueries = new Set(catalogPairs.flat());
const topFour = rows.map(row => new Set(row.matches.slice(0,4).map(([j]) => j)));
const catalogHits = [...catalogQueries].filter(i =>
  [...topFour[i]].some(j => tracks[i].sourceUrl === tracks[j].sourceUrl));
const reciprocal = catalogPairs.filter(([i,j]) => topFour[i].has(j) && topFour[j].has(i));
const summary = {
  catalog: { queries: catalogQueries.size, top4: catalogHits.length, pairs: catalogPairs.length, reciprocal4: reciprocal.length },
  recordings: rows.length, repeatedTitles: [...counts.values()].filter(n => n > 1).length,
  queries: queries.length, ranking, outsidePilot, reviewGroups: groups.size, reviewPairs: pairs.length,
  reviewRecordings: visited.size, differentTitles: pairs.filter(([i,j]) => tracks[i].title !== tracks[j].title).length,
  noStrongCandidate: tracks.length - visited.size,
};
console.log(summary);
const baseUrl = new URL(process.env.MELODY_REVIEW_URL || 'http://127.0.0.1:4321/listen-local/');
baseUrl.searchParams.set('view', 'melody');
const base = baseUrl.href;
function label(i) {
  const t = tracks[i];
  const title = [t.title,t.recordingLabel || '#' + t.number].join(' · ').replaceAll('|', '\\|');
  return '[' + title + '](' + base + '#' + encodeURIComponent(t.id) + ')';
}
function time(t) {
  return Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
}
const report = [
  `# ${name} listening review`, '',
  `The matcher flagged ${pairs.length} pairs covering ${visited.size} recordings in ${groups.size} groups. All pairs await listening review.`,
  `${summary.differentTitles} pairs have different titles. The other ${summary.noStrongCandidate} recordings have no strong candidate.`, '',
  'Open the first recording and expand the player. Use Here and Match to compare the listed passages.',
  'A group connects direct matches. Two tracks in the same group may share no passage with each other.',
  `The cutoff requires a score of 0.60, at least ${method === 'melody' ? 8 : 20} seconds on both sides and a reciprocal top-four ranking.`,
  `Of ${catalogQueries.size} recordings with another version listed under the same catalog entry, ${catalogHits.length} retrieved a version in the top four. Both directions matched for ${reciprocal.length} of ${catalogPairs.length} catalog pairs.`, '',
  '## Same-title retrieval', '',
  `For ${queries.length} recordings across ${summary.repeatedTitles} repeated titles, count queries with a same-title result. Titles are an imperfect reference.`, '',
  `| First results | ${name} | MusicCoCa |`, '|---:|---:|---:|',
  ...ranking.map(r => `| ${r.k} | ${r[method]} | ${r.music} |`), '',
  `Excluding every title used in the pilot leaves ${outside.length} queries. ${name} retrieval found another version in the top four for ${outsidePilot[method]}, and MusicCoCa did so for ${outsidePilot.music}.`, '',
];
for (const [index,edges] of [...groups.values()].sort((a,b) => b[0][2] - a[0][2]).entries()) {
  report.push(`## Group ${index+1} · ${tracks[edges[0][0]].title}`, '',
    '| Here | Time | Match | Time | Score |','|---|---|---|---|---:|');
  for (const [i,j,score,a,b,c,d] of edges) {
    report.push(`| ${label(i)} | ${time(a)}–${time(b)} | ${label(j)} | ${time(c)}–${time(d)} | ${score.toFixed(4)} |`);
  }
  report.push('');
}
await fs.mkdir(`research/${method}`, { recursive: true });
await fs.writeFile(`research/${method}/evaluation.json`, JSON.stringify(summary, null, 2) + '\n');
await fs.writeFile(`research/${method}/review.md`, report.join('\n'));
