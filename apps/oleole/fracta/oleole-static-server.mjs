#!/usr/bin/env node
import http from 'node:http';
import path from 'node:path';
import {readFile, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(process.env.OLEOLE_DIST || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist-fracta-preview'));
const HOST = process.env.OLEOLE_STATIC_HOST || '127.0.0.1';
const PORT = Number(process.env.OLEOLE_STATIC_PORT || 8801);
const TYPES = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png',
  '.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.webmanifest':'application/manifest+json'
};

function safeTarget(urlPath) {
  const decoded = decodeURIComponent(urlPath || '/');
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) return null;
  const file = decoded === '/' || !path.extname(decoded) ? '/index.html' : decoded;
  const target = path.resolve(ROOT, `.${file}`);
  return target === ROOT || target.startsWith(ROOT + path.sep) ? target : null;
}

const server = http.createServer(async (req, res) => {
  try {
    if (!['GET','HEAD'].includes(req.method)) {
      res.writeHead(405, {'allow':'GET, HEAD','content-type':'text/plain; charset=utf-8'}); res.end('Method not allowed'); return;
    }
    const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    const target = safeTarget(pathname);
    if (!target) { res.writeHead(400); res.end('Invalid path'); return; }
    let st = await stat(target).catch(() => null);
    if (!st?.isFile()) {
      const fallback = path.join(ROOT, 'index.html');
      st = await stat(fallback).catch(() => null);
      if (!st?.isFile()) { res.writeHead(404); res.end('Not found'); return; }
      const body = await readFile(fallback);
      res.writeHead(200, {'content-type': TYPES['.html'], 'cache-control':'no-store', 'x-content-type-options':'nosniff'});
      if (req.method !== 'HEAD') res.end(body); else res.end();
      return;
    }
    const body = await readFile(target);
    const ext = path.extname(target);
    res.writeHead(200, {'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=300', 'x-content-type-options':'nosniff'});
    if (req.method !== 'HEAD') res.end(body); else res.end();
  } catch (error) {
    res.writeHead(500, {'content-type':'text/plain; charset=utf-8'}); res.end(String(error?.message || error));
  }
});

server.listen(PORT, HOST, () => console.log(JSON.stringify({service:'oleole.fracta.static',host:HOST,port:PORT,root:ROOT})));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
