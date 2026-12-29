import { shareStoryPng, storyArtwork, toast, type ShareCardData } from './platform';

export type { ShareCardData };

/**
 * SONIC GOLD / LISTENING EDITIONS
 * A single 1080×1920 canvas is the source of truth for the preview AND shared PNG.
 * All artwork framing, type, ornaments and data are drawn locally. Native supplies
 * only cover images (to avoid CORS) and receives the finished PNG in bounded chunks.
 */
export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
const W = STORY_WIDTH;
const H = STORY_HEIGHT;
const P = 86;
const CW = W - P * 2;
const FONT = '"Roboto", "Segoe UI", system-ui, -apple-system, sans-serif';
const MONO = '"Roboto Mono", ui-monospace, "Courier New", monospace';
const INK = '#F6F5F1';
const SUB = '#C7C9D3';
const DIM = '#969DAC';
const BRAND = '#FFDA50';
type Locale = 'ru' | 'en';
type ThemeKey = NonNullable<ShareCardData['period']>;
interface Palette { accent: string; light: string; dark: string; glow: string; code: string; }

const PALETTES: Record<ThemeKey, Palette> = {
  day: { accent: '#FFCC5B', light: '#FFF0B3', dark: '#392719', glow: '#9F642B', code: '01 / DAY' },
  week: { accent: '#B4A4FF', light: '#EEE7FF', dark: '#24213E', glow: '#6150A4', code: '02 / WEEK' },
  month: { accent: '#79E2CD', light: '#DBFFF4', dark: '#152D2F', glow: '#327E77', code: '03 / MONTH' },
  year: { accent: '#FF9674', light: '#FFE3D7', dark: '#40231F', glow: '#A64D42', code: '04 / YEAR' },
  artists: { accent: '#C6ADFF', light: '#F4EAFF', dark: '#241B39', glow: '#7548AD', code: '05 / TOP 3' },
  totals: { accent: '#FFD66D', light: '#FFF1C5', dark: '#342B17', glow: '#8C681B', code: '06 / RECAP' },
};

export function storyTheme(card: ShareCardData): ThemeKey {
  if (card.period && card.period in PALETTES) return card.period;
  if (card.kind === 'artists' || card.kind === 'totals') return card.kind;
  const label = card.label.toLowerCase();
  if (/недел|week/.test(label)) return 'week';
  if (/месяц|month/.test(label)) return 'month';
  if (/год|year/.test(label)) return 'year';
  return 'day';
}
function localeOf(card: ShareCardData): Locale { return card.locale === 'en' ? 'en' : 'ru'; }
const tr = (lang: Locale, ru: string, en: string) => lang === 'en' ? en : ru;
function integer(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value!))) : 0;
}
function num(value: number | undefined, lang: Locale): string {
  return new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US').format(integer(value));
}
function playsLabel(value: number, lang: Locale): string {
  if (lang === 'en') return value === 1 ? 'play' : 'plays';
  const last = value % 10, teen = value % 100 >= 11 && value % 100 <= 14;
  return !teen && last === 1 ? 'прослушивание' : !teen && last >= 2 && last <= 4 ? 'прослушивания' : 'прослушиваний';
}
export function humanSeconds(seconds: number, lang: Locale = 'ru'): string {
  const total = integer(seconds);
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  const h = tr(lang, 'ч', 'h'), m = tr(lang, 'мин', 'min'), s = tr(lang, 'с', 's');
  return hours ? `${num(hours, lang)} ${h} ${minutes} ${m}` : minutes ? `${minutes} ${m} ${rest} ${s}` : `${rest} ${s}`;
}
function tidy(text: string | undefined, fallback = ''): string {
  const value = (text || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(value || fallback).slice(0, 420).join('');
}
function hash(seed: string): number {
  let n = 0;
  for (const ch of seed) n = (n * 31 + (ch.codePointAt(0) || 0)) >>> 0;
  return n;
}
function rgba(hex: string, opacity: number): string {
  const color = parseInt(hex.slice(1), 16);
  return `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${opacity})`;
}
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, edge = 'rgba(235,240,255,.12)') {
  rounded(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.stroke();
}
function font(ctx: CanvasRenderingContext2D, size: number, weight = 700, family = FONT) {
  ctx.font = `${weight} ${size}px ${family}`;
}
function ellipsize(ctx: CanvasRenderingContext2D, value: string, width: number): string {
  const text = tidy(value);
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= width) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + '…';
}
function line(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, color: string | CanvasGradient, min = 22, weight = 700, align: CanvasTextAlign = 'left') {
  text = tidy(text);
  font(ctx, size, weight);
  while (size > min && ctx.measureText(text).width > width) font(ctx, --size, weight);
  ctx.textAlign = align; ctx.fillStyle = color;
  ctx.fillText(ellipsize(ctx, text, width), x, y);
  ctx.textAlign = 'left';
}
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, width = CW, size = 29) {
  line(ctx, text.toUpperCase(), x, y, width, size, color, 20, 700);
}

