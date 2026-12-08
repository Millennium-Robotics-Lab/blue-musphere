import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

const library = JSON.parse(await fs.readFile('public/library.json', 'utf8'));
const evidence = JSON.parse(await fs.readFile('research/bilibili-evidence.json', 'utf8'));

const BVID_RE = /^BV[0-9A-Za-z]{10}$/;
const normalize = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

const stripTags = (s) =>
  String(s || '')
    .replace(/^(?:【[^】]+】\s*)+/g, '')
    .replace(/^\d+\s*[-.]\s*/, '')
    .replace(/[（(][^）)]*[）)]\s*$/, '')
    .trim();

const CAT_PRIORITY = new Map([
  ['official-ba-cn', 0],
  ['jiashijiu-game-ost', 1],
  ['yuhui-mo2-ost', 2],
  ['jiashijiu-millennium-quest', 3],
  ['jiashijiu-orig-ost', 4],
  ['jiashijiu-extra-ost', 5],
  ['jiashijiu-insert-song', 6],
  ['qiangfang-orig', 7],
  ['community-single', 8],
  ['leiyueye-ost-1', 10],
  ['leiyueye-ost-2', 11],
  ['leiyueye-ost-3', 12],
  ['leiyueye-bd-1', 13],
  ['leiyueye-bd-2', 14],
  ['leiyueye-bd-3', 15],
  ['leiyueye-bd-4', 16],
  ['leiyueye-bd-5', 17],
  ['leiyueye-bd-6', 18],
  ['leiyueye-bd-7', 19],
  ['leiyueye-bd-8', 20],
  ['leiyueye-bd-extra', 21],
  ['community-concert', 30],
]);

const SPECIAL_NUM = new Map([
  ['ba-bgm-10023-original', '135'],
  ['ba-bgm-10032-original', '369'],
  ['ba-bgm-hue-original', '50'],
]);

const ALIASES = new Map([
  ['夢路の花', 'Yumeji no Hana'],
  ['彩りキャンバス', 'Irodori Canvas'],
  ['Our New Story (4.5th PV Title)', 'Our New Story'],
]);

const officialMids = new Set(evidence.officialMids || []);
const entryMap = new Map();
for (const catalog of evidence.catalogs) {
  for (const item of catalog.entries) {
    assert(item && BVID_RE.test(item.bvid), `Invalid bvid in ${catalog.key}: ${item?.bvid}`);
    const page = Number.isInteger(item.page) && item.page >= 1 ? item.page : 1;
    const key = page > 1 ? `${item.bvid}-p${page}` : item.bvid;
    const existing = entryMap.get(key);
    const ostMatch = String(item.title || '').match(/(?:OST|Theme)[_\s]*(\d+)/i);
    const entry = {
      ...existing,
      ...item,
      key,
      page,
      cid: item.cid ?? existing?.cid ?? null,
      uploader: item.uploader || existing?.uploader || catalog.uploader || null,
      mid: item.mid ?? existing?.mid ?? catalog.mid ?? null,
      catalog: existing?.catalog || catalog.key,
      evidence: [...new Set([...(existing?.evidence || []), catalog.key])],
      officialRelease: Boolean(existing?.officialRelease || catalog.officialRelease),
      ostNum: item.ostNum ? String(Number(item.ostNum)) : ostMatch ? String(Number(ostMatch[1])) : existing?.ostNum || null,
      norm: normalize(item.title),
      normClean: normalize(stripTags(item.title)),
    };
    entryMap.set(key, entry);
  }
}

const entries = [...entryMap.values()];
const byKey = (key) => {
  const found = entryMap.get(key);
  assert(found, `Missing Bilibili evidence for ${key}`);
  return found;
};

