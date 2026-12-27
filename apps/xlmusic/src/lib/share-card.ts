import { shareStory, toast, type ShareCardData } from './platform';

export type { ShareCardData };

/**
 * Карточки для соцсетей.
 *
 * В приложении картинку рисует Kotlin (PNG 1080×1920, обложка тянется нативно,
 * без CORS) и отдаёт в системное «Поделиться». В браузере тот же макет
 * повторяется на canvas и скачивается — чтобы можно было посмотреть результат
 * и выложить вручную.
 *
 * Композиция одна и та же: фон из размытой обложки, поверх тёмный скрим и
 * золотое свечение, в середине обложка с тенью, внизу плотный блок
 * «название → исполнитель → линия → время → пилюля». Ничего не наезжает.
 */

const W = 1080;
const H = 1920;
const PAD = 96;

const GOLD = '#FFD968';
const INK = '#FFF8E8';
const MUTED = '#B9AE95';

const THEMES: Array<[string, string]> = [
  ['#0E0A02', '#F5C73C'],
  ['#080808', '#C9A227'],
  ['#140D05', '#FFD968'],
  ['#0A1012', '#9FC2B7'],
  ['#190D04', '#FFC061'],
  ['#0C0F05', '#DFE77E'],
];

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

function hash(seed: string): number {
  let value = 0;
  for (const char of seed) value = (value * 31 + char.charCodeAt(0)) % 99731;
  return value;
}

function monogram(seed: string, artist: string): string {
  const words = seed
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const letters = words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
  if (letters.length >= 2) return letters;
  return `${letters || 'X'}${(artist.trim()[0] ?? 'L').toUpperCase()}`;
}

export function humanSeconds(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  if (minutes > 0) return `${minutes} мин ${rest} с`;
  return `${rest} с`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
      if (lines.length === maxLines) {
        lines[maxLines - 1] = ellipsize(ctx, `${lines[maxLines - 1]} ${word}`, maxWidth);
        return lines;
      }
    }
    line = word;
  }
  if (line) lines.push(ellipsize(ctx, line, maxWidth));
  return lines.length ? lines : ['Без названия'];
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  });
}

