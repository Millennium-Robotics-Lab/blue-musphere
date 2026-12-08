import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {parse} from 'yaml';
import {recordingCredits} from './credits.mjs';
import {robustStandardize,compareLayouts,normalizeProjection,distance} from './analyze-layout.mjs';

const notesRoot=process.env.OST_ROOT;
const libraryRoot=process.env.BA_LIBRARY_ROOT;
if(!notesRoot||!libraryRoot)throw new Error('Set OST_ROOT and BA_LIBRARY_ROOT to run the local library importer.');
const catalog=JSON.parse(await fs.readFile(path.join(libraryRoot,'catalog.json'),'utf8'));
let measured;
try {measured=JSON.parse(await fs.readFile('.local/audio-measurements.json','utf8'));}
catch {throw new Error('Run npm run measure first. The atlas requires independently measured audio, not cached mood predictions.');}
const tracks=[],files={},skipped=[];
async function fileHash(filename){const hash=createHash('sha256');for await(const chunk of createReadStream(filename))hash.update(chunk);return hash.digest('hex');}
const noteFiles=(await fs.readdir(notesRoot)).filter(n=>n.endsWith('.md')).sort();
for(const name of noteFiles){
  const text=await fs.readFile(path.join(notesRoot,name),'utf8');
  const matter=text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if(!matter){skipped.push({name,reason:'No recording frontmatter'});continue;}
  const note=parse(matter[1]);
  if(note.type!=='bgm'||!note['original-path']){skipped.push({name,reason:'Not an audio recording entry'});continue;}
  const exact=catalog.tracks.find(t=>t.sha256===note['sha256-original']&&path.resolve(libraryRoot,t.original)===note['original-path']);
  const source=exact||catalog.tracks.find(t=>path.resolve(libraryRoot,t.original)===note['original-path'])||{};
  const id=String(note['asset-id']);
  if(files[id])throw new Error(`Duplicate asset ID: ${id}`);
  files[id]=note['original-path'];
  const check=measured.records[id];
  let exists=true,currentHash=null;try{currentHash=await fileHash(files[id]);}catch{exists=false;}
  const stale=Boolean(currentHash&&check?.actualHash&&currentHash!==check.actualHash);
  const measurement=check?.status==='measured'&&!stale&&exists?check.measurement:null;
  const rawTitle=note['source-title']||source.title||null;
  const sourceTitle=rawTitle||`Recording ${note['source-recording']||id}`;
  const title=sourceTitle.replace(/\s*\[[^\[\]]+\.(?:ogg|mp3|wav|webm)\]$/i,'');
  const edition=/^Sound_Archive_(Live|Orchestra|Concert)_/.exec(source.file_title||'');
  const recordingLabel=edition?`Sound Archive ${edition[1]}`:source.recording_kind==='arrangement'?'Arrangement':'';
  const index=source.wiki_parent_id??note['source-recording']??source.id??'';
  const titleStatus=!rawTitle?'missing':/^Theme\s+\d+$/i.test(title)?'placeholder':'imported-unverified';
  const credits=recordingCredits(source,note.creator);
  tracks.push({id,number:String(note['source-recording']??source.id??''),title,sourceTitle,recordingLabel,index,...credits,
    duration:measurement?.duration??source.duration_seconds??note.duration??null,
    titleStatus,composerStatus:credits.composer==='Unknown'?'unknown':'imported-unverified',
    sourceUrl:source.source_page||note['source-wiki-url']||'',
    context:source.suitability?.reported_game_context?.summary?.join(' ')||source.suitability?.reported_use||'',
    reviewStatus:note['review-status']||'unknown',note:name,
    audioHash:currentHash,measurement:measurement?{...measurement,features:measurement.features,excerpts:measurement.excerpts.map(e=>({startSeconds:e.startSeconds,durationSeconds:e.durationSeconds}))}:null,
    quality:{fileExists:exists,catalogNoteMatch:Boolean(exact),hashMatches:currentHash&&note['sha256-original']?currentHash===note['sha256-original']:null,sampleDecode:!exists?'file-missing':stale?'stale':check?.status||'not-checked',durationDifferenceSeconds:measurement?check?.durationDifferenceSeconds??null:null,error:check?.error||null},
  });
}
const valid=tracks.filter(t=>t.measurement);
if(valid.length<12)throw new Error('Too few measured recordings for a reliable layout comparison. Inspect the audio audit.');
// Fit scaling and projection to unique byte hashes so aliases cannot bias the atlas.
const unique=[...new Map(valid.map(t=>[t.audioHash,t])).values()];
const dimensions=[...Array.from({length:12},(_,i)=>`mfcc-${i+1}`),'log-transient-rate','log-spectral-flux'];
const featureVector=t=>[...t.measurement.features.mfccMedian,Math.log1p(t.measurement.features.transientRate),Math.log1p(t.measurement.features.spectralFlux)];
const scaled=robustStandardize(unique.map(featureVector));
const comparison=compareLayouts(scaled.vectors);
const coordinates=normalizeProjection(comparison.selected.projection);
const hashInfo=new Map(unique.map((t,i)=>[t.audioHash,{feature:scaled.vectors[i],position:coordinates[i]}]));
const physicalBounds={centroidHz:[0,Math.ceil(Math.max(...valid.map(t=>t.measurement.features.centroidHz))/500)*500],transientRate:[0,Math.ceil(Math.max(...valid.map(t=>t.measurement.features.transientRate)))]};
for(const t of valid){
  const info=hashInfo.get(t.audioHash),f=t.measurement.features;
  t.x=info.position[0];t.y=info.position[1];
  t.layouts={similarity:{x:t.x,y:t.y},measurements:{x:80+f.centroidHz/physicalBounds.centroidHz[1]*1040,y:820-f.transientRate/physicalBounds.transientRate[1]*740}};
  t.neighbors=valid.filter(other=>other.audioHash!==t.audioHash).map(other=>({id:other.id,hash:other.audioHash,distance:distance(info.feature,hashInfo.get(other.audioHash).feature)})).sort((a,b)=>a.distance-b.distance).filter((item,i,all)=>all.findIndex(t=>t.hash===item.hash)===i).slice(0,20).map(t=>t.id);
}
for(const t of tracks.filter(t=>!t.measurement)){t.x=null;t.y=null;t.layouts=null;t.neighbors=[];}
const hashGroups=new Map();for(const t of valid){if(!hashGroups.has(t.audioHash))hashGroups.set(t.audioHash,[]);hashGroups.get(t.audioHash).push(t.id);}
for(const t of valid)t.identicalFiles=hashGroups.get(t.audioHash).filter(id=>id!==t.id);
const audit={checkedAt:measured.checkedAt,scope:'Recordings referenced by the local OST notes only. This does not establish complete Blue Archive OST coverage.',
  notes:noteFiles.length,recordings:tracks.length,skippedNotes:skipped,measured:valid.length,unmeasured:tracks.length-valid.length,
  distinctAudioHashes:unique.length,duplicateFileEntries:valid.length-unique.length,
  fileMissing:tracks.filter(t=>!t.quality.fileExists).length,hashMismatches:tracks.filter(t=>t.quality.hashMatches===false).length,
  staleMeasurements:tracks.filter(t=>t.quality.sampleDecode==='stale').length,
  catalogNoteMismatches:tracks.filter(t=>!t.quality.catalogNoteMatch).length,
  missingTitles:tracks.filter(t=>t.titleStatus==='missing').length,
  hashComparisonsUnavailable:tracks.filter(t=>t.quality.hashMatches===null).length,
  placeholderTitles:tracks.filter(t=>t.titleStatus==='placeholder').length,
  unknownComposers:tracks.filter(t=>t.composerStatus==='unknown').length,
  importedCreditsNotIndependentlyVerified:tracks.filter(t=>t.composerStatus!=='unknown').length,
  durationDifferencesOverOneSecond:tracks.filter(t=>(t.quality.durationDifferenceSeconds||0)>1).length,
  measurementMethod:measured.method,
  limits:['Titles, credits, and game context remain imported claims.','Hashes compare current local bytes with the saved local catalog; they do not authenticate upstream authorship.','Only sampled excerpts were decoded and measured. Full-file playback and listening approval are not established.','No emotion, genre, school, or narrative context is inferred from acoustic measurements.'],
};
const layouts={selected:comparison.selected.id,candidates:comparison.candidates.map(({projection,...summary})=>summary),features:dimensions,standardization:'Subtract per-feature median, divide by IQR, clip to ±5; fit to distinct audio hashes',physicalBounds};
await fs.mkdir('public',{recursive:true});await fs.mkdir('.local',{recursive:true});
await fs.writeFile('public/library.json',JSON.stringify({version:2,importedAt:new Date().toISOString(),method:'Fresh local audio measurements; quantitatively compared projections; screen-space density aggregation',audit,layouts,tracks},null,2));
await fs.writeFile('.local/audio-files.json',JSON.stringify(files,null,2));
console.log(JSON.stringify({audit:{...audit,limits:undefined,measurementMethod:undefined,skippedNotes:undefined},layouts},null,2));
