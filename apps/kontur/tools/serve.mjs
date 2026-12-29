#!/usr/bin/env node
/** Простой сервер для разработки: отдаёт статику приложения с правильными типами. */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const port = Number(process.env.PORT || 5173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = createServer(async (request, response) => {
  try {
    // Путь разбираем сами: request.url вида "//" ломает new URL.
    const pathname = (request.url || '/').split(/[?#]/)[0] || '/';
    // Проверка живости для предпросмотра: отвечаем, не трогая файлы.
    if (pathname === '/healthz') {
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      response.end('ok');
      return;
    }
    let path = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
    if (path === '' || path.endsWith('/')) path = join(path, 'index.html');
    // В исходниках ядро лежит в web/vendor, а в собранном приложении — в vendor.
    if (path.startsWith('vendor/')) path = join('web', path);
    const file = resolve(join(root, path));
    if (!file.startsWith(root)) throw new Error('outside root');
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Не найдено');
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
      // Приложение не использует SharedArrayBuffer, поэтому строгая изоляция
      // (COOP/COEP) не нужна, а вот встроенному предпросмотру она мешает:
      // отдаём статику как обычный ресурс, доступный для встраивания.
      'cross-origin-resource-policy': 'cross-origin',
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(String(error));
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Контур: http://0.0.0.0:${port}`);
});
