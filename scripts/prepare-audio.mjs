import fs from 'node:fs/promises';
import path from 'node:path';
import {parse} from 'yaml';
const root=process.env.OST_ROOT;
if(!root)throw new Error('Set OST_ROOT to the local OST notes directory.');
const inputs={},files={};
for(const name of (await fs.readdir(root)).filter(n=>n.endsWith('.md')).sort()){
 const text=await fs.readFile(path.join(root,name),'utf8');
 const frontmatter=text.match(/^---\r?\n([\s\S]*?)\r?\n---/);if(!frontmatter)continue;
 const note=parse(frontmatter[1]);if(note.type!=='bgm'||!note['original-path'])continue;
 const id=String(note['asset-id']);if(inputs[id])throw new Error(`Duplicate asset ID in OST notes: ${id}`);
 inputs[id]={path:note['original-path'],expectedHash:note['sha256-original']||null,duration:note.duration??null};files[id]=note['original-path'];
}
await fs.mkdir('.local',{recursive:true});
await fs.writeFile('.local/audio-input.json',JSON.stringify(inputs,null,2));
await fs.writeFile('.local/audio-files.json',JSON.stringify(files,null,2));
console.log(`Prepared ${Object.keys(inputs).length} referenced OST files for independent checks.`);
