// Генератор иконок Prism из icons/logo.svg.
//
// Нужен только при изменении логотипа:
//   npm install sharp
//   node icons/generate.mjs
//
// Собирает PNG нужных размеров в icons/, промежуточные кадры складывает в
// icons/.build и упаковывает всё в icon.ico и icon.icns.

import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const buildDir = join(here, '.build');
const svg = await readFile(join(here, 'logo.svg'));

await rm(buildDir, { recursive: true, force: true });
await mkdir(buildDir, { recursive: true });

// Итоговые PNG, которые понимает Tauri.
const outputs = [
  { file: '32x32.png', size: 32 },
  { file: '128x128.png', size: 128 },
  { file: '128x128@2x.png', size: 256 },
];

for (const { file, size } of outputs) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(join(here, file));
  console.log(`icons/${file}`);
}

// Кадры для ICO/ICNS.
const frames = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
for (const size of frames) {
  await sharp(svg, { density: 384 })
    .resize(size, size)
    .png()
    .toFile(join(buildDir, `${size}.png`));
}

const python = `
import pathlib, struct, sys

here = pathlib.Path(sys.argv[1])
build = here / '.build'

def frame(size):
    return (build / f'{size}.png').read_bytes()

# ICO: PNG-кадры внутри контейнера (поддерживается Windows Vista и новее).
sizes = [16, 24, 32, 48, 64, 128, 256]
header = struct.pack('<HHH', 0, 1, len(sizes))
entries = b''
data = b''
offset = 6 + 16 * len(sizes)
for size in sizes:
    payload = frame(size)
    # в ICO ширина/высота 256 кодируется нулевым байтом
    dim = 0 if size >= 256 else size
    entries += struct.pack('<BBBBHHII', dim, dim, 0, 0, 1, 32, len(payload), offset + len(data))
    data += payload
(here / 'icon.ico').write_bytes(header + entries + data)

# ICNS: тип кадра + длина (включая 8-байтовый заголовок) + PNG.
types = [(b'ic07', 128), (b'ic08', 256), (b'ic09', 512), (b'ic10', 1024), (b'ic11', 32), (b'ic12', 64)]
body = b''
for code, size in types:
    payload = frame(size)
    body += code + struct.pack('>I', len(payload) + 8) + payload
(here / 'icon.icns').write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)
print('icons/icon.ico, icons/icon.icns')
`;

execFileSync('python3', ['-c', python, here], { stdio: 'inherit' });