/** Размытая обложка на весь кадр + скрим: так карточка не выглядит пустой. */
function drawBackdrop(ctx: CanvasRenderingContext2D, image: HTMLImageElement | null, seed: string) {
  if (image) {
    const scale = Math.max(W / image.width, H / image.height) * 1.3;
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.save();
    ctx.filter = 'blur(56px) saturate(1.1)';
    ctx.drawImage(image, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();

    const scrim = ctx.createLinearGradient(0, 0, 0, H);
    scrim.addColorStop(0, 'rgba(10,8,6,0.84)');
    scrim.addColorStop(0.5, 'rgba(16,11,5,0.9)');
    scrim.addColorStop(1, 'rgba(7,6,9,0.96)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, H);
  } else {
    const theme = THEMES[hash(seed) % THEMES.length];
    const base = ctx.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, '#07060A');
    base.addColorStop(0.62, theme[0]);
    base.addColorStop(1, theme[1]);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(6,4,2,0.66)';
    ctx.fillRect(0, 0, W, H);
  }

  const glow = ctx.createRadialGradient(W * 0.24, H * 0.05, 0, W * 0.24, H * 0.05, W * 0.9);
  glow.addColorStop(0, 'rgba(255,217,104,0.36)');
  glow.addColorStop(0.45, 'rgba(255,192,97,0.08)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  let seedValue = 42;
  const random = () => {
    seedValue = (seedValue * 1103515245 + 12345) % 2147483648;
    return seedValue / 2147483648;
  };
  for (let i = 0; i < 2400; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + random() * 0.05})`;
    ctx.beginPath();
    ctx.arc(random() * W, random() * H, 0.8 + random() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHeader(ctx: CanvasRenderingContext2D, label: string) {
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText('XLMusic', PAD, PAD + 30);
  const brandWidth = ctx.measureText('XLMusic').width;
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.arc(PAD + brandWidth + 14, PAD + 16, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'right';
  ctx.font = `700 30px ${FONT}`;
  ctx.fillStyle = GOLD;
  ctx.fillText((label || 'MUSIC').toUpperCase(), W - 34, PAD + 28);
  ctx.textAlign = 'left';
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, H - 200);
  ctx.lineTo(W - PAD, H - 200);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = `400 32px ${FONT}`;
  ctx.fillText('Слушаю в XLMusic', PAD, H - 132);

  ctx.textAlign = 'right';
  ctx.fillText(
    new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }),
    W - PAD,
    H - 132,
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.arc(PAD + 7, H - 84, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8A8271';
  ctx.font = `400 27px ${FONT}`;
  ctx.fillText('реальные секунды прослушивания', PAD + 24, H - 73);
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  radius: number,
  seed: string,
  artist: string,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.66)';
  ctx.shadowBlur = 68;
  ctx.shadowOffsetY = 30;
  roundRectPath(ctx, x, y, size, size, radius);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x, y, size, size, radius);
  ctx.clip();

  if (image) {
    const scale = Math.max(size / image.width, size / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  } else {
    const theme = THEMES[hash(seed) % THEMES.length];
    const fill = ctx.createLinearGradient(x, y, x + size, y + size);
    fill.addColorStop(0, theme[0]);
    fill.addColorStop(1, theme[1]);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, size, size);

    const halo = ctx.createRadialGradient(x + size * 0.24, y + size * 0.12, 0, x + size * 0.24, y + size * 0.12, size * 0.85);
    halo.addColorStop(0, 'rgba(255,242,196,0.55)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(x, y, size, size);

    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1.6;
    const step = size / 19;
    for (let i = 1; i <= 18; i += 1) {
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, step * i, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,248,232,0.95)';
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(size * 0.24)}px ${FONT}`;
    ctx.fillText(monogram(seed, artist), x + size / 2, y + size / 2 + size * 0.08);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, x, y, size, size, radius);
  ctx.stroke();
}

