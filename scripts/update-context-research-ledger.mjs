import fs from 'node:fs/promises';
const library=JSON.parse(await fs.readFile('public/library.json','utf8'));
let previous;try{previous=JSON.parse(await fs.readFile('research/game-context/research-ledger.json','utf8'));}catch{previous={tracks:[]};}
const old=new Map(previous.tracks.map(t=>[t.trackId,t]));
let inspections={};try{inspections=JSON.parse(await fs.readFile('research/game-context/inspections.json','utf8'));}catch{}
let eden;try{eden=JSON.parse(await fs.readFile('research/game-context/eden-treaty-cues.json','utf8'));}catch{}
const tracks=[];
for(const track of library.tracks){
 let search;try{search=JSON.parse(await fs.readFile(`research/game-context/searches/${track.id}.json`,'utf8'));}catch{}
 const prev=inspections[track.id]||old.get(track.id)||{};
 const sources=search?[...String(search.response).matchAll(/^(.+) \((https?:\/\/[^\s]+)\)$/gm)].map(m=>({title:m[1],url:m[2],inspection:'search-result-only'})):[];
 const error=search&&/connection failed|error sending request|upstream error/i.test(search.response)&&!sources.length;
 const extractedRows=eden?.cues.filter(c=>c.trackId===track.id)||[];
 tracks.push({trackId:track.id,title:track.title,edition:track.recordingLabel,status:!search?'unsearched':error?'search-failed':prev.inspectedSources?.length?'source-inspected':'searched-awaiting-inspection',queries:[...(search?.queries||[]),...(search?.retryQueries||[])],searchedAt:search?.searchedAt||null,searchEvidence:search?`research/game-context/searches/${track.id}.json`:null,sourceCandidates:sources,inspectedSources:prev.inspectedSources||[],extractedSources:extractedRows.length?[{source:eden.source,localSource:eden.localSource,status:'workbook-rows-extracted; independent gameplay review pending',ranges:extractedRows.map(r=>r.sourceRange)}]:[],supportedClaims:prev.supportedClaims||[],uncertainty:prev.uncertainty||['Search matches do not establish recording identity or in-game use. Source bodies require inspection.']});
}
const counts=Object.fromEntries([...new Set(tracks.map(t=>t.status))].map(s=>[s,tracks.filter(t=>t.status===s).length]));
const output={version:1,updatedAt:new Date().toISOString(),scope:'Per-recording web research. Searches and inspections are separate. Catalog coverage is not research completion.',counts,tracks};
await fs.writeFile('research/game-context/research-ledger.json',JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(counts));
