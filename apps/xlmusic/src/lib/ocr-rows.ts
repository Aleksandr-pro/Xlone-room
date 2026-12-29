import type { OcrLine } from './platform';

/**
 * Сборка треклиста из распознанных строк скриншота.
 *
 * Tesseract отдаёт строки с рамками, но в плейлисте каждая строка — это либо
 * «название», либо «исполнитель», либо служебная мелочь вроде «3:45» и номер
 * трека. Поэтому здесь два шага:
 *   1) строки с одинаковой высотой и перекрытием по вертикали склеиваются в
 *      визуальные ряды;
 *   2) если в кадре два кегля (крупный заголовок трека + мелкий исполнитель),
 *      ряды делятся на «заголовки» и «подписи», и трек собирается как
 *      «исполнитель — название». Если кегль один — каждый ряд это трек.
 */

export interface OcrRow {
  text: string;
  /** Высота строки в нормализованных единицах — по ней видно кегль. */
  h: number;
  /** Центр строки по вертикали. */
  y: number;
  /** Левый край — по нему упорядочиваются куски одного ряда. */
  x: number;
}

const DURATION = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
/** Служебные подписи плееров, которые не являются треками. */
const SERVICE = /^(плейлист|playlist|моя музыка|вся музыка|скачать|поделиться|ещё|еще|слушать|поиск|главная|библиотека|импорт|настройки|треки|песни|альбом|исполнитель|микс|итоги|плюс|explicit|e)$/i;

function letters(text: string): number {
  return (text.match(/[A-Za-zА-Яа-яЁё]/g) ?? []).length;
}

