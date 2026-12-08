import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
test('research ledger separates actual search evidence, source inspection, and unresolved work', async()=>{
 const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
 const [library,ledger]=await Promise.all(['public/library.json','research/game-context/research-ledger.json'].map(read));
 assert.deepEqual(ledger.tracks.map(t=>t.trackId).sort(),library.tracks.map(t=>t.id).sort());
 for(const track of ledger.tracks){
  if(track.status==='unsearched'){assert.equal(track.queries.length,0);assert.equal(track.searchEvidence,null);continue;}
  const evidence=await read(track.searchEvidence);
  assert.equal(evidence.trackId,track.trackId);assert.ok(evidence.queries.length>=2);assert.ok(evidence.searchedAt);assert.equal(typeof evidence.response,'string');
  if(track.status==='source-inspected')assert.ok(track.inspectedSources.length);
  for(const claim of track.supportedClaims)assert.ok(track.inspectedSources.some(s=>s.url===claim.source&&s.status==='body-inspected'));
 }
 assert.equal(Object.values(ledger.counts).reduce((a,b)=>a+b,0),library.tracks.length);
});
