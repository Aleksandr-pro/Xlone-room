#!/usr/bin/env node
/**
 * Сборка: складывает интерфейс и ядро в dist/, готовый к упаковке в APK.
 * Ядро заранее собирается Rust: cargo build --release --target wasm32-unknown-unknown
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'vendor'), { recursive: true });
await cp(join(root, 'index.html'), join(dist, 'index.html'));
await cp(join(root, 'src'), join(dist, 'src'), { recursive: true });
await cp(join(root, 'web/vendor/kontur_core.wasm'), join(dist, 'vendor/kontur_core.wasm'));
console.log('Готово: dist/');