async function renderCard(card: ShareCardData): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas недоступен');

  const image = card.kind === 'track' ? await loadImage(card.art ?? '') : null;
  drawBackdrop(ctx, image, card.title || card.label || 'XL');
  drawHeader(ctx, card.label);

  if (card.kind === 'track') {
    const title = card.title || 'Без названия';
    const artist = card.artist ?? '';

    ctx.fillStyle = INK;
    ctx.font = `700 84px ${FONT}`;
    const lines = wrap(ctx, title, W - PAD * 2, 2);

    const lh = 98;
    const titleH = lines.length * lh;
    const artistBlock = artist ? 58 : 0;
    const used = titleH + 26 + artistBlock + 22 + 132 + 62 + 16;
    let cursor = H - 250 - used;

    for (const line of lines) {
      cursor += lh * 0.72;
      ctx.fillText(line, PAD, cursor);
      cursor += lh * 0.28;
    }

    cursor += 26;
    if (artist) {
      cursor += 38;
      ctx.fillStyle = '#D9C79A';
      ctx.font = `400 46px ${FONT}`;
      ctx.fillText(ellipsize(ctx, artist, W - PAD * 2), PAD, cursor);
      cursor += 20;
    }

    cursor += 22;
    const divider = ctx.createLinearGradient(PAD, 0, W - PAD, 0);
    divider.addColorStop(0, 'rgba(255,217,104,0.4)');
    divider.addColorStop(0.4, 'rgba(255,255,255,0.1)');
    divider.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(PAD, cursor);
    ctx.lineTo(W - PAD, cursor);
    ctx.stroke();

    cursor += 132;
    const timeText = humanSeconds(card.seconds ?? 0);
    let timeSize = 140;
    ctx.font = `700 ${timeSize}px ${FONT}`;
    while (timeSize > 86 && ctx.measureText(timeText).width > W - PAD * 2) {
      timeSize -= 4;
      ctx.font = `700 ${timeSize}px ${FONT}`;
    }
    const big = ctx.createLinearGradient(0, cursor - timeSize * 0.84, 0, cursor + 14);
    big.addColorStop(0, '#FFFDF4');
    big.addColorStop(1, GOLD);
    ctx.fillStyle = big;
    ctx.fillText(timeText, PAD, cursor);

    cursor += 62;
    const captionText = card.plays ? `прослушано · ${card.plays} раз` : 'прослушано';
    ctx.font = `400 31px ${FONT}`;
    const textWidth = ctx.measureText(captionText).width;
    const pillTop = cursor - 40;
    const pillHeight = 56;
    ctx.beginPath();
    const radius = pillHeight / 2;
    const pillWidth = textWidth + 60;
    ctx.moveTo(PAD + radius, pillTop);
    ctx.arcTo(PAD + pillWidth, pillTop, PAD + pillWidth, pillTop + pillHeight, radius);
    ctx.arcTo(PAD + pillWidth, pillTop + pillHeight, PAD, pillTop + pillHeight, radius);
    ctx.arcTo(PAD, pillTop + pillHeight, PAD, pillTop, radius);
    ctx.arcTo(PAD, pillTop, PAD + pillWidth, pillTop, radius);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,104,0.24)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(PAD + 28, pillTop + pillHeight / 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E8DCC0';
    ctx.fillText(captionText, PAD + 44, pillTop + pillHeight / 2 + 11);

    const areaTop = 250;
    const areaBottom = H - 250 - used - 120;
    const areaHeight = Math.max(440, areaBottom - areaTop);
    const size = Math.min(720, areaHeight);
    const coverTop = areaTop + (areaHeight - size) / 2;
    drawCover(ctx, image, (W - size) / 2, coverTop, size, 36, title, artist);
  } else if (card.kind === 'artists') {
    ctx.fillStyle = INK;
    ctx.font = `700 76px ${FONT}`;
    ctx.fillText('Топ артистов', PAD, 352);
    ctx.fillStyle = MUTED;
    ctx.font = `400 34px ${FONT}`;
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, 412);

    const artists = (card.artists ?? []).slice(0, 3);
    let top = 500;
    for (let i = 0; i < artists.length; i += 1) {
      const artist = artists[i];
      const art = await loadImage(artist.art ?? '');
      drawCover(ctx, art, PAD, top, 220, 28, artist.name, '');

      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = `700 38px ${FONT}`;
      ctx.fillText(`0${i + 1}`, PAD + 6, top - 20);

      ctx.fillStyle = INK;
      ctx.font = `700 52px ${FONT}`;
      ctx.fillText(ellipsize(ctx, artist.name, W - PAD * 2 - 270), PAD + 262, top + 104);

      ctx.fillStyle = GOLD;
      ctx.font = `700 38px ${FONT}`;
      ctx.fillText(humanSeconds(artist.seconds), PAD + 262, top + 162);

      if (i < artists.length - 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(PAD, top + 256);
        ctx.lineTo(W - PAD, top + 256);
        ctx.stroke();
      }
      top += 292;
    }

    ctx.fillStyle = MUTED;
    ctx.font = `400 32px ${FONT}`;
    ctx.fillText('ВСЕГО ЗА ПЕРИОД', PAD, top + 40);
    const total = ctx.createLinearGradient(0, top + 60, 0, top + 190);
    total.addColorStop(0, '#FFFDF4');
    total.addColorStop(1, GOLD);
    ctx.fillStyle = total;
    ctx.font = `700 116px ${FONT}`;
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, top + 170);
  } else {
    ctx.fillStyle = MUTED;
    ctx.font = `400 34px ${FONT}`;
    ctx.fillText('ПРОСЛУШАНО ВСЕГО', PAD, 372);

    const big = ctx.createLinearGradient(0, 410, 0, 590);
    big.addColorStop(0, '#FFFDF4');
    big.addColorStop(1, GOLD);
    ctx.fillStyle = big;
    ctx.font = `700 164px ${FONT}`;
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, 552);

    ctx.fillStyle = MUTED;
    ctx.font = `400 33px ${FONT}`;
    ctx.fillText('реального звука, не сумма длительностей', PAD, 606);

    const rows: Array<[string, number]> = [
      ['сегодня', card.today ?? 0],
      ['за неделю', card.week ?? 0],
      ['за месяц', card.month ?? 0],
    ];
    let top = 800;
    for (const [key, value] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#C6BAA0';
      ctx.font = `400 40px ${FONT}`;
      ctx.fillText(key, PAD, top);
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      ctx.font = `700 56px ${FONT}`;
      ctx.fillText(humanSeconds(value), W - PAD, top);
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PAD, top + 46);
      ctx.lineTo(W - PAD, top + 46);
      ctx.stroke();
      top += 140;
    }
    ctx.textAlign = 'left';

    const stats: Array<[string, string]> = [
      ['треков', String(card.tracks ?? 0)],
      ['за день', humanSeconds(card.today ?? 0)],
      ['за месяц', humanSeconds(card.month ?? 0)],
    ];
    const cardTop = top + 40;
    const tileWidth = (W - PAD * 2 - 36) / 3;
    stats.forEach(([key, value], index) => {
      const left = PAD + index * (tileWidth + 18);
      ctx.beginPath();
      ctx.moveTo(left + 26, cardTop);
      ctx.arcTo(left + tileWidth, cardTop, left + tileWidth, cardTop + 210, 26);
      ctx.arcTo(left + tileWidth, cardTop + 210, left, cardTop + 210, 26);
      ctx.arcTo(left, cardTop + 210, left, cardTop, 26);
      ctx.arcTo(left, cardTop, left + tileWidth, cardTop, 26);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = INK;
      ctx.font = `700 44px ${FONT}`;
      ctx.fillText(value, left + 24, cardTop + 106);
      ctx.fillStyle = MUTED;
      ctx.font = `400 26px ${FONT}`;
      ctx.fillText(key, left + 24, cardTop + 156);
    });

    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(PAD + 7, cardTop + 268, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = MUTED;
    ctx.font = `400 29px ${FONT}`;
    ctx.fillText('секунды считает плеер на телефоне', PAD + 24, cardTop + 278);
  }

  // мягкий блик и золотая рамка
  const sheen = ctx.createLinearGradient(0, 0, W * 0.72, H * 0.58);
  sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(0.4, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  const inset = 42;
  const frame = ctx.createLinearGradient(0, inset, 0, H - inset);
  frame.addColorStop(0, 'rgba(255,217,104,0.24)');
  frame.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  frame.addColorStop(1, 'rgba(255,217,104,0.04)');
  ctx.strokeStyle = frame;
  ctx.lineWidth = 2;
  roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, 46);
  ctx.stroke();

  drawFooter(ctx);
  return canvas;
}

/** PNG карточки для скачивания (браузерная ветка и превью). */
export async function shareCardBlob(card: ShareCardData): Promise<Blob> {
  const canvas = await renderCard(card);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG не собрался'))), 'image/png');
  });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export type ShareOutcome = { ok: boolean; mode: 'native' | 'web'; error?: string };

/** Единая точка: на телефоне — системное «Поделиться», в браузере — скачивание. */
export async function shareCard(card: ShareCardData): Promise<ShareOutcome> {
  const native = await shareStory(card);
  if (native.ok || native.error !== 'native-only') {
    if (!native.ok) toast('Не получилось собрать карточку');
    return { ok: native.ok, mode: 'native', error: native.error };
  }
  try {
    const blob = await shareCardBlob(card);
    const slug = (card.title || card.label || 'xlmusic').toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').slice(0, 40);
    download(blob, `xlmusic-${slug}.png`);
    return { ok: true, mode: 'web' };
  } catch (error) {
    toast('Карточка не собралась');
    return { ok: false, mode: 'web', error: error instanceof Error ? error.message : 'render' };
  }
}
