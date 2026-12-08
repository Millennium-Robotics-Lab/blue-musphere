import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { recordingCredits } from '../scripts/credits.mjs';

test('combined Hina artist credit separates composer from vocals',()=>{
  const raw='Mitsukiyo, Hina (CV: Hirohashi Ryō)';
  const credits=recordingCredits({composer:raw});
  assert.equal(credits.composer,'Mitsukiyo');
  assert.equal(credits.vocalist,'Hina (CV: Hirohashi Ryō)');
  assert.equal(credits.sourceCredit,raw);
});
test('a vocal-only artist credit does not imply composer authorship',()=>{
  const credits=recordingCredits({composer:'Hatsune Miku'});
  assert.equal(credits.composer,'Unknown');
  assert.equal(credits.vocalist,'Hatsune Miku');
  assert.equal(recordingCredits({composer:null}).composer,'Unknown');
  assert.equal(recordingCredits({composer:'Nor'}).composer,'Nor');
});
test('generated library keeps vocal credits out of the composer filter',async()=>{
  const {tracks}=JSON.parse(await fs.readFile(new URL('../public/library.json',import.meta.url)));
  assert.ok(tracks.every(t=>!(/CV:|Hatsune Miku|Hina/.test(t.composer))));
  const hina=tracks.find(t=>t.number==='179');
  assert.equal(hina.composer,'Mitsukiyo');
  assert.equal(hina.vocalist,'Hina (CV: Hirohashi Ryō)');
});
