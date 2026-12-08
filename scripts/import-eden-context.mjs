import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const filename='research/game-context/sources/eden-treaty-community.xlsx';
const xml=name=>execFileSync('unzip',['-p',filename,name],{encoding:'utf8'});
const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
// Excel phonetic guides are not part of the displayed cell value.
const strings=[...xml('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>[...m[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g,'').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t=>decode(t[1])).join(''));
const rows=[...xml('xl/worksheets/sheet1.xml').matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)].map(m=>({row:Number(m[1].match(/r="(\d+)"/)?.[1]),cells:Object.fromEntries([...m[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map(c=>[c[1].match(/r="([A-Z]+)/)?.[1],c[1].includes('t="s"')?strings[Number(c[2].match(/<v>([^<]*)<\/v>/)?.[1])]:c[2].match(/<v>([^<]*)<\/v>/)?.[1]]))}));
const library=JSON.parse(await fs.readFile('public/library.json','utf8'));
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
// Match only the numbered originals, never propagate a scene to live arrangements.
const originals=library.tracks.filter(t=>!t.recordingLabel&&!t.id.includes('variant-'));
const aliases={'InterfacHardArrange':'Interface (Hard Arrange)','Interface Hard Arrange':'Interface (Hard Arrange)','Tech N Tech Hard Arrange':'Tech N Tech (Hard Arrange)','Underwater Jungle':'Underwater Jungle'};
const cues=rows.filter(r=>r.row>2&&r.cells.E).map(r=>{
 const rawTitle=r.cells.E;
 const title=aliases[rawTitle]||rawTitle.replace(/[（(](?:サビ前|アウトロ|イントロ|フル)[）)]/g,'').trim();
 const matches=originals.filter(t=>normalize(t.title)===normalize(title));
 return {row:r.row,chapter:r.cells.B,episode:r.cells.C,episodeTitle:r.cells.D,rawTitle,trackId:matches.length===1?matches[0].id:null,matchStatus:matches.length===1?'title-matched-composition; exact recording and audio identity unverified':'unresolved',sourceRange:`Sheet1!B${r.row}:E${r.row}`};
});
const output={version:1,source:'https://note.com/zeta694/n/n45e816974c6d',download:'https://note.com/api/v2/attachments/download/e1420c77d45259dfb563e70c59e61413',localSource:filename,sha256:createHash('sha256').update(await fs.readFile(filename)).digest('hex'),sourceClass:'community-listening-log',verification:'Author-reported identification by ear; not independently checked in game. Cell references preserve source rows. No timestamps or branching behavior established.',cues};
await fs.writeFile('research/game-context/eden-treaty-cues.json',JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({cues:cues.length,matched:cues.filter(c=>c.trackId).length,tracks:new Set(cues.map(c=>c.trackId).filter(Boolean)).size,unresolved:[...new Set(cues.filter(c=>!c.trackId).map(c=>c.rawTitle))]},null,2));