/** Word-aware layout, with bounded grapheme-safe character splitting for long names. */
export function wrapStoryText(ctx: CanvasRenderingContext2D, value: string, width: number, limit: number): string[] {
  const out: string[] = [];
  let current = '';
  const words = tidy(value).split(' ').filter(Boolean);
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= width) { current = candidate; continue; }
    if (current) out.push(current);
    current = '';
    if (ctx.measureText(word).width <= width) current = word;
    else {
      // Split only if a single word cannot fit. Surrogate pairs remain intact.
      for (const char of Array.from(word)) {
        if (current && ctx.measureText(current + char).width > width) { out.push(current); current = ''; }
        current += char;
      }
    }
  }
  if (current) out.push(current);
  if (out.length > limit) {
    const rows = out.slice(0, limit);
    rows[limit - 1] = ellipsize(ctx, rows[limit - 1] + ' ' + out.slice(limit).join(' '), width);
    return rows;
  }
  return out.length ? out : ['—'];
}
function heading(ctx: CanvasRenderingContext2D, value: string, x: number, top: number, width: number, maxSize: number, minSize: number, rows: number, color = INK): number {
  let size = maxSize, strings: string[] = [];
  // Measure the untruncated word layout before falling back to an ellipsis.
  for (;;) {
    font(ctx, size, 800);
    strings = wrapStoryText(ctx, value, width, rows + 1);
    if (strings.length <= rows || size <= minSize) break;
    size -= 2;
  }
  strings = wrapStoryText(ctx, value, width, rows);
  ctx.fillStyle = color;
  const lh = size * 1.10;
  strings.forEach((text, index) => ctx.fillText(text, x, top + size + lh * index));
  ctx.textAlign = 'left';
  return top + size + lh * (strings.length - 1);
}