function makeSource(item, matchBasis, warnings = [], relatedOnly = false) {
  assert(item && BVID_RE.test(item.bvid));
  assert(Number.isInteger(item.cid) && item.cid > 0, `Missing valid cid for ${item.key}`);
  const url = item.page > 1
    ? `https://www.bilibili.com/video/${item.bvid}/?p=${item.page}`
    : `https://www.bilibili.com/video/${item.bvid}/`;
  const source = {
    provider: 'bilibili',
    videoId: item.key,
    bvid: item.bvid,
    cid: item.cid,
    page: item.page,
    url,
    title: item.title,
    channel: item.uploader || 'Unknown uploader',
    channelId: item.mid || null,
    sourceType: item.officialRelease || (item.mid && officialMids.has(item.mid)) ? 'official' : item.mid ? 'community' : 'unclassified',
    videoDurationSeconds: item.duration ?? null,
    matchBasis,
    warnings: [...warnings],
    evidence: item.evidence,
    embeddingStatus: 'not-tested',
    regionalAvailability: 'not-tested',
    audioIdentity: 'not-listened',
    rightsPermission: 'not-established-by-this-inventory',
  };
  if (relatedOnly) source.relatedOnly = true;
  return source;
}

const orchestraConcert = [
  makeSource(byKey('BV1zG41167L6'), 'related-full-concert-recording', ['Full Sound Archive The Orchestra 2023 concert recording; per-track timestamps are not verified.'], true),
  makeSource(byKey('BV1W64y1H7ZU'), 'related-full-concert-recording', ['Full Sound Archive The Orchestra 2023 concert recording; per-track timestamps are not verified.'], true),
];

const liveConcert = [
  makeSource(byKey('BV12T411V7QR-p2'), 'related-full-concert-recording', ['Full 2022 Sound Archive concert recording; per-track timestamps are not verified.'], true),
  makeSource(byKey('BV12T411V7QR-p3'), 'related-full-concert-recording', ['Full 2023 1.5th Anniversary Sound Archive concert recording; per-track timestamps are not verified.'], true),
  makeSource(byKey('BV1ho4y1F79D'), 'related-full-concert-recording', ['Full 1.5th Anniversary concert recording; per-track timestamps are not verified.'], true),
];

