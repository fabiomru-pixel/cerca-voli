// Anteprima con prezzi FINTI, per provare l'interfaccia: node test/serve.mjs → http://localhost:8899 (password prova-12345)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.js';
import { kv, fakeFetch } from './fake.js';
globalThis.fetch = fakeFetch();
const env = { DB: kv(), APP_PASSWORD: 'prova-12345', SERPAPI_KEY: 'x', TRAVELPAYOUTS_TOKEN: process.env.TP };
const T = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/manifest+json' };
http.createServer(async (q, s) => {
  const path = new URL(q.url, 'http://x').pathname;
  if (path.startsWith('/api/')) {
    const body = []; for await (const c of q) body.push(c);
    const r = await worker.fetch(new Request(`http://x${q.url}`, { method: q.method, headers: q.headers, body: body.length ? Buffer.concat(body) : undefined }), env);
    s.writeHead(r.status, { 'content-type': 'application/json' }); return s.end(await r.text());
  }
  if (path.includes('..')) return s.writeHead(400).end();
  try { const f = path === '/' ? '/index.html' : path; const b = await readFile(new URL(`../public${f}`, import.meta.url)); s.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'text/plain' }); s.end(b); } catch { s.writeHead(404).end(); }
}).listen(8899, () => console.log('http://localhost:8899'));
