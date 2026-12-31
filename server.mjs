import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const types = {'.jpg':'image/jpeg','.png':'image/png','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.ogg':'audio/ogg','.mp3':'audio/mpeg','.wav':'audio/wav','.flac':'audio/flac','.m4a':'audio/mp4','.svg':'image/svg+xml','.woff2':'font/woff2'};
const compressible = new Set(['.html','.js','.css','.json','.svg','.webmanifest']);
export function rangeFor(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0,size-Number(m[2]));
  const end = m[1] ? (m[2] ? Math.min(Number(m[2]),size-1) : size-1) : size-1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end && start < size ? {start,end} : null;
}
export const server = http.createServer((req,res) => {
  if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405); return res.end();}
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname); } catch {res.writeHead(400);return res.end();}
  if (pathname === '/listen-local') {res.writeHead(302, {Location:'/listen-local/'});return res.end();}
  const local = pathname.startsWith('/listen-local/');
  if (local) res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  let file;
  if (local && pathname.startsWith('/listen-local/audio/')) {
    let files;
    try {files = JSON.parse(fs.readFileSync(path.join(root,'.local/audio-files.json'),'utf8'));} catch {res.writeHead(404);return res.end();}
    const id = pathname.slice('/listen-local/audio/'.length);
    file = Object.hasOwn(files,id) ? files[id] : null;
    if (typeof file !== 'string' || !path.isAbsolute(file)) {res.writeHead(404);return res.end();}
  } else if (pathname === '/listen-local/sources.json') {
    let files;
    try {files = JSON.parse(fs.readFileSync(path.join(root,'.local/audio-files.json'),'utf8'));} catch {res.writeHead(404);return res.end();}
    const tracks = Object.entries(files).filter(([,file])=>typeof file === 'string' && fs.existsSync(file)).map(([id])=>({trackId:id,selectedSource:{videoId:id,url:`/listen-local/audio/${encodeURIComponent(id)}`,title:id,channel:'Original audio',sourceType:'local'},candidates:[]}));
    const body = JSON.stringify({version:1,tracks});
    res.writeHead(200,{'Content-Type':types['.json'],'Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store'});
    return res.end(req.method === 'HEAD' ? undefined : body);
  } else {
    if (local && pathname !== '/listen-local/') {res.writeHead(404);return res.end();}
    file = path.resolve(root,'public',pathname === '/' || local ? 'index.html' : '.'+pathname);
    if (!file.startsWith(path.join(root,'public')+path.sep) || pathname.startsWith('/audio/')) {res.writeHead(404);return res.end();}
  }
  if (pathname === '/listen-local/') {
    const html = fs.readFileSync(file,'utf8').replace('<head>','<head><base href="/"><meta name="robots" content="noindex, nofollow, noarchive">');
    res.writeHead(200,{'Content-Type':types['.html'],'Cache-Control':'no-store'});
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  fs.stat(file,(error,stat)=>{
    if (error || !stat.isFile()) {res.writeHead(404);return res.end('File not found');}
    const ext = path.extname(file);
    const headers = {'Content-Type':types[ext] || 'application/octet-stream','Accept-Ranges':'bytes','Cache-Control':'no-cache','Referrer-Policy':'strict-origin-when-cross-origin'};
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const encoding = !req.headers.range && req.method === 'GET' && stat.size > 1024 && compressible.has(ext)
      ? (/\bbr\b/.test(acceptEncoding) ? 'br' : /\bgzip\b/.test(acceptEncoding) ? 'gzip' : null)
      : null;
    if (encoding) {
      headers['Content-Encoding'] = encoding;
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      const stream = fs.createReadStream(file);
      const compressed = encoding === 'br'
        ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
        : zlib.createGzip({ level: 6 });
      stream.on('error',()=>res.destroy());compressed.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());
      stream.pipe(compressed).pipe(res);
      return;
    }
    let start=0,end=stat.size-1,status=200;
    if (req.headers.range) {
      const range = rangeFor(req.headers.range,stat.size);
      if (!range) {res.writeHead(416,{'Content-Range':`bytes */${stat.size}`}); return res.end();}
      ({start,end}=range);status=206;headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;
    }
    headers['Content-Length']=end-start+1;
    res.writeHead(status,headers);
    if(req.method==='HEAD') return res.end();
    const stream = fs.createReadStream(file,{start,end});
    stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
  });
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(Number(process.env.PORT || 4321),'127.0.0.1',()=>console.log(`Blue Musphere: http://127.0.0.1:${server.address().port}`));
