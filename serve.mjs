import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { build, output } from './build.mjs';
import { attachMultiplayer } from './multiplayer.mjs';

await build();

const root = resolve(output);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const port = Number(process.env.MESA8_PORT ?? 4173);
// 0.0.0.0 lets friends on the same network join. Use MESA8_HOST=127.0.0.1 to keep it private.
const host = process.env.MESA8_HOST ?? '0.0.0.0';

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(`${root}${sep}`)) throw new Error('Invalid path');
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': `${types[extname(file)] ?? 'text/plain'}; charset=utf-8`, 'Cache-Control': 'no-store' });
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end();
  }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });
attachMultiplayer(wss);

server.listen(port, host, () => {
  console.log(`Mesa 8 disponível em http://127.0.0.1:${port}`);
  if (host === '0.0.0.0') {
    for (const list of Object.values(networkInterfaces())) {
      for (const net of list ?? []) {
        if (net.family === 'IPv4' && !net.internal) console.log(`Na rede local: http://${net.address}:${port}`);
      }
    }
  }
});
