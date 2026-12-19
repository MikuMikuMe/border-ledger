import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { categoryImages } from './native-symbol-assets.mjs';

const bytes = readFileSync(workerData.bundle);
if (createHash('sha256').update(bytes).digest('hex') !== workerData.sha256) throw Error('Stale bundle');
const images = categoryImages(bytes);
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  if (request.method !== 'GET') return response.writeHead(405).end();
  if (path === '/status') return response.writeHead(200, { 'Content-Type': 'text/plain' }).end('packager-status:running');
  if (images.has(path)) return response.writeHead(200, { 'Content-Type': 'image/png' }).end(images.get(path));
  if (path !== '/index.bundle') return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': 'application/javascript', 'Content-Length': bytes.length }).end(bytes);
});
server.listen(8081, '127.0.0.1', () => parentPort.postMessage(server.address().port));

