/**
 * Генератор контурных карт для ядра на Rust.
 *
 * Источник геометрии: Natural Earth (пакет `world-atlas`, TopoJSON 50m/110m).
 * Скрипт декодирует TopoJSON, упрощает линии (Дуглас–Пеккер) и печатает
 * Rust-файл с компактными строками "lon,lat lon,lat ...".
 *
 * Запуск: node tools/build-maps.mjs <путь-к-world-atlas> [out.rs]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('usage: node tools/build-maps.mjs <dir-with-world-atlas-json> [out.rs]');
  process.exit(1);
}
const srcDir = resolve(args[0]);
const outPath = resolve(args[1] ?? 'crates/kontur-core/src/maps_data.rs');

const topo = (file) => JSON.parse(readFileSync(resolve(srcDir, file), 'utf8'));

/** Декодирует TopoJSON arcs в абсолютные координаты [lon, lat]. */
function decodeArcs(t) {
  const { scale, translate } = t.transform;
  return t.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

function ringPoints(t, arcs, ring) {
  const pts = [];
  for (const idx of ring) {
    const reverse = idx < 0;
    const arc = arcs[reverse ? ~idx : idx];
    const seq = reverse ? [...arc].reverse() : arc;
    for (let i = pts.length === 0 ? 0 : 1; i < seq.length; i += 1) pts.push(seq[i]);
  }
  return pts;
}

function polygonsOf(t, arcs, geometry) {
  if (geometry.type === 'Polygon') return geometry.arcs.map((r) => ringPoints(t, arcs, r));
  if (geometry.type === 'MultiPolygon') {
    const out = [];
    for (const poly of geometry.arcs) for (const r of poly) out.push(ringPoints(t, arcs, r));
    return out;
  }
  return [];
}

/** Площадь кольца — нужна, чтобы отбросить дырки и мусорные микро-острова. */
function ringArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s / 2);
}

function perpDistance(p, a, b) {
  const [px, py] = p;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
  const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  const cx = ax + Math.max(0, Math.min(1, t)) * dx;
  const cy = ay + Math.max(0, Math.min(1, t)) * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Дуглас–Пеккер: упрощение контура. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist <= tolerance) return [first, last];
  const left = simplify(points.slice(0, index + 1), tolerance);
  const right = simplify(points.slice(index), tolerance);
  return left.slice(0, -1).concat(right);
}

const fmt = (n) => {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, '');
};

const toRustString = (points) => points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');

function wrap(name, rings) {
  const lines = rings.map((r) => `    "${toRustString(r)}",`);
  return `pub const ${name}: &[&str] = &[\n${lines.join('\n')}\n];\n`;
}

// --- Казахстан -------------------------------------------------------------
const kz = topo('countries-50m.json');
const kzArcs = decodeArcs(kz);
const kzGeom = kz.objects.countries.geometries.find((g) => g.properties.name === 'Kazakhstan');
if (!kzGeom) throw new Error('Kazakhstan not found');
const kzRings = polygonsOf(kz, kzArcs, kzGeom)
  .filter((r) => ringArea(r) > 0.25)
  .map((r) => simplify(r, 0.06))
  .sort((a, b) => ringArea(b) - ringArea(a));
// Основной контур + крупные острова; мелкие острова в контурной карте не нужны.
const kzMain = [kzRings[0]];
for (let i = 1; i < kzRings.length && i < 4; i += 1) kzMain.push(kzRings[i]);

// --- Мир -------------------------------------------------------------------
const world = topo('land-50m.json');
const worldArcs = decodeArcs(world);
const worldGeom = world.objects.land;
const worldPolys = (worldGeom.type === 'GeometryCollection' ? worldGeom.geometries : [worldGeom])
  .flatMap((g) => polygonsOf(world, worldArcs, g))
  .filter((r) => ringArea(r) > 8) // материки и крупные острова
  .map((r) => simplify(r, 0.35))
  .sort((a, b) => ringArea(b) - ringArea(a))
  .slice(0, 26);

const header = `// ВНИМАНИЕ: файл сгенерирован tools/build-maps.mjs. Не редактировать вручную.
// Геометрия: Natural Earth 1:50m (пакет world-atlas, public domain).
// Формат строки: "lon,lat lon,lat ...", координаты в градусах.

`;

let out = header;
out += wrap('KAZAKHSTAN', kzMain);
out += '\n';
out += wrap('WORLD', worldPolys);

writeFileSync(outPath, out, 'utf8');
const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(1)} KB`;
console.log(`Карта Казахстана: ${kzMain.length} контуров, ${kzMain.reduce((a, r) => a + r.length, 0)} точек`);
console.log(`Мировая карта: ${worldPolys.length} контуров, ${worldPolys.reduce((a, r) => a + r.length, 0)} точек`);
console.log(`Записано ${outPath} (${kb(out)})`);
