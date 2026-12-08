import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

// Research inventory only. This does not change the site's playback source.
const library=JSON.parse(await fs.readFile('public/library.json','utf8'));
const evidence=JSON.parse(await fs.readFile('research/youtube-evidence.json','utf8'));
const overrides=JSON.parse(await fs.readFile('research/youtube-matches.json','utf8'));
const normalize=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const aliases={'夢路の花':'Yumeji no Hana','彩りキャンバス':'Irodori Canvas'};
const videoMap=new Map();
for(const catalog of evidence.catalogs){
  for(const item of catalog.entries){
    if(!item?.id)continue;
    const existing=videoMap.get(item.id);
    const video={...existing,...item,channel:item.channel||existing?.channel||catalog.channel||null,channelId:item.channelId||existing?.channelId||catalog.channelId||null,evidence:[...(existing?.evidence||[]),catalog.key]};
    video.officialRelease=Boolean(existing?.officialRelease||catalog.officialRelease);
    videoMap.set(item.id,video);
  }
}
const videos=[...videoMap.values()];
const officialChannels=new Set(evidence.officialChannelIds);
function source(video,basis,warnings=[]){
  assert(video&&/^[\w-]{11}$/.test(video.id));
  return {videoId:video.id,url:`https://www.youtube.com/watch?v=${video.id}`,title:video.title,
    channel:video.channel,channelId:video.channelId,
    sourceType:video.officialRelease||officialChannels.has(video.channelId)?'official':video.channelId?'community':'unclassified',
    videoDurationSeconds:video.duration??null,matchBasis:basis,warnings,evidence:video.evidence,
    embeddingStatus:video.embeddingStatus||(video.playableInEmbed?'allowed-by-metadata':'not-tested'),embeddingNote:video.embeddingNote,
    regionalAvailability:'not-tested',audioIdentity:'not-listened',rightsPermission:'not-established-by-this-inventory'};
}
const tracks=library.tracks.map(track=>{
  const candidates=[];
  if(!track.recordingLabel){
    const name=normalize(aliases[track.title]||track.title);
    for(const video of videos){
      if(!video.officialRelease||normalize(video.title)!==name)continue;
      const delta=video.duration==null?null:Math.abs(video.duration-track.duration);
      if(delta!==null&&delta>20)continue;
      candidates.push(source(video,'official-release-title-match',['Same composition by title; album and game edits can differ.']));
    }
    const numbered=videos.filter(v=>v.evidence.includes('mo2')&&v.title.match(/OST\s*(\d+)/i)?.[1]===track.number)
      .filter(v=>!/instrumental/i.test(v.title)||/instrumental/i.test(track.title))
      .sort((a,b)=>Math.abs((a.duration??0)-track.duration)-Math.abs((b.duration??0)-track.duration));
    for(const video of numbered){
      const warnings=[];
      if(Math.abs((video.duration??track.duration)-track.duration)>20)warnings.push('Video and local recording durations differ by more than 20 seconds. Check the version.');
      const candidate=source(video,'community-ost-number-match',warnings);
      if(/_Light\b/i.test(video.title)&&Math.abs((video.duration??track.duration)-track.duration)>20)candidate.relatedOnly=true;
      candidates.push(candidate);
    }
  }
  const override=overrides.tracks[track.id];
  for(const match of override?.matches||[]){
    const video=videoMap.get(match.videoId);
    assert(video,`${track.id}: missing evidence for ${match.videoId}`);
    const candidate=source(video,match.basis,match.warnings||[]);
    if(match.startSeconds!==undefined)candidate.startSeconds=match.startSeconds;
    if(match.endSeconds!==undefined)candidate.endSeconds=match.endSeconds;
    if(match.relatedOnly)candidate.relatedOnly=true;
    if(match.prefer)candidates.unshift(candidate);else candidates.push(candidate);
  }
  const unique=[...new Map(candidates.map(c=>[c.videoId,c])).values()];
  const selected=unique.find(c=>!c.relatedOnly&&!c.embeddingStatus.startsWith('blocked'))||null;
  return {trackId:track.id,number:track.number,title:track.title,recordingLabel:track.recordingLabel||null,
    localDurationSeconds:track.duration,status:selected?'metadata-match':unique.length?'related-source-only':'unresolved',
    selectedSource:selected,candidates:unique,searchQueries:override?.searchQueries||[],notes:override?.notes||[]};
});
assert.equal(tracks.length,library.tracks.length);
assert.equal(new Set(tracks.map(t=>t.trackId)).size,tracks.length);
const summary={total:tracks.length,metadataMatches:tracks.filter(t=>t.status==='metadata-match').length,
  officialSelected:tracks.filter(t=>t.selectedSource?.sourceType==='official').length,
  communitySelected:tracks.filter(t=>t.selectedSource?.sourceType==='community').length,
  unclassifiedSelected:tracks.filter(t=>t.selectedSource?.sourceType==='unclassified').length,
  relatedSourceOnly:tracks.filter(t=>t.status==='related-source-only').length,
  unresolved:tracks.filter(t=>t.status==='unresolved').length};
const output={version:1,retrievedAt:evidence.retrievedAt,summary,
  scope:'All recordings in public/library.json. Metadata matches are research candidates, not verified audio identity or playback.',
  limitations:['No listening comparison, embedded playback test, or regional playback test was performed.',
    'Community source classification does not establish upload permission.',
    'Official album uploads can use a different edit from the local game recording.',
    'Related full-concert links do not identify a playable song segment without timestamps.'],tracks};
await fs.writeFile('public/youtube-sources.json',JSON.stringify(output,null,2)+'\n');
const lines=[`YouTube source inventory: ${tracks.length} project recordings`,
  `Retrieved: ${evidence.retrievedAt}`,JSON.stringify(summary,null,2),'',...output.limitations.map(s=>`- ${s}`),'',
  ...tracks.flatMap(t=>[`${t.number} | ${t.title}${t.recordingLabel?` (${t.recordingLabel})`:''} | ${t.status}`,
    `  Project ID: ${t.trackId}`,...t.candidates.map(c=>`  ${c.sourceType}${c.relatedOnly?' (related only)':''}: ${c.url} | ${c.title} | ${c.channel||'channel unknown'} | ${c.matchBasis}${c.warnings.length?' | '+c.warnings.join(' '):''}`),
    ...t.notes.map(n=>`  Note: ${n}`),''])];
await fs.writeFile('research/youtube-sources.txt',lines.join('\n')+'\n');
console.log(JSON.stringify(summary,null,2));
