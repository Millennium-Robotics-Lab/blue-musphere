import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const project=new URL('../',import.meta.url).pathname;

test('changed and missing files retain their records but cannot reuse cached measurements',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'musphere-audit-'));
 try{
  const actual=JSON.parse(await fs.readFile(path.join(project,'public/library.json')));
  const manifest=JSON.parse(await fs.readFile(path.join(project,'.local/audio-files.json')));
  const cache=JSON.parse(await fs.readFile(path.join(project,'.local/audio-measurements.json')));
  const selected=[...new Map(actual.tracks.filter(t=>t.measurement).map(t=>[t.audioHash,t])).values()].slice(0,25);
  const notes=path.join(root,'notes'),base=path.join(root,'audio-library');
  await Promise.all([fs.mkdir(notes,{recursive:true}),fs.mkdir(base,{recursive:true}),fs.mkdir(path.join(root,'.local'),{recursive:true})]);
  const catalog={tracks:[]},records={};
  for(let i=0;i<selected.length;i++){
   const t=selected[i],filename=path.join(base,`${i}.ogg`);await fs.copyFile(manifest[t.id],filename);
   const frontmatter={type:'bgm','asset-id':t.id,'original-path':filename,'sha256-original':t.audioHash,'source-title':t.title,'source-recording':t.number};
   await fs.writeFile(path.join(notes,`${i}.md`),'---\n'+Object.entries(frontmatter).map(([k,v])=>`${k}: ${JSON.stringify(v)}`).join('\n')+'\n---\n');
   catalog.tracks.push({id:t.number,title:t.title,composer:t.composer,original:`${i}.ogg`,sha256:t.audioHash,duration_seconds:t.duration});
   records[t.id]=cache.records[t.id];
  }
  await fs.appendFile(path.join(base,'0.ogg'),'changed bytes');
  await fs.unlink(path.join(base,'1.ogg'));
  await fs.writeFile(path.join(base,'catalog.json'),JSON.stringify(catalog));
  await fs.writeFile(path.join(root,'.local/audio-measurements.json'),JSON.stringify({...cache,records,byHash:{}}));
  await exec(process.execPath,[path.join(project,'scripts/import-library.mjs')],{cwd:root,env:{...process.env,OST_ROOT:notes,BA_LIBRARY_ROOT:base}});
  const imported=JSON.parse(await fs.readFile(path.join(root,'public/library.json')));
  assert.equal(imported.tracks.length,25);assert.equal(imported.audit.measured,23);assert.equal(imported.audit.unmeasured,2);assert.equal(imported.audit.staleMeasurements,1);assert.equal(imported.audit.fileMissing,1);assert.equal(imported.audit.hashMismatches,1);
  for(const id of [selected[0].id,selected[1].id]){const t=imported.tracks.find(t=>t.id===id);assert.equal(t.measurement,null);assert.equal(t.layouts,null);assert.deepEqual(t.neighbors,[]);}
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
