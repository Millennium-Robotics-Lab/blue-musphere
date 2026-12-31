import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const publicDir = path.join(root, 'public');
const distDir = path.join(root, 'dist');

const COPY_FILES = [
  'index.html',
  'app.js',
  'style.css',
  'favicon.svg',
  'apple-touch-icon.png',
  'icon-512.png',
  'manifest.webmanifest',
  'atlas.json',
  'melody-layout.json',
];

const MINIFY_JSON_FILES = [
  'youtube-sources.json',
  'bilibili-sources.json',
];

const RUNTIME_DIRS = ['images'];
const OPTIONAL_DIRS = ['assets'];

await fs.rm(distDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });

for (const file of COPY_FILES) {
  const src = path.join(publicDir, file);
  const dest = path.join(distDir, file);
  const stat = await fs.stat(src);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`Missing or empty runtime file: public/${file}`);
  }
  await fs.copyFile(src, dest);
}

for (const file of MINIFY_JSON_FILES) {
  const src = path.join(publicDir, file);
  const dest = path.join(distDir, file);
  const parsed = JSON.parse(await fs.readFile(src, 'utf8'));
  await fs.writeFile(dest, JSON.stringify(parsed));
}

for (const dir of RUNTIME_DIRS) {
  const src = path.join(publicDir, dir);
  const dest = path.join(distDir, dir);
  await fs.cp(src, dest, { recursive: true });
}

for (const dir of OPTIONAL_DIRS) {
  const src = path.join(publicDir, dir);
  try {
    const stat = await fs.stat(src);
    if (stat.isDirectory()) {
      await fs.cp(src, path.join(distDir, dir), { recursive: true });
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

await fs.writeFile(path.join(distDir, '.nojekyll'), '');

// Only the Pages build includes analytics. Both variants share the same base URL.
await fs.copyFile(path.join(root, 'scripts', 'visitor-count.js'), path.join(distDir, 'visitor-count.js'));
const indexPath = path.join(distDir, 'index.html');
const indexHtml = await fs.readFile(indexPath, 'utf8');
await fs.writeFile(indexPath, indexHtml.replace('</body>', '<script async src="./visitor-count.js"></script>\n  </body>'));

const audioDir = process.env.PAGES_AUDIO_DIR;
if (audioDir) {
  const listeningDir = path.join(distDir, 'listen-local');
  await fs.cp(path.resolve(audioDir), listeningDir, { recursive: true });
  const html = (await fs.readFile(path.join(distDir, 'index.html'), 'utf8'))
    .replace('<head>', '<head><base href="../"><meta name="robots" content="noindex, nofollow, noarchive">')
    .replace('</head>', `<script id="local-audio-sources" type="application/json">${(await fs.readFile(path.join(listeningDir, 'sources.json'), 'utf8')).replaceAll('<', '\\u003c')}</script></head>`);
  await fs.writeFile(path.join(listeningDir, 'index.html'), html);
}

async function dirSize(target) {
  let total = 0;
  for (const entry of await fs.readdir(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) total += await dirSize(full);
    else total += (await fs.stat(full)).size;
  }
  return total;
}

const bytes = await dirSize(distDir);
console.log(`Staged GitHub Pages output in dist/ (${(bytes / (1024 * 1024)).toFixed(2)} MB)`);