function rule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color = 'rgba(235,240,255,.13)') {
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.stroke();
}
function wave(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.strokeStyle = color;
  ctx.lineWidth = 4.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(0, 16); ctx.bezierCurveTo(6, 16, 5, 4, 12, 4);
  ctx.bezierCurveTo(18, 4, 17, 27, 24, 27); ctx.bezierCurveTo(30, 27, 29, 9, 36, 9);
  ctx.bezierCurveTo(42, 9, 40, 20, 48, 20); ctx.stroke(); ctx.restore();
}
function backdrop(ctx: CanvasRenderingContext2D, palette: Palette, seed: string) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0D1018'); g.addColorStop(.52, '#10131B'); g.addColorStop(1, palette.dark);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * .9, H * .23, 0, W * .9, H * .23, 840);
  glow.addColorStop(0, rgba(palette.glow, .55)); glow.addColorStop(.6, rgba(palette.glow, .13)); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  const low = ctx.createRadialGradient(0, H, 0, 0, H, 630);
  low.addColorStop(0, rgba(palette.accent, .10)); low.addColorStop(1, 'transparent');
  ctx.fillStyle = low; ctx.fillRect(0, 0, W, H);
  // Fine, deterministic texture. Graphic ornaments are not a live waveform.
  let r = hash(seed) || 42;
  for (let i = 0; i < 900; i++) {
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0; const x = r / 4294967296 * W;
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0; const y = r / 4294967296 * H;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,.045)' : 'rgba(255,255,255,.018)';
    ctx.fillRect(x, y, i % 4 === 0 ? 2 : 1, 1.2);
  }
  ctx.strokeStyle = rgba(palette.accent, .13); ctx.lineWidth = 2;
  rounded(ctx, 35, 90, W - 70, H - 185, 48); ctx.stroke();
}
function header(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette) {
  const lang = localeOf(card);
  const y = 135;
  const brand = ctx.createLinearGradient(P,y,P+70,y+70);
  brand.addColorStop(0,'#FFF2BE'); brand.addColorStop(1, BRAND);
  panel(ctx, P, y, 72, 72, 23, brand, '#FFF2BE');
  wave(ctx, P + 12, y + 19, 1, '#191508');
  line(ctx, 'XLMusic', P + 92, y+47, 322, 49, INK, 36, 800);
  label(ctx, tr(lang,'Музыкальный дневник','Listening diary'), P+94, y+77, DIM, 345, 21);
  panel(ctx, W-P-261, y+4, 261, 65, 24, rgba(palette.accent,.105),rgba(palette.accent,.37));
  line(ctx, palette.code, W-P-130.5, y+44, 223, 27, palette.light, 20, 720, 'center');
  rule(ctx,P,239,CW);
}
function footer(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette) {
  const lang = localeOf(card);
  rule(ctx,P,1658,CW,rgba(palette.accent,.28));
  wave(ctx,P,1685,.78,palette.accent);
  line(ctx,tr(lang,'Слушаю в XLMusic','Listening on XLMusic'),P+54,1715,570,31,INK,23,700);
  line(ctx,new Date().toLocaleDateString(lang==='en'?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric'}),W-P,1715,300,28,SUB,22,500,'right');
  label(ctx,tr(lang,'Моя музыка. Мои цифры.','My music. My numbers.'),P,1758,DIM,CW,21);
}
function coverInitials(seed: string): string {
  const words=tidy(seed,'XL').split(' ').filter(Boolean);
  const letters=words.slice(0,2).map(w=>Array.from(w)[0]?.toUpperCase()||'').join('');
  return Array.from(letters || 'XL').slice(0,2).join('');
}
const images = new Map<string, Promise<HTMLImageElement | null>>();
function imageFrom(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img=new Image();
    img.crossOrigin='anonymous';
    let done=false;
    const finish=(result: HTMLImageElement | null)=>{if(done)return;done=true;window.clearTimeout(timer);resolve(result);};
    const timer=window.setTimeout(()=>finish(null),4500);
    img.onload=()=>finish(img.naturalWidth&&img.naturalHeight?img:null);
    img.onerror=()=>finish(null);
    img.src=url;
  });
}
function loadImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached=images.get(url);
  if(cached)return cached;
  const task=(async()=>{
    const native = url.startsWith('data:image/') ? null : await storyArtwork(url);
    return imageFrom(native || url);
  })().catch(()=>null);
  images.set(url,task);
  if(images.size>6) images.delete(images.keys().next().value!);
  void task.then(image=>{if(!image && images.get(url)===task) images.delete(url);});
  return task;
}
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, size: number, radius: number, seed: string, palette: Palette) {
  ctx.save();ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=35;ctx.shadowOffsetY=18;
  rounded(ctx,x,y,size,size,radius);ctx.fillStyle='#0B0D13';ctx.fill();ctx.restore();
  ctx.save();rounded(ctx,x,y,size,size,radius);ctx.clip();
  if (img) {
    const scale=Math.max(size/img.naturalWidth,size/img.naturalHeight);
    const iw=img.naturalWidth*scale, ih=img.naturalHeight*scale;
    ctx.drawImage(img,x+(size-iw)/2,y+(size-ih)/2,iw,ih);
  } else {
    const g=ctx.createLinearGradient(x,y,x+size,y+size);
    const colors=['#576B9A','#437F76','#8E5273','#88663B','#4F447C'];
    const tint=colors[hash(seed)%colors.length];
    g.addColorStop(0,tint);g.addColorStop(1,palette.dark);ctx.fillStyle=g;ctx.fillRect(x,y,size,size);
    const shine=ctx.createRadialGradient(x+size*.12,y+size*.05,0,x+size*.12,y+size*.05,size);
    shine.addColorStop(0,rgba(palette.light,.28));shine.addColorStop(1,'transparent');
    ctx.fillStyle=shine;ctx.fillRect(x,y,size,size);
    ctx.strokeStyle='rgba(255,255,255,.14)';ctx.lineWidth=Math.max(1.2,size/420);
    for(let i=1;i<13;i++){ctx.beginPath();ctx.arc(x+size/2,y+size/2,size*i/22,0,Math.PI*2);ctx.stroke();}
    ctx.textAlign='center';font(ctx,size*.25,800);ctx.fillStyle=INK;
    ctx.fillText(coverInitials(seed),x+size/2,y+size*.59);ctx.textAlign='left';
  }
  ctx.restore();ctx.lineWidth=2;ctx.strokeStyle='rgba(255,255,255,.26)';rounded(ctx,x,y,size,size,radius);ctx.stroke();
}
function vinyl(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, palette: Palette) {
  ctx.save();ctx.translate(cx,cy);
  const metal=typeof ctx.createConicGradient === 'function' ? ctx.createConicGradient(Math.PI*.65,0,0) : ctx.createLinearGradient(-radius,-radius,radius,radius);
  metal.addColorStop(0,'#12151C');metal.addColorStop(.18,rgba(palette.glow,.9));metal.addColorStop(.36,'#242630');
  metal.addColorStop(.60,rgba(palette.accent,.45));metal.addColorStop(.82,'#17191F');metal.addColorStop(1,'#12151C');
  ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fillStyle=metal;ctx.fill();ctx.strokeStyle=rgba(palette.light,.5);ctx.lineWidth=2.5;ctx.stroke();
  for(let i=2;i<=28;i++){ctx.beginPath();ctx.arc(0,0,radius*(.23+.75*i/28),0,Math.PI*2);ctx.strokeStyle=i%4===0?rgba(palette.light,.17):'rgba(255,255,255,.058)';ctx.lineWidth=2;ctx.stroke();}
  ctx.beginPath();ctx.arc(0,0,radius*.23,0,Math.PI*2);ctx.fillStyle=palette.dark;ctx.fill();ctx.strokeStyle=rgba(palette.accent,.7);ctx.lineWidth=3;ctx.stroke();
  wave(ctx,-24,-18,1,palette.accent);
  ctx.beginPath();ctx.arc(0,0,4,0,Math.PI*2);ctx.fillStyle='#0C1017';ctx.fill();ctx.restore();
}