const tracks = library.tracks.map((track) => {
  const tid = track.id;
  const label = track.recordingLabel || null;
  const dur = track.duration;
  const num = SPECIAL_NUM.get(tid) || (/^\d+$/.test(track.number) ? String(Number(track.number)) : null);
  const title = track.title;
  const alias = ALIASES.get(title) || title;
  const tNorm = normalize(title);
  const aNorm = normalize(alias);
  const isInst = /instrumental|off[- ]?vocal/i.test(title);
  const candidates = [];
  const notes = [];

  if (tid === 'ba-bgm-0-1-original') {
    candidates.push(makeSource(byKey('BV1Pa411n7t8'), 'community-pv-edit-match', ['Animation PV edit matching local recording length.']));
    candidates.push(makeSource(byKey('BV1Fh411s7ps'), 'community-full-version-related', ['Full song version (279 s); local recording is the 102 s PV edit.'], true));
  } else if (tid === 'ba-bgm-yumeji-original') {
    candidates.push(makeSource(byKey('BV1se411Y7yE'), 'community-title-version-match'));
    candidates.push(makeSource(byKey('BV1sAJ2eWEcx'), 'community-title-version-match'));
  } else if (tid === 'ba-bgm-10022-original') {
    candidates.push(makeSource(byKey('BV14N4y1H7UN'), 'community-title-version-match'));
    candidates.push(makeSource(byKey('BV1se411Y7yE'), 'community-title-version-match'));
  } else if (tid === 'ba-bgm-10027-original') {
    const related297 = entries.filter((e) => e.ostNum === '297' && Math.abs((e.duration ?? dur) - 124) <= 10)
      .sort((a, b) => (CAT_PRIORITY.get(a.catalog) ?? 99) - (CAT_PRIORITY.get(b.catalog) ?? 99));
    for (const item of related297.slice(0, 2)) {
      candidates.push(makeSource(item, 'waveform-supported-related-standard-recording', ['Related Theme 297 recording. Local Theme 10027 edit differs in opening.'], true));
    }
    notes.push('Existing recording provenance maps project number 10027 to Theme_297_Inst2. Related Theme 297 uploads are listed without substituting an exact match.');
  } else if (tid === 'ba-bgm-variant-9f333ecfa90f37ad-original') {
    const related42 = entries.filter((e) => e.ostNum === '42' && !/arrange|remix/i.test(e.title))
      .sort((a, b) => (CAT_PRIORITY.get(a.catalog) ?? 99) - (CAT_PRIORITY.get(b.catalog) ?? 99));
    for (const item of related42.slice(0, 2)) {
      candidates.push(makeSource(item, 'waveform-supported-related-standard-recording', ['Related standard Glitch Street recording; local edit is shortened.'], true));
    }
    notes.push('No matching title-screen edit found on Bilibili. Standard Glitch Street recordings are listed as related versions only.');
  } else if (tid === 'ba-bgm-variant-b0cbfb14acbc0ec3-original') {
    const related2 = entries.filter((e) => e.ostNum === '2' && !/arrange|remix/i.test(e.title))
      .sort((a, b) => (CAT_PRIORITY.get(a.catalog) ?? 99) - (CAT_PRIORITY.get(b.catalog) ?? 99));
    for (const item of related2.slice(0, 2)) {
      candidates.push(makeSource(item, 'waveform-supported-related-standard-recording', ['Related standard Luminous Memory recording; local edit is shortened.'], true));
    }
    notes.push('No matching title-screen edit found on Bilibili. Standard Luminous Memory recordings are listed as related versions only.');
  } else if (label === 'Arrangement') {
    const mq = entries.filter((e) => e.catalog === 'jiashijiu-millennium-quest' && e.norm.includes(tNorm));
    for (const item of mq) {
      candidates.push(makeSource(item, 'community-arrangement-title-match'));
    }
  } else if (label === 'Sound Archive Orchestra') {
    candidates.push(...orchestraConcert.map((c) => ({ ...c })));
    notes.push('No verified per-track Bilibili upload found for this Sound Archive Orchestra 2023 recording. Full concert recordings are listed as related sources; switch to YouTube for individual concert tracks.');
  } else if (label === 'Sound Archive Live' || label === 'Sound Archive Concert') {
    candidates.push(...liveConcert.map((c) => ({ ...c })));
    notes.push(`No verified per-track Bilibili upload found for this ${label} recording. Full concert recordings are listed as related sources; switch to YouTube for individual concert tracks.`);
  } else {
    const scored = [];
    for (const item of entries) {
      if (['jiashijiu-millennium-quest', 'community-concert'].includes(item.catalog)) continue;
      const itemInst = /instrumental|off[- ]?vocal|伴奏/i.test(item.title);
      if (itemInst !== isInst) continue;
      if (/_light\b|short\s*ver|remix|arrange|piano|8-?bit|bass\s*boost|韩版|英版|kr\s*ver/i.test(item.title)) {
        if (!/arrange|mix|ver\.|piano|inst/i.test(title)) continue;
      }
      if (item.duration != null && Math.abs(item.duration - dur) > 25) continue;

      let basis = null;
      if (num && item.ostNum === num) {
        basis = item.officialRelease ? 'official-bilibili-release' : 'community-ost-number-match';
      } else if (tNorm.length >= 3 && (item.normClean === tNorm || item.normClean === aNorm)) {
        basis = item.officialRelease ? 'official-bilibili-title-match' : 'community-title-match';
      } else if (aNorm.length >= 6 && (item.norm.includes(aNorm) || (tNorm.length >= 6 && item.norm.includes(tNorm)))) {
        if (tNorm === 'aoharu' && item.norm.includes('reaoharu')) continue;
        if (tNorm === 'unwelcomeschool' && item.norm.includes('remix')) continue;
        basis = item.officialRelease ? 'official-bilibili-title-match' : 'community-title-match';
      }
      if (!basis) continue;
      const catRank = CAT_PRIORITY.get(item.catalog) ?? 99;
      const basisRank = basis.includes('official') ? 0 : basis.includes('number') ? 1 : 2;
      const durDiff = Math.abs((item.duration ?? dur) - dur);
      scored.push({ catRank, basisRank, durDiff, basis, item });
    }
    scored.sort((a, b) => a.catRank - b.catRank || a.basisRank - b.basisRank || a.durDiff - b.durDiff);
    const seenUploaders = new Set();
    const seenKeys = new Set();
    for (const { basis, durDiff, item } of scored) {
      if (seenKeys.has(item.key)) continue;
      if (seenUploaders.has(item.uploader) && candidates.length >= 1) continue;
      seenKeys.add(item.key);
      seenUploaders.add(item.uploader);
      const warnings = [];
      if (durDiff > 20) warnings.push('Video and local recording durations differ by more than 20 seconds. Check the version.');
      if (item.multipart) warnings.push(`Part ${item.page} of a multi-part Bilibili collection.`);
      candidates.push(makeSource(item, basis, warnings));
      if (candidates.length >= 3) break;
    }
  }

  const unique = [...new Map(candidates.map((c) => [c.videoId, c])).values()];
  const selected = unique.find((c) => !c.relatedOnly && !c.embeddingStatus.startsWith('blocked')) || null;
  return {
    trackId: track.id,
    number: track.number,
    title: track.title,
    recordingLabel: label,
    localDurationSeconds: track.duration,
    status: selected ? 'metadata-match' : unique.length ? 'related-source-only' : 'unresolved',
    selectedSource: selected,
    candidates: unique,
    notes,
  };
});

