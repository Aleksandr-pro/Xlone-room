import { shareStory, toast, type ShareCardData } from './platform';

export type { ShareCardData };

/**
 * Карточки для соцсетей.
 *
 * В приложении картинку рисует Kotlin (PNG 1080×1920, обложка тянется нативно,
 * без CORS) и отдаёт в системное «Поделиться». В браузере тот же макет
 * повторяется на canvas и просто скачивается — чтобы можно было посмотреть
 * результат и выложить вручную.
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

function hash(seed: string): number {
  let value = 0;
  for (const char of seed) value = (value * 31 + char.charCodeAt(0)) % 99731;
  return value;
}

function monogram(seed: string): string {
  const letters = seed
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '');
  return letters.join('') || 'XL';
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
        lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
        return lines;
      }
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + size, y, x + size, y + size, radius);
  ctx.arcTo(x + size, y + size, x, y + size, radius);
  ctx.arcTo(x, y + size, x, y, radius);
  ctx.arcTo(x, y, x + size, y, radius);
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

async function renderCard(card: ShareCardData): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas недоступен');

  // фон
  const gradient = ctx.createLinearGradient(0, 0, W, H);
  gradient.addColorStop(0, '#07060A');
  gradient.addColorStop(0.55, '#171006');
  gradient.addColorStop(1, '#2B1C06');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);

  // тёплое свечение
  const glow = ctx.createRadialGradient(W * 0.22, H * 0.06, 0, W * 0.22, H * 0.06, W * 0.85);
  glow.addColorStop(0, 'rgba(255,217,104,0.40)');
  glow.addColorStop(0.45, 'rgba(255,192,97,0.10)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // тёмный низ
  const bottom = ctx.createLinearGradient(0, H * 0.55, 0, H);
  bottom.addColorStop(0, 'rgba(0,0,0,0)');
  bottom.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, H * 0.55, W, H * 0.45);

  // зерно
  let seed = 42;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + random() * 0.05})`;
    ctx.beginPath();
    ctx.arc(random() * W, random() * H, 0.8 + random() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // шапка
  ctx.fillStyle = INK;
  ctx.font = '700 44px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('XLMusic', PAD, PAD + 30);
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.arc(PAD + ctx.measureText('XLMusic').width + 14, PAD + 16, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '700 30px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = GOLD;
  ctx.fillText((card.label || 'MUSIC').toUpperCase(), W - PAD, PAD + 28);

  if (card.kind === 'artists') {
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.font = '700 76px Inter, system-ui, sans-serif';
    ctx.fillText('Топ артистов', PAD, 360);
    ctx.fillStyle = MUTED;
    ctx.font = '400 34px Inter, system-ui, sans-serif';
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, 418);

    const artists = (card.artists ?? []).slice(0, 3);
    let top = 480;
    for (let i = 0; i < artists.length; i += 1) {
      const artist = artists[i];
      const image = await loadImage(artist.art ?? '');
      const theme = THEMES[hash(artist.name) % THEMES.length];
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 28;
      roundRect(ctx, PAD, top, 220, 28);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();

      ctx.save();
      roundRect(ctx, PAD, top, 220, 28);
      ctx.clip();
      if (image) {
        ctx.drawImage(image, PAD, top, 220, 220);
      } else {
        const fill = ctx.createLinearGradient(PAD, top, PAD + 220, top + 220);
        fill.addColorStop(0, theme[0]);
        fill.addColorStop(1, theme[1]);
        ctx.fillStyle = fill;
        ctx.fillRect(PAD, top, 220, 220);
        ctx.fillStyle = 'rgba(255,248,232,0.94)';
        ctx.font = '700 58px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(monogram(artist.name), PAD + 110, top + 138);
        ctx.textAlign = 'left';
      }
      ctx.restore();

      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = '700 40px Inter, system-ui, sans-serif';
      ctx.fillText(String(i + 1), PAD + 24, top - 24);

      ctx.fillStyle = INK;
      ctx.font = '700 52px Inter, system-ui, sans-serif';
      ctx.fillText(artist.name, PAD + 260, top + 110);

      ctx.fillStyle = GOLD;
      ctx.font = '400 40px Inter, system-ui, sans-serif';
      ctx.fillText(humanSeconds(artist.seconds), PAD + 260, top + 168);

      top += 280;
    }
  } else if (card.kind === 'totals') {
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = '400 36px Inter, system-ui, sans-serif';
    ctx.fillText('ПРОСЛУШАНО ВСЕГО', PAD, 380);

    const big = ctx.createLinearGradient(0, 420, 0, 620);
    big.addColorStop(0, '#FFFDF4');
    big.addColorStop(1, GOLD);
    ctx.fillStyle = big;
    ctx.font = '700 168px Inter, system-ui, sans-serif';
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, 560);

    ctx.fillStyle = MUTED;
    ctx.font = '400 34px Inter, system-ui, sans-serif';
    ctx.fillText('реального звука, не сумма длительностей', PAD, 616);

    const rows: Array<[string, number]> = [
      ['сегодня', card.today ?? 0],
      ['за неделю', card.week ?? 0],
      ['за месяц', card.month ?? 0],
    ];
    let top = 760;
    for (const [key, value] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#C6BAA0';
      ctx.font = '400 42px Inter, system-ui, sans-serif';
      ctx.fillText(key, PAD, top);
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      ctx.font = '600 58px Inter, system-ui, sans-serif';
      ctx.fillText(humanSeconds(value), W - PAD, top);
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PAD, top + 42);
      ctx.lineTo(W - PAD, top + 42);
      ctx.stroke();
      top += 130;
    }
    if (card.tracks) {
      ctx.textAlign = 'left';
      ctx.fillStyle = GOLD;
      ctx.font = '600 44px Inter, system-ui, sans-serif';
      ctx.fillText(`${card.tracks} треков в статистике`, PAD, top + 60);
    }
  } else {
    const size = 620;
    const left = (W - size) / 2;
    const top = 300;
    const image = await loadImage(card.art ?? '');
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 70;
    ctx.shadowOffsetY = 28;
    roundRect(ctx, left, top, size, 44);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, left, top, size, 44);
    ctx.clip();
    if (image) {
      ctx.drawImage(image, left, top, size, size);
    } else {
      const seedText = card.title || card.artist || 'XL';
      const theme = THEMES[hash(seedText) % THEMES.length];
      const fill = ctx.createLinearGradient(left, top, left + size, top + size);
      fill.addColorStop(0, theme[0]);
      fill.addColorStop(1, theme[1]);
      ctx.fillStyle = fill;
      ctx.fillRect(left, top, size, size);
      const halo = ctx.createRadialGradient(left + size * 0.24, top + size * 0.12, 0, left + size * 0.24, top + size * 0.12, size * 0.8);
      halo.addColorStop(0, 'rgba(255,242,196,0.55)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(left, top, size, size);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1.6;
      const step = size / 17;
      for (let i = 1; i <= 16; i += 1) {
        ctx.beginPath();
        ctx.arc(left + size / 2, top + size / 2, step * i, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,248,232,0.95)';
      ctx.font = '700 160px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(monogram(seedText), left + size / 2, top + size / 2 + 58);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    let cursor = top + size + 130;
    ctx.fillStyle = INK;
    ctx.font = '700 82px Inter, system-ui, sans-serif';
    const lines = wrap(ctx, card.title || 'Без названия', W - PAD * 2, 2);
    for (const line of lines) {
      ctx.fillText(line, PAD, cursor);
      cursor += 96;
    }
    if (card.artist) {
      cursor += 22 - 96;
      ctx.fillStyle = '#D9C79A';
      ctx.font = '400 46px Inter, system-ui, sans-serif';
      ctx.fillText(card.artist, PAD, cursor);
    }

    cursor += 40;
    const big = ctx.createLinearGradient(0, cursor - 100, 0, cursor + 20);
    big.addColorStop(0, '#FFFDF4');
    big.addColorStop(1, GOLD);
    ctx.fillStyle = big;
    ctx.font = '700 132px Inter, system-ui, sans-serif';
    ctx.fillText(humanSeconds(card.seconds ?? 0), PAD, cursor + 60);

    ctx.fillStyle = MUTED;
    ctx.font = '400 34px Inter, system-ui, sans-serif';
    ctx.fillText(
      card.plays ? `прослушано · ${card.plays} раз` : 'прослушано',
      PAD,
      cursor + 118,
    );
  }

  // подвал
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, H - 200);
  ctx.lineTo(W - PAD, H - 200);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = '400 32px Inter, system-ui, sans-serif';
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
  ctx.font = '400 27px Inter, system-ui, sans-serif';
  ctx.fillText('реальные секунды прослушивания', PAD + 24, H - 73);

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