function trackPoster(ctx: CanvasRenderingContext2D, card: ShareCardData, palette: Palette, image: HTMLImageElement | null) {
  const lang=localeOf(card);
  const title=tidy(card.title,tr(lang,'Без названия','Untitled')), artist=tidy(card.artist,tr(lang,'Неизвестный исполнитель','Unknown artist'));
  label(ctx,card.label,P,321,palette.accent,CW,39);
  label(ctx,tr(lang,'В моём ритме','In my rotation'),W-P-315,320,DIM,315,23);
  // A vinyl disc peeks out from the original album sleeve.
  vinyl(ctx,704,702,306,palette);
  cover(ctx,image,P+12,364,646,39,artist,palette);
  panel(ctx,838,885,144,99,26,'rgba(9,12,20,.88)',rgba(palette.accent,.55));
  line(ctx,'#01',910,926,120,39,palette.light,28,850,'center');
  line(ctx,'TOP TRACK',910,956,120,18,SUB,15,700,'center');

  label(ctx,tr(lang,'Мой трек','My track'),P,1070,palette.accent,CW,27);
  const bottom=heading(ctx,title,P,1090,CW,84,54,2);
  line(ctx,artist,P,bottom+54,CW,43,SUB,28,500);
  const y=1368, h=255;
  const gradient=ctx.createLinearGradient(P,y,W-P,y+h);
  gradient.addColorStop(0,rgba(palette.accent,.13));gradient.addColorStop(1,'rgba(24,29,39,.92)');
  panel(ctx,P,y,CW,h,36,gradient,rgba(palette.accent,.37));
  const plays=integer(card.plays), leftWidth=plays ? 597 : CW-62;
  label(ctx,tr(lang,'Прослушано','Time listened'),P+30,y+58,palette.light,leftWidth,26);
  const metric=ctx.createLinearGradient(0,y+72,0,y+h);metric.addColorStop(0,INK);metric.addColorStop(1,palette.light);
  line(ctx,humanSeconds(card.seconds??0,lang),P+30,y+168,leftWidth,108,metric,46,840);
  if(plays){
    ctx.strokeStyle=rgba(palette.accent,.22);ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(P+647,y+38);ctx.lineTo(P+647,y+h-40);ctx.stroke();
    line(ctx,num(plays,lang),W-P-32,y+123,190,76,palette.light,30,820,'right');
    line(ctx,playsLabel(plays,lang),W-P-30,y+173,205,26,SUB,18,600,'right');
  }
}