function cleanPiece(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[|•·»"'`\s]+/, '')
    .replace(/[|•·«"`\s]+$/, '')
    .trim();
}

/** Убирает из строки длительности, номера и значки «явно нецензурно». */
function stripNoise(text: string): string {
  return text
    .replace(DURATION, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+(E|Я|explicit)$/i, '')
    .trim();
}

function isJunk(text: string): boolean {
  if (letters(text) < 2) return true;
  if (SERVICE.test(text)) return true;
  if (text.length > 120) return true;
  return false;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Склеивает строки, лежащие на одной горизонтальной линии. */
function groupRows(lines: OcrLine[]): OcrRow[][] {
  const rows: OcrRow[][] = [];
  const sorted = [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  for (const line of sorted) {
    const center = line.y + line.h / 2;
    const match = rows.find((candidate) => {
      const reference = candidate[0];
      return Math.abs(center - reference.y) < Math.max(reference.h, line.h) * 0.55;
    });
    if (match) match.push(toRow(line));
    else rows.push([toRow(line)]);
  }
  return rows;
}

function toRow(line: OcrLine): OcrRow {
  return { text: cleanPiece(line.text), h: line.h, y: line.y + line.h / 2, x: line.x };
}

/**
 * Формирует итоговый текстовый ряд из кусочков, убирая мусор.
 * Если в ряду два кегля (название слева, исполнитель справа) — ставим
 * исполнителя первым, чтобы обычный импорт понял порядок.
 */
function rowText(parts: OcrRow[]): string {
  const kept = parts
    .filter((part) => part.text && !/^\d{1,3}[.)]?$/.test(part.text))
    .filter((part) => !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(part.text))
    .map((part) => ({ text: stripNoise(part.text), h: part.h }))
    .filter((part) => part.text && !isJunk(part.text));
  if (!kept.length) return '';
  if (kept.length === 1) return kept[0].text;

  const heights = kept.map((part) => part.h);
  const tallest = Math.max(...heights);
  const smallest = Math.min(...heights);
  if (smallest > 0 && tallest / smallest >= 1.15) {
    const title = kept.filter((part) => part.h >= tallest * 0.9).map((part) => part.text).join(' ');
    const artist = kept.filter((part) => part.h < tallest * 0.9).map((part) => part.text).join(' ');
    if (title && artist) return `${artist} — ${title}`;
  }
  return kept.map((part) => part.text).join(' — ');
}

/**
 * Возвращает готовые строки «исполнитель — название» (или просто названия),
 * которые понимает обычный импорт текстом.
 */
export function rowsFromOcr(lines: OcrLine[], limit = 200): string[] {
  const usable = lines.filter((line) => line.text.trim() && line.h > 0 && line.w > 0);
  if (!usable.length) return [];

  const groups = groupRows(usable);
  const rows = groups
    .map((parts) => {
      const text = rowText([...parts].sort((a, b) => a.x - b.x));
      const h = Math.max(...parts.map((part) => part.h));
      const y = median(parts.map((part) => part.y));
      const x = Math.min(...parts.map((part) => part.x));
      return { text, h, y, x };
    })
    .filter((row) => row.text)
    .sort((a, b) => a.y - b.y)
    .slice(0, limit);

  if (!rows.length) return [];

  const split = fontSplit(rows.map((row) => row.h));

  const output: string[] = [];
  if (!split) {
    // Один кегль — значит каждая строка уже несёт трек целиком.
    for (const row of rows) output.push(row.text);
    return dedupe(output);
  }

  // Два кегля: крупный — название трека, мелкий — исполнитель.
  const bigThreshold = split.threshold;

  let current: { title: string; artist: string } | null = null;
  const flush = () => {
    if (!current) return;
    const title = current.title.trim();
    if (title) {
      // Заголовок уже содержит исполнителя — второй раз не добавляем.
      const hasSeparator = / — | – | - /.test(title);
      output.push(hasSeparator || !current.artist ? title : `${current.artist} — ${title}`);
    }
    current = null;
  };

  for (const row of rows) {
    const isTitle = row.h >= bigThreshold;
    if (isTitle) {
      flush();
      // Гигантский заголовок в шапке («Мне нравится», «42 трека») — не трек.
      if (row.h > split.title * 1.3) continue;
      current = { title: row.text, artist: '' };
    } else if (current) {
      // Исполнитель обычно одной строкой; если строк несколько — берём самую длинную.
      if (!current.artist || row.text.length > current.artist.length) current.artist = row.text;
    }
  }
  flush();

  return dedupe(output);
}

interface FontCluster {
  h: number;
  count: number;
}

/** Группирует высоты строк: 12 % — уже другой кегль, а не погрешность OCR. */
function clusterHeights(heights: number[]): FontCluster[] {
  const sorted = [...heights].sort((a, b) => a - b);
  const clusters: FontCluster[] = [];
  for (const h of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && h / last.h <= 1.12) {
      last.h = (last.h * last.count + h) / (last.count + 1);
      last.count += 1;
    } else {
      clusters.push({ h, count: 1 });
    }
  }
  return clusters;
}

/**
 * Находит два кегля списка: название трека (крупный) и исполнитель (мелкий).
 * Пара выбирается по массе строк, поэтому одиночный заголовок шапки
 * («Мне нравится», «42 трека») в расчёт не идёт. Если кегль один — null.
 */
function fontSplit(heights: number[]): { title: number; artist: number; threshold: number } | null {
  const clusters = clusterHeights(heights);
  if (clusters.length < 2) return null;

  let best: { i: number; j: number; score: number; ratio: number } | null = null;
  for (let i = 0; i < clusters.length; i += 1) {
    for (let j = i + 1; j < clusters.length; j += 1) {
      const score = clusters[i].count + clusters[j].count;
      const ratio = clusters[j].h / clusters[i].h;
      if (!best || score > best.score || (score === best.score && ratio < best.ratio)) {
        best = { i, j, score, ratio };
      }
    }
  }
  if (!best || best.ratio < 1.15) return null;

  const artist = clusters[best.i].h;
  const title = clusters[best.j].h;
  return { title, artist, threshold: (artist + title) / 2 };
}

function dedupe(lines: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const key = line.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}
