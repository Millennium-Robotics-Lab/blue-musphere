import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.local/pages-audio');
const files = JSON.parse(await fs.readFile(path.join(root, '.local/audio-files.json'), 'utf8'));
await fs.mkdir(path.join(out, 'audio'), { recursive: true });
const tracks = [];
for (const [id, file] of Object.entries(files)) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error(`Invalid recording ID: ${id}`);
  const name = id + path.extname(file);
  await fs.copyFile(file, path.join(out, 'audio', name));
  tracks.push({trackId:id, selectedSource:{videoId:id, url:`./listen-local/audio/${name}`, title:id, channel:'Original audio', sourceType:'local'}, candidates:[]});
}
await fs.writeFile(path.join(out, 'sources.json'), JSON.stringify({version:1, tracks}));
console.log(`Packaged ${tracks.length} original recordings in .local/pages-audio`);