function rankRow(ctx:CanvasRenderingContext2D, item:NonNullable<ShareCardData['artists']>[number], index:number, image:HTMLImageElement|null, x:number, y:number, w:number, h:number, total:number, palette:Palette, lang:Locale, hero=false) {
  const artSize=hero?264:132, inset=hero?25:23;
  const grad=ctx.createLinearGradient(x,y,x+w,y+h);
  grad.addColorStop(0,rgba(palette.accent,hero ? .13 : .07));grad.addColorStop(1,'rgba(17,22,32,.92)');
  panel(ctx,x,y,w,h,hero?34:26,grad,rgba(palette.accent,hero ? .35 : .14));
  const rank=`0${index+1}`;
  cover(ctx,image,x+inset,y+(h-artSize)/2,artSize,hero?27:18,item.name,palette);
  const left=x+inset+artSize+(hero?35:26), available=w-(left-x)-29;
  label(ctx,rank+' / '+tr(lang,'Артист','Artist'),left,y+(hero?60:42),palette.accent,available,hero?26:22);
  const titleBottom=heading(ctx,tidy(item.name,'—'),left,y+(hero?78:52),available,hero?64:45,hero?40:32,hero?2:1);
  line(ctx,humanSeconds(item.seconds,lang),left,hero?Math.min(titleBottom+68,y+h-90):y+148,available,hero?50:38,palette.light,26,750);
  if(total>0){
    const fraction=Math.min(1,integer(item.seconds)/total), barWidth=available-3, by=y+h-(hero?55:23);
    panel(ctx,left,by,barWidth,hero?11:7,5,'rgba(255,255,255,.08)','transparent');
    if(fraction>0) panel(ctx,left,by,Math.max(4,barWidth*fraction),hero?11:7,5,palette.accent,'transparent');
  }
}
function artistsPoster(ctx:CanvasRenderingContext2D,card:ShareCardData,palette:Palette,covers:(HTMLImageElement|null)[]) {
  const lang=localeOf(card);
  label(ctx,tr(lang,'Те, кого я слушаю','Artists on repeat'),P,320,palette.accent,CW,29);
  heading(ctx,tr(lang,'Мой топ артистов','My top artists'),P,340,CW,98,70,2);
  const artists=(card.artists??[]).slice(0,3);
  const total=integer(card.seconds);
  if(artists[0])rankRow(ctx,artists[0],0,covers[0],P,505,CW,382,total,palette,lang,true);
  else {
    panel(ctx,P,505,CW,382,34,rgba(palette.accent,.08));
    line(ctx,tr(lang,'Пока нет прослушиваний','No listening data yet'),P+32,706,CW-64,52,INK,28);
  }
  artists.slice(1).forEach((item,i)=>rankRow(ctx,item,i+1,covers[i+1],P,917+i*226,CW,205,total,palette,lang));
  const y=1402;
  panel(ctx,P,y,CW,221,35,rgba(palette.accent,.085),rgba(palette.accent,.30));
  label(ctx,tr(lang,'Всего за период','Total listening'),P+30,y+56,palette.accent,CW-60,27);
  line(ctx,humanSeconds(total,lang),P+30,y+153,CW-60,111,palette.light,45,820);
}
function totalTile(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,labelText:string,value:string,palette:Palette) {
  panel(ctx,x,y,w,h,29,'rgba(22,27,38,.94)','rgba(235,240,255,.15)');
  ctx.fillStyle=palette.accent;ctx.beginPath();ctx.arc(x+26,y+35,5,0,Math.PI*2);ctx.fill();
  label(ctx,labelText,x+43,y+44,palette.light,w-63,23);
  line(ctx,value,x+25,y+131,w-50,64,INK,32,800);
}
function totalsPoster(ctx:CanvasRenderingContext2D,card:ShareCardData,palette:Palette) {
  const lang=localeOf(card);
  label(ctx,tr(lang,'Личная статистика','Personal recap'),P,322,palette.accent,CW,29);
  heading(ctx,tr(lang,'Моя музыка. Мои итоги.','My music. My recap.'),P,341,CW,92,65,2);
  const boxY=555, boxH=426;
  const g=ctx.createLinearGradient(P,boxY,W-P,boxY+boxH);g.addColorStop(0,rgba(palette.accent,.17));g.addColorStop(1,'#111620');
  panel(ctx,P,boxY,CW,boxH,39,g,rgba(palette.accent,.40));
  // Decorative sound-spectrum silhouette, not a chart of measured listening.
  ctx.save(); rounded(ctx,P,boxY,CW,boxH,39);ctx.clip();
  const bars=[24,41,29,76,108,64,153,220,160,259,181,110,208,272,191,122,168,205,110,73,129,58,35,44,21];
  bars.forEach((v,i)=>{
    const x=P+25+i*35, h=v*.95;ctx.fillStyle=rgba(palette.accent,.06+(i%4)*.015);
    rounded(ctx,x,boxY+boxH-12-h,20,h,9);ctx.fill();
  });ctx.restore();
  label(ctx,tr(lang,'Всего прослушано','Total listening time'),P+33,boxY+73,palette.light,CW-66,31);
  const timeGradient=ctx.createLinearGradient(0,boxY+120,0,boxY+310);timeGradient.addColorStop(0,INK);timeGradient.addColorStop(1,palette.light);
  line(ctx,humanSeconds(card.seconds??0,lang),P+32,boxY+245,CW-64,155,timeGradient,46,850);
  line(ctx,tr(lang,'Реальное время звучания','Actual audio played'),P+33,boxY+320,CW-66,32,SUB,23,500);
  const tw=(CW-20)/2;
  totalTile(ctx,P,1020,tw,205,tr(lang,'Сегодня','Today'),humanSeconds(card.today??0,lang),palette);
  totalTile(ctx,P+tw+20,1020,tw,205,tr(lang,'За неделю','This week'),humanSeconds(card.week??0,lang),palette);
  totalTile(ctx,P,1245,tw,205,tr(lang,'За месяц','This month'),humanSeconds(card.month??0,lang),palette);
  totalTile(ctx,P+tw+20,1245,tw,205,tr(lang,'Треков','Tracks'),num(card.tracks,lang),palette);
  line(ctx,tr(lang,'Каждая секунда в ритме.','Every second in rhythm.'),P,1574,CW,46,palette.light,26,700);
}

