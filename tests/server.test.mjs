import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import {server,rangeFor} from '../server.mjs';
let url;
before(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));url=`http://127.0.0.1:${server.address().port}`;});
after(()=>new Promise(resolve=>server.close(resolve)));
test('range parser handles bounded, open and suffix ranges',()=>{
 assert.deepEqual(rangeFor('bytes=10-19',100),{start:10,end:19});
 assert.deepEqual(rangeFor('bytes=90-',100),{start:90,end:99});
 assert.deepEqual(rangeFor('bytes=-10',100),{start:90,end:99});
 for(const h of ['bytes=100-','bytes=20-10','bytes=-0','bytes=0-1,3-4','bytes=-','garbage'])assert.equal(rangeFor(h,100),null);
});
 test('static catalog and source mapping are complete without audio access',async()=>{
 const response=await fetch(`${url}/library.json`),library=await response.json();
 assert.equal(response.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
 const sources=await (await fetch(`${url}/youtube-sources.json`)).json();
 const biliSources=await (await fetch(`${url}/bilibili-sources.json`)).json();
 const ids=new Set(library.tracks.map(t=>t.id));assert.equal(ids.size,414);assert.equal(sources.tracks.length,414);assert.equal(biliSources.tracks.length,414);
 for(const entry of sources.tracks){assert.ok(ids.has(entry.trackId));if(entry.selectedSource)assert.match(entry.selectedSource.videoId,/^[\w-]{11}$/);else assert.equal(entry.status,'related-source-only');}
 assert.equal(sources.tracks.filter(t=>t.selectedSource).length,411);
 for(const entry of biliSources.tracks){assert.ok(ids.has(entry.trackId));if(entry.selectedSource){assert.match(entry.selectedSource.bvid,/^BV[0-9A-Za-z]{10}$/);assert.ok(Number.isInteger(entry.selectedSource.cid)&&entry.selectedSource.cid>0);assert.ok(Number.isInteger(entry.selectedSource.page)&&entry.selectedSource.page>=1);}else assert.equal(entry.status,'related-source-only');}
 assert.equal(biliSources.tracks.filter(t=>t.status==='unresolved').length,0);
 assert.ok(biliSources.tracks.filter(t=>t.selectedSource).length>=350);
 for(const t of library.tracks)assert.ok(t.neighbors.every(id=>ids.has(id)&&library.tracks.find(n=>n.id===id).audioHash!==t.audioHash));
});
test('static serving supports HEAD and ranges but exposes no audio or private files',async()=>{
 const response=await fetch(`${url}/app.js`,{headers:{Range:'bytes=0-31'}});assert.equal(response.status,206);assert.equal((await response.arrayBuffer()).byteLength,32);
 assert.equal((await fetch(`${url}/app.js`,{method:'HEAD'})).status,200);
 for(const file of ['/audio/ba-bgm-1-original','/.local/audio-files.json','/%2e%2e%2fpackage.json'])assert.equal((await fetch(url+file)).status,404);
 assert.equal((await fetch(url,{method:'POST'})).status,405);
});
test('iOS touch icons and web app manifest are served with correct MIME types and dimensions',async()=>{
 for(const [file,size] of [['/apple-touch-icon.png',180],['/icon-512.png',512]]){
  const res=await fetch(url+file);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('content-type'),'image/png');
  const buf=Buffer.from(await res.arrayBuffer());
  assert.deepEqual(buf.subarray(0,8),Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  assert.equal(buf.readUInt32BE(16),size);
  assert.equal(buf.readUInt32BE(20),size);
 }
 const manifestRes=await fetch(`${url}/manifest.webmanifest`);
 assert.equal(manifestRes.status,200);
 assert.match(manifestRes.headers.get('content-type'),/^application\/manifest\+json/);
 const manifest=await manifestRes.json();
 assert.equal(manifest.display,'standalone');
 assert.equal(manifest.start_url,undefined);
 assert.ok(manifest.icons.some(icon=>icon.src.includes('apple-touch-icon.png')&&icon.sizes==='180x180'));
 assert.ok(manifest.icons.some(icon=>icon.src.includes('icon-512.png')&&icon.sizes==='512x512'));
});
test('unlisted listening route streams mapped audio without exposing filesystem paths',async()=>{
 const page=await fetch(`${url}/listen-local/`);
 assert.equal(page.status,200);
 assert.match(page.headers.get('x-robots-tag'),/noindex/);
 assert.match(await page.text(),/<base href="\/">/);
 const inventory=await fetch(`${url}/listen-local/sources.json`);
 if(inventory.status===404)return;
 const data=await inventory.json();
 assert.ok(data.tracks.length>0);
 assert.ok(!JSON.stringify(data).includes('/home/'));
 const audio=await fetch(url+data.tracks[0].selectedSource.url,{headers:{Range:'bytes=0-31'}});
 assert.equal(audio.status,206);
 assert.match(audio.headers.get('content-type'),/^audio\//);
 assert.equal((await audio.arrayBuffer()).byteLength,32);
 for(const id of ['missing','constructor','%2e%2e%2fpackage.json'])assert.equal((await fetch(`${url}/listen-local/audio/${id}`)).status,404);
});
test('portable startup needs only server.mjs and public, without the local pipeline',async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'musphere-static-'));
 try{
  await fs.copyFile(new URL('../server.mjs',import.meta.url),path.join(root,'server.mjs'));
  await fs.cp(new URL('../public/',import.meta.url),path.join(root,'public'),{recursive:true});
  const script=`import {server} from './server.mjs';await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const r=await fetch('http://127.0.0.1:'+server.address().port+'/library.json');if(!r.ok||(await r.json()).tracks.length!==414)throw Error('Missing static library');const m=await fetch('http://127.0.0.1:'+server.address().port+'/music-layout.json');if(!m.ok||(await m.json()).tracks.length!==414)throw Error('Missing static music layout');console.log('portable startup passed');}finally{server.close();}`;
  const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{cwd:root,timeout:10000});assert.match(stdout,/portable startup passed/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
