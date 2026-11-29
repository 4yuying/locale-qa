#!/usr/bin/env node
/**
 * Lightweight zero-dependency static server for demo/ fixtures.
 */

import http from 'node:http';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCasebookApi } from './casebook/fixture-api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.resolve(__dirname, '../demo');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

export function startDemoServer(port = Number(process.env.PORT) || 4173) {
  const casebookApi = createCasebookApi();
  const server = http.createServer(async (req, res) => {
    if ((req.url || '').startsWith('/casebook-api/')) {
      await casebookApi(req, res);
      return;
    }
    let reqPath;
    try {
      reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    const fileName = reqPath === '/' ? 'broken.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.resolve(DEMO_DIR, fileName);

    // Strict containment check prevents sibling-prefix traversal (e.g. ../demo-secret)
    if (filePath !== DEMO_DIR && !filePath.startsWith(DEMO_DIR + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? 'Not found' : 'Internal Server Error');
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fsSync.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    const { url } = await startDemoServer();
    console.log(`Demo server running at ${url}`);
    console.log(`  Broken fixture: ${url}/broken.html`);
    console.log(`  Fixed fixture:  ${url}/fixed.html`);
    console.log(`  IME Doctor:     ${url}/ime.html`);
  } catch (error) {
    console.error(`Could not start the demo server: ${error.message}`);
    if (error.code === 'EADDRINUSE') console.error('Choose another port, for example PORT=4174 npm run serve:demo.');
    process.exitCode = 1;
  }
}