export async function renderStoryCanvas(card: ShareCardData): Promise<HTMLCanvasElement> {
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('canvas unavailable');
  const palette=PALETTES[storyTheme(card)];
  backdrop(ctx,palette,card.kind+(card.title||card.label));
  header(ctx,card,palette);
  if(card.kind==='artists'){
    const covers=await Promise.all((card.artists??[]).slice(0,3).map(a=>loadImage(a.art)));
    artistsPoster(ctx,card,palette,covers);
  }else if(card.kind==='totals') totalsPoster(ctx,card,palette);
  else trackPoster(ctx,card,palette,await loadImage(card.art));
  footer(ctx,card,palette);
  return canvas;
}
export async function shareCardBlob(card:ShareCardData):Promise<Blob> {
  const canvas=await renderStoryCanvas(card);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG render failed')),'image/png'));
}
function download(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;
  document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),4000);
}
export type ShareOutcome={ok:boolean;mode:'native'|'web';error?:string};
export async function shareCard(card:ShareCardData, prepared?:Blob):Promise<ShareOutcome> {
  try{
    const blob=prepared??await shareCardBlob(card);
    const native=await shareStoryPng(blob,card);
    if(native.ok||native.error!=='native-only'){
      if(!native.ok)toast(tr(localeOf(card),'Не получилось поделиться карточкой','Could not share the card'));
      return {ok:native.ok,mode:'native',error:native.error};
    }
    const slug=(card.title||card.label||'xlmusic').toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'-').slice(0,48);
    download(blob,`xlmusic-${storyTheme(card)}-${slug}.png`);
    return {ok:true,mode:'web'};
  }catch(error){
    toast(tr(localeOf(card),'Карточка не собралась','Could not build the card'));
    return {ok:false,mode:'web',error:error instanceof Error?error.message:'render'};
  }
}