assert.equal(tracks.length, library.tracks.length);
assert.equal(new Set(tracks.map((t) => t.trackId)).size, tracks.length);

const summary = {
  total: tracks.length,
  metadataMatches: tracks.filter((t) => t.status === 'metadata-match').length,
  officialSelected: tracks.filter((t) => t.selectedSource?.sourceType === 'official').length,
  communitySelected: tracks.filter((t) => t.selectedSource?.sourceType === 'community').length,
  unclassifiedSelected: tracks.filter((t) => t.selectedSource?.sourceType === 'unclassified').length,
  relatedSourceOnly: tracks.filter((t) => t.status === 'related-source-only').length,
  unresolved: tracks.filter((t) => t.status === 'unresolved').length,
};

const output = {
  version: 1,
  provider: 'bilibili',
  retrievedAt: evidence.retrievedAt,
  summary,
  scope: 'All recordings in public/library.json mapped to Bilibili uploads. Metadata matches are research candidates, not verified audio identity or playback.',
  limitations: [
    'No full listening comparison across every upload was performed.',
    'Community source classification does not establish upload permission.',
    'Bilibili embedded iframe player does not expose a cross-origin JS transport API; play, pause, seek, and volume are controlled inside the Bilibili iframe.',
    'Full-concert Bilibili uploads are marked related-only without verified per-track timestamps.',
  ],
  tracks,
};

await fs.writeFile('public/bilibili-sources.json', JSON.stringify(output, null, 2) + '\n');

const lines = [
  `Bilibili source inventory: ${tracks.length} project recordings`,
  `Retrieved: ${evidence.retrievedAt}`,
  JSON.stringify(summary, null, 2),
  '',
  ...output.limitations.map((s) => `- ${s}`),
  '',
  ...tracks.flatMap((t) => [
    `${t.number} | ${t.title}${t.recordingLabel ? ` (${t.recordingLabel})` : ''} | ${t.status}`,
    `  Project ID: ${t.trackId}`,
    ...t.candidates.map(
      (c) =>
        `  ${c.sourceType}${c.relatedOnly ? ' (related only)' : ''}: ${c.url} (cid=${c.cid}, p=${c.page}) | ${c.title} | ${c.channel} | ${c.matchBasis}${c.warnings.length ? ' | ' + c.warnings.join(' ') : ''}`,
    ),
    ...t.notes.map((n) => `  Note: ${n}`),
    '',
  ]),
];

await fs.writeFile('research/bilibili-sources.txt', lines.join('\n') + '\n');
console.log(JSON.stringify(summary, null, 2));
