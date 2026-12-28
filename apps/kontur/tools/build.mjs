#!/usr/bin/env node
/**
 * Сборка: складывает интерфейс и ядро в dist/, готовый к упаковке в APK.
 * Ядро заранее собирается Rust: cargo build --release --target wasm32-unknown-unknown
 */
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'vendor'), { recursive: true });
await cp(join(root, 'index.html'), join(dist, 'index.html'));
// Тесты в приложение не попадают: они нужны только во время разработки.
const skip = (path) => {
  const name = path.split('/').pop() ?? '';
  return name === 'tests' || name.endsWith('.test.js');
};

async function copy(source, target) {
  const info = await stat(source);
  if (info.isDirectory()) {
    await mkdir(target, { recursive: true });
    for (const entry of await readdir(source)) {
      const from = join(source, entry);
      if (skip(entry)) continue;
      await copy(from, join(target, entry));
    }
    return;
  }
  if (skip(source)) return;
  await cp(source, target);
}

await copy(join(root, 'src'), join(dist, 'src'));
console.log('Скопировано без тестов:', relative(root, dist));
await cp(join(root, 'web/vendor/kontur_core.wasm'), join(dist, 'vendor/kontur_core.wasm'));
console.log('Готово: dist/');
